/**
 * 计算进程：不停地生成私钥、算出 TRON 地址、按规则匹配。
 *
 * 为什么是子进程而不是 worker_threads：DSH 的 Host 跑在 Electron 自带的 Node 上，
 * 那里的多个 worker 线程共用一块 V8 内存区，这种大量分配 BigInt 的计算开多线程反而变慢
 * （实测 1 线程约 10 万次/秒，9 线程合计只有约 4 万）。换成独立进程后每个约 7 万次/秒，按核数线性增加。
 *
 * 做法：每一批先用系统的安全随机数取一个随机起点 k，算出 k·G，
 * 再连续加 G 得到 k+1、k+2……共 BATCH 个公钥（点加法比每次重新做标量乘法快五倍多），
 * 批量换成仿射坐标后逐个算地址。每批都重新取随机起点。
 *
 * 命中时：先用命中的私钥从头再算一遍地址，对得上才经 IPC 管道交给 Host（Host 立即加密入库）。
 * 管道只在内存里，不落盘。其余私钥只以 BigInt 形式短暂存在，不写到任何地方。
 * Host 断开（退出或崩溃）时本进程立即退出。
 */
import { randomBytes } from 'node:crypto'
import { secp256k1 } from '@noble/curves/secp256k1'
import { addressFromPublicKey, addressFromPrivateKey, matcher } from './tron.js'

const Point = secp256k1.ProjectivePoint
const G = Point.BASE
const N = secp256k1.CURVE.n
const BATCH = 1024
const REPORT_MS = 250

if (typeof process.send !== 'function') {
  console.error('worker.js 只能由插件以子进程方式启动')
  process.exit(2)
}

let state = 'idle' // idle → running ⇄ paused → stopped
let matches = null
let attempts = 0
let lastReport = Date.now()

function send(message) {
  try { process.send(message) } catch { process.exit(0) }
}

function report(force) {
  const now = Date.now()
  if (!force && now - lastReport < REPORT_MS) return
  if (attempts || force) send({ type: 'progress', attempts })
  attempts = 0
  lastReport = now
}

function randomStart() {
  // 取 [1, N - BATCH] 里均匀的随机数：拒绝采样，不用取模（避免偏差）。
  for (;;) {
    const k = BigInt('0x' + randomBytes(32).toString('hex'))
    if (k >= 1n && k <= N - BigInt(BATCH)) return k
  }
}

function toBytes(k) {
  return Uint8Array.from(Buffer.from(k.toString(16).padStart(64, '0'), 'hex'))
}

function batch() {
  const k = randomStart()
  let p = G.multiply(k)
  const points = [p]
  for (let i = 1; i < BATCH; i++) {
    p = p.add(G)
    points.push(p)
  }
  const affine = Point.normalizeZ(points)
  for (let i = 0; i < BATCH; i++) {
    const address = addressFromPublicKey(affine[i].toRawBytes(false))
    if (!matches(address)) continue
    const key = toBytes(k + BigInt(i))
    if (addressFromPrivateKey(key) === address) {
      send({ type: 'hit', address, key: Buffer.from(key).toString('hex') })
    } else {
      send({ type: 'error', message: '命中地址复核不一致，已丢弃这一个（请把这件事报告给作者）' })
    }
    key.fill(0)
  }
  attempts += BATCH
}

function loop() {
  if (state !== 'running') return
  // 一次跑几批（约几十毫秒）再让出事件循环，好及时收到暂停、停止。
  const until = Date.now() + 50
  do batch()
  while (Date.now() < until)
  report(false)
  setImmediate(loop)
}

function stop() {
  if (state === 'stopped') return
  state = 'stopped'
  report(true)
  send({ type: 'exit' })
  process.disconnect?.()
  setTimeout(() => process.exit(0), 50)
}

process.on('message', message => {
  if (!message || typeof message !== 'object') return
  if (message.cmd === 'start' && state === 'idle') {
    try {
      matches = matcher(message.rule)
    } catch (error) {
      send({ type: 'error', message: String(error?.message ?? error) })
      stop()
      return
    }
    state = 'running'
    setImmediate(loop)
  } else if (message.cmd === 'pause' && state === 'running') {
    state = 'paused'
    report(true)
  } else if (message.cmd === 'resume' && state === 'paused') {
    state = 'running'
    setImmediate(loop)
  } else if (message.cmd === 'stop') {
    stop()
  }
})
process.on('disconnect', () => process.exit(0))
send({ type: 'ready' })

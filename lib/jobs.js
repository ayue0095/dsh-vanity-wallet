/**
 * 生成任务：一个任务 = 一条规则 + 若干计算子进程。
 *
 * 开任务时先用口令解锁私钥库，拿到的加密密钥只在任务运行期间留在内存里，任务结束立即清零。
 * 每个命中都会先存进私钥库再计数；达到目标数量后自动停止。
 * 停止后仍在路上的命中照样入库，不会因为「已经够数」而丢掉私钥。
 *
 * 计算放在子进程里（原因见 worker.js 开头）：用 Host 自己的可执行文件加 ELECTRON_RUN_AS_NODE=1 启动，
 * 在 DSH 里和在普通 Node 里都能跑。
 */
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { availableParallelism, cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { expectedAttempts, normalizeRule } from './tron.js'

export const MAX_TARGET = 100
export const MAX_JOBS_KEPT = 30
const RATE_WINDOW_MS = 5000
const STOP_GRACE_MS = 3000

export function cpuCount() {
  try { return availableParallelism() } catch { return cpus().length || 1 }
}

export function defaultThreads() {
  return Math.max(1, cpuCount() - 1)
}

export class JobManager {
  constructor({ vault, workerUrl, onChange, logger }) {
    this.vault = vault
    this.workerPath = fileURLToPath(workerUrl)
    this.onChange = onChange ?? (() => {})
    this.logger = logger
    this.jobs = new Map()
  }

  view(job) {
    const now = Date.now()
    const elapsedMs = (job.endedAt ?? now) - job.startedAt - job.pausedMs - (job.pausedAt ? now - job.pausedAt : 0)
    const window = job.samples.filter(s => s.at >= now - RATE_WINDOW_MS)
    const windowAttempts = window.reduce((sum, s) => sum + s.n, 0)
    const running = job.state === 'running'
    const span = Math.min(RATE_WINDOW_MS, now - job.runningSince)
    const rate = running && window.length && span > 0 ? Math.round(windowAttempts / (span / 1000)) : 0
    return {
      id: job.id,
      chain: 'tron',
      prefix: job.rule.prefix,
      suffix: job.rule.suffix,
      caseInsensitive: job.rule.caseInsensitive,
      label: job.label,
      target: job.target,
      threads: job.threads,
      state: job.state,
      attempts: job.attempts,
      rate,
      expected: job.expected,
      hits: job.hits.map(h => ({ address: h.address, at: h.at, saved: h.saved })),
      saved: job.saved,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      elapsedSec: Math.max(0, Math.round(elapsedMs / 1000)),
      error: job.error,
    }
  }

  list() {
    return [...this.jobs.values()].sort((a, b) => b.startedAt - a.startedAt).map(job => this.view(job))
  }

  get(id) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('这个任务不存在'), { code: 'NOT_FOUND' })
    return job
  }

  async start(input) {
    const rule = normalizeRule(input)
    const target = Math.trunc(Number(input?.target ?? 1))
    if (!(target >= 1 && target <= MAX_TARGET)) throw Object.assign(new Error(`目标数量要在 1–${MAX_TARGET} 之间`), { code: 'INVALID' })
    const threads = Math.min(cpuCount(), Math.max(1, Math.trunc(Number(input?.threads ?? defaultThreads())) || 1))
    const label = String(input?.label ?? '').trim().slice(0, 40)
    // 口令只在这里用一次：换成加密密钥后不再保留。
    const key = await this.vault.unlock(String(input?.passphrase ?? ''))

    const now = Date.now()
    const job = {
      id: randomUUID(),
      rule,
      target,
      threads,
      label,
      key,
      state: 'running',
      attempts: 0,
      samples: [],
      expected: expectedAttempts(rule),
      hits: [],
      saved: 0,
      startedAt: now,
      runningSince: now,
      endedAt: null,
      pausedAt: null,
      pausedMs: 0,
      error: null,
      children: new Set(),
      pendingSaves: new Set(),
    }
    this.jobs.set(job.id, job)
    this.trim()

    for (let i = 0; i < threads; i++) this.spawn(job)
    this.onChange()
    return this.view(job)
  }

  spawn(job) {
    const child = fork(this.workerPath, [], {
      execPath: process.execPath,
      execArgv: [],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      serialization: 'json',
    })
    let stderr = ''
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', chunk => { stderr = (stderr + chunk).slice(-400) })
    child.exited = false
    job.children.add(child)
    child.on('message', message => {
      if (message?.type === 'ready') {
        const cmd = job.state === 'running' ? 'start' : job.state === 'paused' ? 'start' : 'stop'
        this.send(child, { cmd, rule: job.rule })
        if (job.state === 'paused') this.send(child, { cmd: 'pause' })
        return
      }
      this.onMessage(job, message)
    })
    child.on('error', error => {
      job.error = '计算进程出错：' + String(error?.message ?? error).slice(0, 200)
      this.logger?.warn?.('vanity child error: %s', String(error?.message ?? error))
    })
    child.on('exit', (code, signal) => {
      child.exited = true
      job.children.delete(child)
      const expected = job.state === 'stopping' || job.endedAt
      if (!expected && (code !== 0 || signal)) {
        job.error = `计算进程意外退出（${signal ?? code}）` + (stderr.trim() ? '：' + stderr.trim().split('\n').pop().slice(0, 200) : '')
        this.logger?.warn?.('vanity child exited: %s %s', String(code), String(signal))
        // 一个进程坏了就整体停下，免得悄悄少算。
        this.broadcast(job, { cmd: 'stop' })
        job.state = 'stopping'
      } else if (!expected && job.children.size === 0) {
        job.state = 'stopping'
      }
      if (job.children.size === 0) void this.finish(job)
      this.onChange()
    })
  }

  send(child, message) {
    try {
      if (child.connected) child.send(message)
    } catch {}
  }

  broadcast(job, message) {
    for (const child of job.children) this.send(child, message)
  }

  onMessage(job, message) {
    if (message?.type === 'progress') {
      const n = Number(message.attempts) || 0
      job.attempts += n
      if (job.state === 'running') job.samples.push({ at: Date.now(), n })
      const cutoff = Date.now() - RATE_WINDOW_MS
      while (job.samples.length && job.samples[0].at < cutoff) job.samples.shift()
      return
    }
    if (message?.type === 'error') {
      job.error = String(message.message).slice(0, 200)
      this.onChange()
      return
    }
    if (message?.type === 'hit' && typeof message.key === 'string' && /^[0-9a-f]{64}$/.test(message.key)) {
      const privateKey = Uint8Array.from(Buffer.from(message.key, 'hex'))
      const hit = { address: String(message.address), at: Date.now(), saved: false }
      job.hits.push(hit)
      if (job.hits.length >= job.target) this.stopJob(job)
      const save = (async () => {
        try {
          const label = (job.label || '靓号') + ' #' + job.hits.length
          const rule = { prefix: job.rule.prefix, suffix: job.rule.suffix, caseInsensitive: job.rule.caseInsensitive }
          await this.vault.add(job.key, privateKey, { chain: 'tron', address: hit.address, label, rule })
          hit.saved = true
          job.saved++
        } catch (error) {
          job.error = '命中的私钥没能存进私钥库：' + String(error?.message ?? error).slice(0, 200)
          this.logger?.warn?.('vanity vault add failed: %s', String(error?.message ?? error))
          this.stopJob(job)
        } finally {
          privateKey.fill(0)
          this.onChange()
        }
      })()
      job.pendingSaves.add(save)
      void save.finally(() => job.pendingSaves.delete(save))
      this.onChange()
    }
  }

  /** 让所有计算进程停下；宽限时间过后还没退出的直接结束。 */
  stopJob(job) {
    if (job.endedAt) return
    if (job.state !== 'stopping') {
      if (job.pausedAt) {
        job.pausedMs += Date.now() - job.pausedAt
        job.pausedAt = null
      }
      job.state = 'stopping'
    }
    this.broadcast(job, { cmd: 'stop' })
    if (!job.killTimer) {
      job.killTimer = setTimeout(() => {
        for (const child of job.children) { try { child.kill('SIGKILL') } catch {} }
      }, STOP_GRACE_MS)
      job.killTimer.unref?.()
    }
  }

  async finish(job) {
    if (job.endedAt || job.finishing) return
    job.finishing = true
    await Promise.allSettled([...job.pendingSaves])
    clearTimeout(job.killTimer)
    job.key.fill(0)
    job.endedAt = Date.now()
    if (job.pausedAt) {
      job.pausedMs += job.endedAt - job.pausedAt
      job.pausedAt = null
    }
    if (job.hits.length >= job.target && job.saved >= job.target) job.state = 'completed'
    else job.state = job.error ? 'failed' : 'stopped'
    this.onChange()
  }

  pause(id) {
    const job = this.get(id)
    if (job.state === 'running') {
      this.broadcast(job, { cmd: 'pause' })
      job.state = 'paused'
      job.pausedAt = Date.now()
      this.onChange()
    }
    return this.view(job)
  }

  resume(id) {
    const job = this.get(id)
    if (job.state === 'paused') {
      this.broadcast(job, { cmd: 'resume' })
      job.state = 'running'
      job.pausedMs += Date.now() - job.pausedAt
      job.pausedAt = null
      job.runningSince = Date.now()
      job.samples = []
      this.onChange()
    }
    return this.view(job)
  }

  stop(id) {
    const job = this.get(id)
    if (job.state === 'running' || job.state === 'paused') {
      this.stopJob(job)
      this.onChange()
    }
    return this.view(job)
  }

  remove(id) {
    const job = this.get(id)
    if (!job.endedAt) throw Object.assign(new Error('任务还没停，先停止再移除'), { code: 'BUSY' })
    this.jobs.delete(id)
    this.onChange()
  }

  /** 只保留最近的若干个已结束任务（命中都已经在私钥库里）。 */
  trim() {
    const ended = [...this.jobs.values()].filter(job => job.endedAt).sort((a, b) => a.startedAt - b.startedAt)
    while (this.jobs.size > MAX_JOBS_KEPT && ended.length) this.jobs.delete(ended.shift().id)
  }

  /** 插件卸载：停掉所有计算进程，等在路上的命中入库，再清零密钥。 */
  async dispose() {
    const all = [...this.jobs.values()].filter(job => !job.endedAt)
    for (const job of all) this.stopJob(job)
    await Promise.allSettled(all.map(job => new Promise(resolve => {
      const done = () => (job.children.size === 0 ? resolve() : setTimeout(done, 50))
      done()
    })))
    await Promise.allSettled(all.map(job => this.finish(job)))
  }
}

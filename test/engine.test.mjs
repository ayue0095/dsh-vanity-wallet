// 本地自测：公开向量、规则校验、完整跑一个任务、私钥库加解密。用临时目录，不碰真实私钥库。
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addressFromPrivateKey, isTronAddress, normalizeRule } from '../lib/tron.js'
import { Vault } from '../lib/vault.js'
import { JobManager } from '../lib/jobs.js'

const k = n => { const b = new Uint8Array(32); b[31] = n; return b }
assert.equal(addressFromPrivateKey(k(1)), 'TMVQGm1qAQYVdetCeGRRkTWYYrLXuHK2HC')
assert.equal(addressFromPrivateKey(k(2)), 'TDvSsdrNM5eeXNL3czpa6AxLDHZA9nwe9K')
assert.equal(addressFromPrivateKey(new Uint8Array(32)), null)
assert.ok(isTronAddress('TMVQGm1qAQYVdetCeGRRkTWYYrLXuHK2HC'))
assert.throws(() => normalizeRule({ prefix: 'a' }))
assert.throws(() => normalizeRule({ suffix: '0' }))
assert.throws(() => normalizeRule({}))
console.log('向量和规则校验：通过')

const dir = await mkdtemp(join(tmpdir(), 'vanity-test-'))
try {
  const vault = new Vault(join(dir, 'vault.json'))
  const jobs = new JobManager({ vault, workerUrl: new URL('../lib/worker.js', import.meta.url) })
  const t0 = Date.now()
  const started = await jobs.start({ suffix: 'Ab', target: 3, threads: 2, passphrase: 'correct horse', label: '测试' })
  for (;;) {
    await new Promise(r => setTimeout(r, 200))
    const v = jobs.list().find(j => j.id === started.id)
    if (v.state === 'completed' || v.state === 'failed' || v.state === 'stopped') { console.log('任务结束', v.state, '尝试', v.attempts, '命中', v.hits.length, '入库', v.saved, '用时', Date.now() - t0, 'ms', v.error ?? ''); break }
  }
  const list = await vault.list()
  assert.ok(list.length >= 3, '至少 3 条入库')
  assert.ok(list.every(e => e.address.endsWith('Ab') && isTronAddress(e.address)))
  const raw = await readFile(join(dir, 'vault.json'), 'utf8')
  assert.ok(!/[0-9a-f]{64}/.test(raw), '文件里不能有明文十六进制私钥')
  assert.equal((await stat(join(dir, 'vault.json'))).mode & 0o777, 0o600)
  const shown = await vault.reveal(list[0].id, 'correct horse')
  assert.equal(addressFromPrivateKey(Uint8Array.from(Buffer.from(shown.privateKey, 'hex'))), list[0].address)
  await assert.rejects(() => vault.reveal(list[0].id, 'wrong password'), /口令不对/)
  await assert.rejects(() => jobs.start({ suffix: 'A', passphrase: 'wrong password' }), /口令不对/)
  await assert.rejects(() => vault.remove(list[0].id, 'wrong password'), /口令不对/)
  await vault.remove(list[0].id, 'correct horse')
  assert.equal((await vault.list()).length, list.length - 1)
  // 暂停、继续、停止
  const j2 = await jobs.start({ prefix: 'ZZZZZZ', target: 1, threads: 1, passphrase: 'correct horse' })
  await new Promise(r => setTimeout(r, 600)); jobs.pause(j2.id)
  await new Promise(r => setTimeout(r, 400)); const a1 = jobs.list().find(j => j.id === j2.id).attempts
  await new Promise(r => setTimeout(r, 500)); const a2 = jobs.list().find(j => j.id === j2.id).attempts
  assert.equal(a1, a2, '暂停后尝试次数不再增加'); jobs.resume(j2.id)
  await new Promise(r => setTimeout(r, 1000)); const v2 = jobs.list().find(j => j.id === j2.id); console.log('单线程速度约', v2.rate, '次/秒')
  jobs.stop(j2.id); await new Promise(r => setTimeout(r, 500))
  assert.equal(jobs.list().find(j => j.id === j2.id).state, 'stopped')
  await jobs.dispose()
  console.log('任务和私钥库：通过')
} finally {
  await rm(dir, { recursive: true, force: true })
}

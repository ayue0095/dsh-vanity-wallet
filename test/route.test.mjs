// 用假的 ctx 加载 Host 半边，走一遍路由：开任务 → 等命中 → 查看私钥 → 删除。HOME 指到临时目录，不碰真实私钥库。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const home = await mkdtemp(join(tmpdir(), 'vanity-home-'))
process.env.HOME = home
const { apply } = await import('../index.js')
let route
const effects = []
const ctx = {
  effect(fn) { const d = fn(); if (typeof d === 'function') effects.push(d) },
  inject() {},
  connection: { fetch: { register(r) { route = r; return () => {} } } },
  logger: console,
}
apply(ctx)
const call = async (method, body) => {
  const res = await route.fetch(new Request('http://x' + route.path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } }))
  return { status: res.status, data: await res.json() }
}
try {
  let r = await call('GET'); assert.equal(r.status, 200); assert.equal(r.data.vault.exists, false)
  r = await call('POST', { action: 'start', suffix: 'a', target: 2, threads: 2, passphrase: 'short' }); assert.equal(r.status, 400); console.log('短口令被拒：', r.data.error.message)
  r = await call('POST', { action: 'start', prefix: 'a', passphrase: 'route-test-pass' }); assert.equal(r.status, 400); console.log('不可能的前缀被拒：', r.data.error.message)
  r = await call('POST', { action: 'start', suffix: 'Zz', target: 2, threads: 2, passphrase: 'route-test-pass' }); assert.equal(r.status, 200)
  const id = r.data.job.id
  for (let i = 0; i < 100; i++) { await new Promise(s => setTimeout(s, 200)); r = await call('GET'); const j = r.data.jobs.find(x => x.id === id); if (j.state === 'completed') break }
  const job = r.data.jobs.find(x => x.id === id); console.log('任务：', job.state, '命中', job.hits.length, '入库', job.saved)
  assert.equal(job.state, 'completed'); assert.ok(r.data.vault.exists); assert.ok(r.data.vault.entries.length >= 2)
  assert.ok(!JSON.stringify(r.data).match(/privateKey|[0-9a-f]{64}/), 'GET 里不能有私钥')
  const entry = r.data.vault.entries[0]
  r = await call('POST', { action: 'reveal', id: entry.id, passphrase: 'wrong-pass-1' }); assert.equal(r.status, 400)
  r = await call('POST', { action: 'reveal', id: entry.id, passphrase: 'route-test-pass' }); assert.equal(r.status, 200); assert.match(r.data.entry.privateKey, /^[0-9a-f]{64}$/)
  r = await call('POST', { action: 'delete', id: entry.id, passphrase: 'route-test-pass' }); assert.equal(r.status, 200)
  r = await call('POST', { action: 'remove', id }); assert.equal(r.status, 200)
  r = await call('GET'); assert.equal(r.data.jobs.length, 0)
  console.log('路由：通过')
} finally {
  for (const d of effects) await d()
  await rm(home, { recursive: true, force: true })
}

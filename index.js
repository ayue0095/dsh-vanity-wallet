/**
 * 钱包靓号生成器 · Host 半边。
 *
 * - 一条只给本机主人用的路由（DSH 的 Connection 桥）：
 *     GET  → 任务列表、私钥库里的地址（不含私钥）、本机线程数
 *     POST → start / pause / resume / stop / remove / reveal / delete
 * - 一个只读工具 vanity_wallet_status：让助手能看到任务进度和库里的地址。
 *   工具里没有任何能拿到私钥、口令或开任务的路：私钥只在页面上、凭口令显示。
 *
 * 私钥库在 ~/.dsh/dsh-vanity-wallet/vault.json（只有密文）。
 */
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Vault, VaultError } from './lib/vault.js'
import { JobManager, cpuCount, defaultThreads, MAX_TARGET } from './lib/jobs.js'
import { BASE58, MAX_RULE, SECOND_CHARS } from './lib/tron.js'

export const name = 'dsh-vanity-wallet'
export const inject = ['connection']

const ROUTE = '/api/dsh-vanity-wallet/state'
const MAX_BODY = 16 * 1024
const VAULT_FILE = join(homedir(), '.dsh', 'dsh-vanity-wallet', 'vault.json')

function json(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

async function readJson(request) {
  try {
    const text = await request.text()
    if (text.length > MAX_BODY) return undefined
    const value = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

async function hostImport(ctx, name) {
  const anchors = []
  if (ctx?.baseUrl) {
    const base = String(ctx.baseUrl)
    anchors.push(join(base.startsWith('file:') ? fileURLToPath(base) : base, '_dsh-vanity-wallet.js'))
  }
  if (process.env.DSH_INSTALL_DIR) anchors.push(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  for (const arg of process.argv.slice(1)) if (typeof arg === 'string' && isAbsolute(arg)) anchors.push(arg, join(arg, 'package.json'))
  for (const anchor of anchors) {
    try {
      return await import(pathToFileURL(createRequire(anchor).resolve(name)).href)
    } catch {}
  }
  return null
}

function fmtCount(n) {
  if (n >= 1e8) return (n / 1e8).toFixed(1) + ' 亿'
  if (n >= 1e4) return (n / 1e4).toFixed(1) + ' 万'
  return String(n)
}

const STATE_ZH = { running: '运行中', paused: '已暂停', stopping: '正在停止', completed: '已完成', stopped: '已停止', failed: '出错停止' }

export function apply(ctx) {
  const vault = new Vault(VAULT_FILE)
  let version = 0
  const jobs = new JobManager({
    vault,
    workerUrl: new URL('./lib/worker.js', import.meta.url),
    onChange: () => { version++ },
    logger: ctx.logger,
  })
  ctx.effect(() => async () => { await jobs.dispose() }, 'dsh-vanity-wallet: stop workers')

  const snapshot = async () => {
    let entries = []
    let vaultError = null
    try {
      entries = await vault.list()
    } catch (error) {
      vaultError = String(error?.message ?? error).slice(0, 200)
    }
    const status = await vault.status().catch(() => ({ exists: false }))
    return {
      version,
      jobs: jobs.list(),
      vault: { file: VAULT_FILE.replace(homedir(), '~'), exists: status.exists, entries, error: vaultError },
      limits: { cpus: cpuCount(), defaultThreads: defaultThreads(), maxTarget: MAX_TARGET, maxRule: MAX_RULE, alphabet: BASE58, secondChars: SECOND_CHARS },
    }
  }

  const act = async body => {
    const id = typeof body.id === 'string' ? body.id : ''
    switch (body.action) {
      case 'start': return { job: await jobs.start(body) }
      case 'pause': return { job: jobs.pause(id) }
      case 'resume': return { job: jobs.resume(id) }
      case 'stop': return { job: jobs.stop(id) }
      case 'remove': jobs.remove(id); return {}
      case 'reveal': return { entry: await vault.reveal(id, String(body.passphrase ?? '')) }
      case 'delete': { const entry = await vault.remove(id, String(body.passphrase ?? '')); version++; return { entry } }
      default: return null
    }
  }

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method === 'GET') return json(200, await snapshot())
        const body = await readJson(request)
        if (!body) return json(400, { error: { code: 'INVALID_REQUEST', message: '请求格式不对' } })
        const result = await act(body)
        if (!result) return json(400, { error: { code: 'UNKNOWN_ACTION', message: '不认识的操作' } })
        return json(200, result)
      } catch (error) {
        const code = error instanceof VaultError || error?.code ? String(error.code ?? 'INVALID') : 'INVALID'
        const message = String(error?.message ?? error).slice(0, 300)
        return json(400, { error: { code, message } })
      }
    },
  }), 'dsh-vanity-wallet: local route')

  ctx.inject(['tools'], async scoped => {
    const toolkit = await hostImport(ctx, '@deepseek-ai/dsh-tools')
    if (!toolkit?.defineTool) {
      ctx.logger?.warn?.('dsh-vanity-wallet: dsh-tools not resolvable, status tool skipped')
      return
    }
    const output = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] }
    scoped.tools.register(toolkit.defineTool({
      host: 'independent',
      output,
      name: 'vanity_wallet_status',
      description: '查看钱包靓号生成器（TRON）的任务进度和私钥库里已存的靓号地址。只读：结果里只有公开地址，没有私钥；开任务、查看私钥都只能由用户在左侧栏「钱包靓号」页面上凭口令操作。',
      parameters: {},
      execute: async () => {
        const list = jobs.list()
        const entries = await vault.list().catch(() => [])
        const lines = []
        lines.push(list.length ? `任务 ${list.length} 个：` : '现在没有任务。')
        for (const job of list) {
          const rule = [job.prefix && `T${job.prefix}…`, job.suffix && `…${job.suffix}`].filter(Boolean).join(' ') + (job.caseInsensitive ? '（不分大小写）' : '')
          lines.push(`- ${rule}｜${STATE_ZH[job.state] ?? job.state}｜命中 ${job.hits.length}/${job.target}，入库 ${job.saved}｜已试 ${fmtCount(job.attempts)} 次，${job.rate ? fmtCount(job.rate) + ' 次/秒' : '—'}，平均约 ${fmtCount(job.expected)} 次中一个｜${job.threads} 线程${job.error ? '｜' + job.error : ''}`)
          for (const hit of job.hits) lines.push(`    ${hit.address}${hit.saved ? '' : '（还没入库）'}`)
        }
        lines.push(entries.length ? `私钥库里有 ${entries.length} 个地址（最新在前）：` : '私钥库里还没有地址。')
        for (const entry of entries.slice(0, 50)) lines.push(`- ${entry.address}  ${entry.label}  ${entry.createdAt.slice(0, 16).replace('T', ' ')}`)
        if (entries.length > 50) lines.push(`……另有 ${entries.length - 50} 个没列出`)
        return lines.join('\n')
      },
    }))
  })
}

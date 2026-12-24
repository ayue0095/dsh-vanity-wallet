/**
 * 钱包靓号生成器 · 页面半边：左侧栏一个「钱包靓号」入口，主区域一页。
 * 页面上的数据都来自 Host 半边的本机路由；私钥只在用户输入口令后显示在这一页上，
 * 一分钟后自动隐藏，离开页面即丢弃，不进任何缓存。
 */
window.__ModuleLoader__.load({
  id: 'dsh-vanity-wallet',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React

    const PANEL_ID = 'dsh-vanity-wallet:page'
    const NS = 'dsh-vanity-wallet'
    const ROUTE = 'api/dsh-vanity-wallet/state'
    const POLL_MS = 1000
    const REVEAL_MS = 60_000

    const zh = {
      panel: '钱包靓号',
      title: '钱包靓号生成器',
      intro: '在本机不停生成 TRON 钱包，找出开头或结尾是你想要的字符的地址。命中的私钥立即加密存进本机私钥库，只有凭口令才能在这一页上看到。',
      newJob: '新建任务',
      prefix: '前缀（T 后面接的字符）',
      suffix: '后缀（地址结尾）',
      prefixHint: 'T 后面第一个字符只会是 {chars} 之一',
      prefixPh: '例如 RE',
      suffixPh: '例如 8888',
      caseInsensitive: '不区分大小写',
      target: '要几个',
      threads: '线程数',
      threadsHint: '本机 {n} 个核心',
      label: '备注（可不填）',
      passphrase: '私钥库口令',
      passphraseNew: '设一个私钥库口令（至少 8 位）',
      passphraseConfirm: '再输一次口令',
      passphraseNewHint: '这是新建私钥库。口令忘了，库里的私钥就再也解不开，请自己记好。',
      mismatch: '两次口令不一样',
      estimate: '平均约 {attempts} 次中一个；按 {threads} 线程、每线程约 6 万次/秒估，约 {time} 一个。',
      estimateRunning: '平均约 {attempts} 次中一个',
      start: '开始生成',
      starting: '正在解锁私钥库…',
      jobs: '任务',
      noJobs: '还没有任务。',
      vault: '私钥库',
      vaultEmpty: '私钥库里还没有地址。',
      vaultFile: '只存密文，文件在 {file}',
      state_running: '运行中',
      state_paused: '已暂停',
      state_stopping: '正在停止',
      state_completed: '已完成',
      state_stopped: '已停止',
      state_failed: '出错停止',
      ci: '不分大小写',
      tried: '已试 {n} 次',
      rate: '{n} 次/秒',
      elapsed: '用时 {t}',
      hits: '命中 {n}/{target}',
      saved: '已入库',
      notSaved: '还没入库',
      pause: '暂停',
      resume: '继续',
      stop: '停止',
      remove: '移除',
      copy: '复制',
      copied: '已复制',
      reveal: '查看私钥',
      hide: '隐藏',
      delete: '删除',
      cancel: '取消',
      confirm: '确定',
      revealPrompt: '输入私钥库口令查看这一条的私钥',
      deletePrompt: '删除后这个私钥再也找不回来。输入口令确认删除',
      privateKey: '私钥（十六进制）',
      revealWarn: '不要截图、不要发给任何人。一分钟后自动隐藏。',
      loading: '正在读取…',
      offline: '没连上本机服务。',
      retry: '再试一次',
      count: '{n} 个',
      seconds: '{n} 秒',
      minutes: '{n} 分钟',
      hours: '{n} 小时',
      days: '{n} 天',
      years: '{n} 年',
      tooLong: '太久了（超过 100 年）',
      wan: '{n}万',
      yi: '{n}亿',
    }
    const en = {
      panel: 'Vanity wallet',
      title: 'Vanity wallet generator',
      intro: 'Generates TRON wallets on this machine until an address starts or ends with the characters you want. Each matching private key is encrypted into the local vault right away and can only be shown on this page with the passphrase.',
      newJob: 'New job',
      prefix: 'Prefix (after the leading T)',
      suffix: 'Suffix (end of address)',
      prefixHint: 'The character after T is always one of {chars}',
      prefixPh: 'e.g. RE',
      suffixPh: 'e.g. 8888',
      caseInsensitive: 'Ignore case',
      target: 'How many',
      threads: 'Threads',
      threadsHint: '{n} cores on this machine',
      label: 'Note (optional)',
      passphrase: 'Vault passphrase',
      passphraseNew: 'Choose a vault passphrase (8+ characters)',
      passphraseConfirm: 'Repeat the passphrase',
      passphraseNewHint: 'This creates a new vault. If you forget the passphrase, the keys in it cannot be recovered.',
      mismatch: 'The passphrases differ',
      estimate: 'About {attempts} tries per match; at about 60k tries/s per thread on {threads} threads, roughly {time} each.',
      estimateRunning: 'About {attempts} tries per match',
      start: 'Start',
      starting: 'Unlocking the vault…',
      jobs: 'Jobs',
      noJobs: 'No jobs yet.',
      vault: 'Vault',
      vaultEmpty: 'The vault has no addresses yet.',
      vaultFile: 'Ciphertext only, stored in {file}',
      state_running: 'Running',
      state_paused: 'Paused',
      state_stopping: 'Stopping',
      state_completed: 'Completed',
      state_stopped: 'Stopped',
      state_failed: 'Failed',
      ci: 'ignore case',
      tried: '{n} tries',
      rate: '{n}/s',
      elapsed: '{t} elapsed',
      hits: '{n}/{target} found',
      saved: 'Saved',
      notSaved: 'Not saved yet',
      pause: 'Pause',
      resume: 'Resume',
      stop: 'Stop',
      remove: 'Remove',
      copy: 'Copy',
      copied: 'Copied',
      reveal: 'Show key',
      hide: 'Hide',
      delete: 'Delete',
      cancel: 'Cancel',
      confirm: 'Confirm',
      revealPrompt: 'Enter the vault passphrase to show this private key',
      deletePrompt: 'A deleted key cannot be recovered. Enter the passphrase to delete',
      privateKey: 'Private key (hex)',
      revealWarn: 'Do not screenshot or share it. Hidden again after one minute.',
      loading: 'Loading…',
      offline: 'Could not reach the local service.',
      retry: 'Retry',
      count: '{n}',
      seconds: '{n} s',
      minutes: '{n} min',
      hours: '{n} h',
      days: '{n} days',
      years: '{n} years',
      tooLong: 'too long (over 100 years)',
      wan: '{n}×10⁴',
      yi: '{n}×10⁸',
    }

    const CSS = `
.vw-page{--vw-inset:clamp(24px,4vw,48px);--vw-tertiary:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));--vw-hairline:var(--dsw-alias-border-l2);display:flex;flex-direction:column;align-items:center;box-sizing:border-box;height:100%;padding:0 var(--vw-inset);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
@media (max-width:767px){.vw-page{--vw-inset:20px}}
.vw-page>*{flex:none;width:100%;max-width:880px}
.vw-head{box-sizing:border-box;padding-top:28px;padding-bottom:12px}
[data-platform='darwin'] .vw-head{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.vw-title{margin:0;font-size:20px;font-weight:500;line-height:28px}
.vw-intro{margin:4px 0 0;color:var(--dsw-alias-label-secondary)}
.vw-body{flex:1;min-height:0;width:calc(100% + 2 * var(--vw-inset));max-width:none;margin-inline:calc(-1 * var(--vw-inset));display:flex;flex-direction:column;align-items:center;gap:28px;box-sizing:border-box;padding:16px var(--vw-inset) 48px;overflow-x:hidden;overflow-y:auto}
.vw-body>*{flex:none;width:100%;max-width:880px}
.vw-section{display:flex;flex-direction:column;gap:10px}
.vw-section-head{display:flex;align-items:baseline;gap:8px}
.vw-section-title{margin:0;font-size:14px;line-height:22px;font-weight:500}
.vw-count,.vw-sub{font-size:12px;line-height:18px;color:var(--vw-tertiary)}
.vw-card{box-sizing:border-box;padding:16px;border-radius:var(--dsw-radius-lg,12px);box-shadow:inset 0 0 0 var(--dsh-hairline-width,0.5px) var(--vw-hairline);background:var(--dsw-alias-bg-layer-1,transparent)}
.vw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px 16px}
.vw-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.vw-field>span{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.vw-field small{font-size:11px;line-height:16px;color:var(--vw-tertiary)}
.vw-input{box-sizing:border-box;height:30px;padding:0 10px;border:none;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-layer-2);box-shadow:inset 0 0 0 var(--dsh-hairline-width,0.5px) var(--vw-hairline);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;min-width:0}
.vw-input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:0}
.vw-mono{font-family:var(--dsh-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace)}
.vw-check{display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer}
.vw-form-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:14px}
.vw-estimate{flex:1 1 260px;margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.vw-error{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}
.vw-warn{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-warn-primary)}
.vw-btn{box-sizing:border-box;display:inline-flex;flex:none;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 10px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;box-shadow:inset 0 0 0 var(--dsh-hairline-width,0.5px) var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}
.vw-btn:disabled{cursor:not-allowed;opacity:.4}
.vw-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
@media (hover:hover){.vw-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}}
.vw-btn[data-primary]{height:30px;padding:0 16px;background:var(--dsw-alias-brand-primary);box-shadow:none;color:var(--dsw-alias-label-on-brand,#fff);font-size:13px;font-weight:500}
@media (hover:hover){.vw-btn[data-primary]:hover:not(:disabled){background:var(--dsw-alias-brand-primary);filter:brightness(1.08)}}
.vw-btn[data-danger]{color:var(--dsw-alias-state-error-primary)}
.vw-list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.vw-row{padding:14px 2px;border-bottom:0.5px solid var(--vw-hairline)}
.vw-row-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.vw-rule{margin:0;font-size:14px;line-height:20px;font-weight:500}
.vw-tag{display:inline-flex;align-items:center;border-radius:999px;padding:1px 8px;font-size:11px;line-height:17px;font-weight:500;white-space:nowrap}
.vw-tag[data-tone='neutral']{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.vw-tag[data-tone='brand']{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary)}
.vw-tag[data-tone='success']{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#2e9e6a) 12%,transparent);color:var(--dsw-alias-state-success-primary,#2e9e6a)}
.vw-tag[data-tone='danger']{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary)}
.vw-actions{display:flex;flex:none;flex-wrap:wrap;gap:8px;margin-left:auto}
.vw-stats{display:flex;flex-wrap:wrap;gap:4px 16px;margin:6px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.vw-progress{position:relative;height:2px;margin-top:10px;border-radius:1px;overflow:hidden;background:var(--dsw-alias-border-l1)}
.vw-progress>i{position:absolute;inset:0 auto 0 0;border-radius:1px;background:var(--dsw-alias-brand-primary)}
.vw-progress[data-indeterminate]>i{width:30%;animation:vw-slide 1.1s ease-in-out infinite}
@keyframes vw-slide{from{transform:translateX(-100%)}to{transform:translateX(334%)}}
@media (prefers-reduced-motion:reduce){.vw-progress[data-indeterminate]>i{animation:none;width:100%;opacity:.5}}
.vw-hits{display:flex;flex-direction:column;gap:4px;margin:10px 0 0;padding:0;list-style:none}
.vw-hit{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:13px}
.vw-addr{overflow-wrap:anywhere}
.vw-addr b{color:var(--dsw-alias-brand-primary);font-weight:600}
.vw-inline{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px}
.vw-inline .vw-input{flex:1 1 220px}
.vw-secret{margin-top:10px;padding:10px 12px;border-radius:var(--dsw-radius-sm,6px);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 8%,transparent);display:flex;flex-direction:column;gap:6px}
.vw-secret code{font-size:12px;line-height:18px;overflow-wrap:anywhere;user-select:all}
.vw-status{margin:0;color:var(--vw-tertiary)}
`

    function PanelIcon(owner) {
      const size = (owner && owner.size) || 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        style: { display: 'block', flex: 'none' },
      },
      h('rect', { x: 2, y: 4, width: 12, height: 9, rx: 2 }),
      h('path', { d: 'M4 4V3.5A1.5 1.5 0 0 1 5.5 2h6' }),
      h('path', { d: 'M10.5 8.5h3.5' }),
      h('path', { d: 'M7 7.2l.5 1 1.1.2-.8.8.2 1.1-1-.5-1 .5.2-1.1-.8-.8 1.1-.2z' }))
    }

    async function api(method, body) {
      const carrier = globalThis.__DSH_TRANSPORT__ && globalThis.__DSH_TRANSPORT__.fetch
      const send = typeof carrier === 'function' ? carrier : (input, init) => fetch(input, init)
      const init = { method, cache: 'no-store', headers: { accept: 'application/json' } }
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(body)
      }
      const response = await send(new URL(ROUTE, document.baseURI), init)
      let data
      try { data = await response.json() } catch { data = undefined }
      if (!response.ok) {
        const error = new Error((data && data.error && data.error.message) || 'HTTP ' + response.status)
        error.code = data && data.error && data.error.code
        throw error
      }
      return data
    }

    function bigNumber(t, n) {
      if (n >= 1e8) return t('yi', { n: (n / 1e8).toFixed(n >= 1e9 ? 0 : 1) })
      if (n >= 1e4) return t('wan', { n: (n / 1e4).toFixed(n >= 1e5 ? 0 : 1) })
      return String(Math.round(n))
    }

    function duration(t, sec) {
      if (!isFinite(sec)) return t('tooLong')
      if (sec < 60) return t('seconds', { n: Math.max(1, Math.round(sec)) })
      if (sec < 3600) return t('minutes', { n: Math.round(sec / 60) })
      if (sec < 86400 * 2) return t('hours', { n: (sec / 3600).toFixed(sec < 36000 ? 1 : 0) })
      if (sec < 86400 * 365) return t('days', { n: Math.round(sec / 86400) })
      if (sec < 86400 * 365 * 100) return t('years', { n: (sec / 86400 / 365).toFixed(1) })
      return t('tooLong')
    }

    /** 与 Host 的 expectedAttempts 一致的粗估，只用于表单上的提示。 */
    function estimate(prefix, suffix, ci, alphabet) {
      const per = c => {
        if (!ci) return 58
        const lo = c.toLowerCase(), up = c.toUpperCase()
        return lo !== up && alphabet.includes(lo) && alphabet.includes(up) ? 29 : 58
      }
      let n = 1
      Array.from(prefix).forEach((c, i) => { n *= i === 0 ? 25 : per(c) })
      Array.from(suffix).forEach(c => { n *= per(c) })
      return n
    }

    function Address({ address, prefix, suffix, ci }) {
      const head = 1 + (prefix ? prefix.length : 0)
      const tail = suffix ? suffix.length : 0
      return h('span', { className: 'vw-addr vw-mono' },
        address.slice(0, 1),
        prefix ? h('b', null, address.slice(1, head)) : null,
        address.slice(head, address.length - tail),
        tail ? h('b', null, address.slice(address.length - tail)) : null)
    }

    function CopyButton({ text, t }) {
      const [done, setDone] = useState(false)
      useEffect(() => {
        if (!done) return undefined
        const timer = setTimeout(() => setDone(false), 1500)
        return () => clearTimeout(timer)
      }, [done])
      return h('button', {
        type: 'button', className: 'vw-btn',
        onClick: () => { void navigator.clipboard.writeText(text).then(() => setDone(true), () => {}) },
      }, done ? t('copied') : t('copy'))
    }

    function NewJob({ t, limits, vaultExists, onStarted }) {
      const [prefix, setPrefix] = useState('')
      const [suffix, setSuffix] = useState('')
      const [ci, setCi] = useState(false)
      const [target, setTarget] = useState(1)
      const [threads, setThreads] = useState(limits.defaultThreads)
      const [label, setLabel] = useState('')
      const [pass, setPass] = useState('')
      const [pass2, setPass2] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      const attempts = prefix || suffix ? estimate(prefix.trim(), suffix.trim(), ci, limits.alphabet) : 0
      const seconds = attempts / (Math.max(1, threads) * 60000)
      const mismatch = !vaultExists && pass2 && pass !== pass2
      const canStart = !busy && (prefix.trim() || suffix.trim()) && pass.length >= 8 && (vaultExists || pass === pass2)

      const submit = async event => {
        event.preventDefault()
        if (!canStart) return
        setBusy(true)
        setError('')
        try {
          await api('POST', { action: 'start', prefix, suffix, caseInsensitive: ci, target: Number(target), threads: Number(threads), label, passphrase: pass })
          setPass('')
          setPass2('')
          onStarted()
        } catch (err) {
          setError(String(err.message || err))
        } finally {
          setBusy(false)
        }
      }

      const field = (labelText, input, hint) => h('label', { className: 'vw-field' }, h('span', null, labelText), input, hint ? h('small', null, hint) : null)
      return h('form', { className: 'vw-card', onSubmit: submit },
        h('div', { className: 'vw-grid' },
          field(t('prefix'), h('input', { className: 'vw-input vw-mono', value: prefix, maxLength: limits.maxRule, placeholder: t('prefixPh'), onChange: e => setPrefix(e.target.value), spellCheck: false, autoComplete: 'off' }), t('prefixHint', { chars: limits.secondChars })),
          field(t('suffix'), h('input', { className: 'vw-input vw-mono', value: suffix, maxLength: limits.maxRule, placeholder: t('suffixPh'), onChange: e => setSuffix(e.target.value), spellCheck: false, autoComplete: 'off' })),
          field(t('target'), h('input', { className: 'vw-input', type: 'number', min: 1, max: limits.maxTarget, value: target, onChange: e => setTarget(e.target.value) })),
          field(t('threads'), h('input', { className: 'vw-input', type: 'number', min: 1, max: limits.cpus, value: threads, onChange: e => setThreads(Number(e.target.value) || 1) }), t('threadsHint', { n: limits.cpus })),
          field(t('label'), h('input', { className: 'vw-input', value: label, maxLength: 40, onChange: e => setLabel(e.target.value) })),
          field(vaultExists ? t('passphrase') : t('passphraseNew'), h('input', { className: 'vw-input', type: 'password', value: pass, autoComplete: vaultExists ? 'current-password' : 'new-password', onChange: e => setPass(e.target.value) })),
          vaultExists ? null : field(t('passphraseConfirm'), h('input', { className: 'vw-input', type: 'password', value: pass2, autoComplete: 'new-password', onChange: e => setPass2(e.target.value) }), mismatch ? t('mismatch') : null),
        ),
        h('div', { className: 'vw-form-foot' },
          h('label', { className: 'vw-check' }, h('input', { type: 'checkbox', checked: ci, onChange: e => setCi(e.target.checked) }), t('caseInsensitive')),
          h('p', { className: 'vw-estimate' }, attempts ? t('estimate', { attempts: bigNumber(t, attempts), threads, time: duration(t, seconds) }) : ''),
          h('button', { type: 'submit', className: 'vw-btn', 'data-primary': '', disabled: !canStart }, busy ? t('starting') : t('start'))),
        vaultExists ? null : h('p', { className: 'vw-warn', style: { marginTop: 10 } }, t('passphraseNewHint')),
        error ? h('p', { className: 'vw-error', style: { marginTop: 8 } }, error) : null)
    }

    function JobRow({ job, t, refresh }) {
      const [error, setError] = useState('')
      const act = async action => {
        setError('')
        try { await api('POST', { action, id: job.id }); refresh() } catch (err) { setError(String(err.message || err)) }
      }
      const live = job.state === 'running' || job.state === 'paused' || job.state === 'stopping'
      const tone = job.state === 'completed' ? 'success' : job.state === 'failed' ? 'danger' : job.state === 'running' ? 'brand' : 'neutral'
      const rule = (job.prefix ? 'T' + job.prefix + '…' : 'T…') + (job.suffix ? job.suffix : '')
      return h('li', { className: 'vw-row' },
        h('div', { className: 'vw-row-top' },
          h('p', { className: 'vw-rule vw-mono' }, rule),
          h('span', { className: 'vw-tag', 'data-tone': tone }, t('state_' + job.state)),
          job.caseInsensitive ? h('span', { className: 'vw-tag', 'data-tone': 'neutral' }, t('ci')) : null,
          job.label ? h('span', { className: 'vw-sub' }, job.label) : null,
          h('div', { className: 'vw-actions' },
            job.state === 'running' ? h('button', { type: 'button', className: 'vw-btn', onClick: () => act('pause') }, t('pause')) : null,
            job.state === 'paused' ? h('button', { type: 'button', className: 'vw-btn', onClick: () => act('resume') }, t('resume')) : null,
            job.state === 'running' || job.state === 'paused' ? h('button', { type: 'button', className: 'vw-btn', onClick: () => act('stop') }, t('stop')) : null,
            !live ? h('button', { type: 'button', className: 'vw-btn', onClick: () => act('remove') }, t('remove')) : null)),
        h('div', { className: 'vw-stats' },
          h('span', null, t('hits', { n: job.hits.length, target: job.target })),
          h('span', null, t('tried', { n: bigNumber(t, job.attempts) })),
          job.rate ? h('span', null, t('rate', { n: bigNumber(t, job.rate) })) : null,
          h('span', null, t('elapsed', { t: duration(t, job.elapsedSec) })),
          h('span', null, t('estimateRunning', { attempts: bigNumber(t, job.expected) })),
          h('span', null, job.threads + ' ' + t('threads'))),
        live ? h('div', job.state === 'running'
          ? { className: 'vw-progress', 'data-indeterminate': '', role: 'progressbar', 'aria-label': t('state_running') }
          : { className: 'vw-progress', 'aria-hidden': true }, h('i', { style: job.state === 'running' ? undefined : { width: '100%', opacity: 0.3 } })) : null,
        job.hits.length ? h('ul', { className: 'vw-hits' }, job.hits.map(hit => h('li', { key: hit.address, className: 'vw-hit' },
          h(Address, { address: hit.address, prefix: job.prefix, suffix: job.suffix }),
          h(CopyButton, { text: hit.address, t }),
          h('span', { className: 'vw-sub' }, hit.saved ? t('saved') : t('notSaved'))))) : null,
        job.error ? h('p', { className: 'vw-error', style: { marginTop: 8 } }, job.error) : null,
        error ? h('p', { className: 'vw-error', style: { marginTop: 8 } }, error) : null)
    }

    function VaultRow({ entry, t, refresh }) {
      const [mode, setMode] = useState(null) // 'reveal' | 'delete'
      const [pass, setPass] = useState('')
      const [secret, setSecret] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      useEffect(() => {
        if (!secret) return undefined
        const timer = setTimeout(() => setSecret(null), REVEAL_MS)
        return () => clearTimeout(timer)
      }, [secret])

      const close = () => { setMode(null); setPass(''); setError('') }
      const submit = async event => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          if (mode === 'reveal') {
            const result = await api('POST', { action: 'reveal', id: entry.id, passphrase: pass })
            setSecret(result.entry.privateKey)
          } else {
            await api('POST', { action: 'delete', id: entry.id, passphrase: pass })
            refresh()
          }
          close()
        } catch (err) {
          setError(String(err.message || err))
        } finally {
          setBusy(false)
          setPass('')
        }
      }

      const rule = entry.rule || {}
      return h('li', { className: 'vw-row' },
        h('div', { className: 'vw-row-top' },
          h(Address, { address: entry.address, prefix: rule.prefix, suffix: rule.suffix }),
          h('span', { className: 'vw-sub' }, entry.label),
          h('span', { className: 'vw-sub' }, new Date(entry.createdAt).toLocaleString()),
          h('div', { className: 'vw-actions' },
            h(CopyButton, { text: entry.address, t }),
            secret
              ? h('button', { type: 'button', className: 'vw-btn', onClick: () => setSecret(null) }, t('hide'))
              : h('button', { type: 'button', className: 'vw-btn', onClick: () => { setMode('reveal'); setError('') } }, t('reveal')),
            h('button', { type: 'button', className: 'vw-btn', 'data-danger': '', onClick: () => { setMode('delete'); setError('') } }, t('delete')))),
        mode ? h('form', { className: 'vw-inline', onSubmit: submit },
          h('span', { className: mode === 'delete' ? 'vw-error' : 'vw-sub' }, mode === 'reveal' ? t('revealPrompt') : t('deletePrompt')),
          h('input', { className: 'vw-input', type: 'password', autoFocus: true, value: pass, autoComplete: 'current-password', onChange: e => setPass(e.target.value) }),
          h('button', { type: 'submit', className: 'vw-btn', 'data-danger': mode === 'delete' ? '' : undefined, disabled: busy || pass.length < 8 }, mode === 'reveal' ? t('reveal') : t('delete')),
          h('button', { type: 'button', className: 'vw-btn', onClick: close }, t('cancel'))) : null,
        error ? h('p', { className: 'vw-error', style: { marginTop: 8 } }, error) : null,
        secret ? h('div', { className: 'vw-secret' },
          h('span', { className: 'vw-sub' }, t('privateKey')),
          h('code', { className: 'vw-mono' }, secret),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h(CopyButton, { text: secret, t }),
            h('span', { className: 'vw-warn' }, t('revealWarn')))) : null)
    }

    function VanityPage({ locale, translate }) {
      useSyncExternalStore(locale.subscribe, locale.getSnapshot, locale.getSnapshot)
      const t = translate
      const [data, setData] = useState(null)
      const [offline, setOffline] = useState(false)
      const alive = useRef(true)

      const refresh = useCallback(async () => {
        try {
          const next = await api('GET')
          if (!alive.current) return
          setData(next)
          setOffline(false)
        } catch {
          if (alive.current) setOffline(true)
        }
      }, [])

      useEffect(() => {
        alive.current = true
        void refresh()
        const timer = setInterval(() => { if (!document.hidden) void refresh() }, POLL_MS)
        return () => { alive.current = false; clearInterval(timer) }
      }, [refresh])

      let body
      if (!data) {
        body = offline
          ? h('div', null, h('p', { className: 'vw-error' }, t('offline')), h('button', { type: 'button', className: 'vw-btn', style: { marginTop: 8 }, onClick: refresh }, t('retry')))
          : h('p', { className: 'vw-status' }, t('loading'))
      } else {
        const entries = data.vault.entries
        body = [
          h('section', { key: 'new', className: 'vw-section' },
            h('div', { className: 'vw-section-head' }, h('h2', { className: 'vw-section-title' }, t('newJob'))),
            h(NewJob, { t, limits: data.limits, vaultExists: data.vault.exists, onStarted: refresh })),
          h('section', { key: 'jobs', className: 'vw-section' },
            h('div', { className: 'vw-section-head' }, h('h2', { className: 'vw-section-title' }, t('jobs')), h('span', { className: 'vw-count' }, t('count', { n: data.jobs.length }))),
            data.jobs.length
              ? h('ul', { className: 'vw-list' }, data.jobs.map(job => h(JobRow, { key: job.id, job, t, refresh })))
              : h('p', { className: 'vw-status' }, t('noJobs'))),
          h('section', { key: 'vault', className: 'vw-section' },
            h('div', { className: 'vw-section-head' }, h('h2', { className: 'vw-section-title' }, t('vault')), h('span', { className: 'vw-count' }, t('count', { n: entries.length }))),
            h('p', { className: 'vw-sub', style: { margin: 0 } }, t('vaultFile', { file: data.vault.file })),
            data.vault.error ? h('p', { className: 'vw-error' }, data.vault.error) : null,
            entries.length
              ? h('ul', { className: 'vw-list' }, entries.map(entry => h(VaultRow, { key: entry.id, entry, t, refresh })))
              : h('p', { className: 'vw-status' }, t('vaultEmpty'))),
        ]
      }

      return h('div', { className: 'vw-page' },
        h('style', null, CSS),
        h('header', { className: 'vw-head' },
          h('h1', { className: 'vw-title' }, t('title')),
          h('p', { className: 'vw-intro' }, t('intro'))),
        h('div', { className: 'vw-body' }, body))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-vanity-wallet: page copy')
        const t = ctx.locale.bind(NS)
        const locale = {
          subscribe: listener => ctx.locale.subscribe(listener),
          getSnapshot: () => ctx.locale.getSnapshot(),
        }

        let layout
        ctx.inject(['layout'], scoped => { layout = scoped.layout })
        ctx.effect(() => () => {
          try {
            if (layout && layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) layout.selectPanel(null)
          } catch {}
        }, 'dsh-vanity-wallet: leave the page')

        const Page = () => h(VanityPage, { locale, translate: t })
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Page))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 40, label: () => t('panel'),
        }, PanelIcon))
      },
    }
  },
})

/**
 * TRON 地址推导与靓号规则。只用成熟的密码学库（@noble/curves、@noble/hashes），不自造算法。
 *
 * 私钥（32 字节）→ secp256k1 未压缩公钥 → keccak256 取后 20 字节
 * → 前面加 0x41 → base58check（双 SHA-256 取前 4 字节当校验）→ T 开头、34 个字符的地址。
 *
 * 本模块只做「私钥算出公开地址」，不打印、不保存、不返回私钥。
 */
import { secp256k1 } from '@noble/curves/secp256k1'
import { keccak_256 } from '@noble/hashes/sha3'
import { sha256 } from '@noble/hashes/sha256'

/** TRON 地址用的 base58 字母表（没有 0 O I l）。 */
export const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/**
 * 版本字节 0x41 决定了「T」后面第一个字符只会落在这一段里（按 25 字节数值的上下界算出来的）。
 * 两头的 9 和 Z 只覆盖一部分取值，概率比中间的字母低。
 */
export const SECOND_CHARS = '9ABCDEFGHJKLMNPQRSTUVWXYZ'

/** 前缀、后缀各自的长度上限：再长几乎不可能算到。 */
export const MAX_RULE = 8

const ALPHABET_INDEX = new Map([...BASE58].map((c, i) => [c, i]))

export function base58encode(bytes) {
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++
  // 经典的逐字节进位算法：比 BigInt 快得多，生成循环里每个地址都要走一次。
  const size = ((bytes.length - zeros) * 138 / 100 + 1) | 0
  const digits = new Uint8Array(size)
  let length = 0
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]
    let j = 0
    for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 256 * digits[k]
      digits[k] = carry % 58
      carry = (carry / 58) | 0
    }
    length = j
  }
  let start = size - length
  while (start < size && digits[start] === 0) start++
  let out = '1'.repeat(zeros)
  for (let i = start; i < size; i++) out += BASE58[digits[i]]
  return out
}

export function base58decode(text) {
  let n = 0n
  for (const c of text) {
    const v = ALPHABET_INDEX.get(c)
    if (v === undefined) throw new Error('不是 base58 字符：' + c)
    n = n * 58n + BigInt(v)
  }
  const bytes = []
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn))
    n >>= 8n
  }
  let zeros = 0
  while (zeros < text.length && text[zeros] === '1') zeros++
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes])
}

/** 由 20 字节地址体做 TRON 的 base58check。 */
export function encodeTron(body20) {
  const payload = new Uint8Array(21)
  payload[0] = 0x41
  payload.set(body20, 1)
  const check = sha256(sha256(payload)).subarray(0, 4)
  const full = new Uint8Array(25)
  full.set(payload, 0)
  full.set(check, 21)
  return base58encode(full)
}

/** 校验一个 TRON 地址的格式和校验和。 */
export function isTronAddress(address) {
  if (typeof address !== 'string' || address.length !== 34 || address[0] !== 'T') return false
  let raw
  try { raw = base58decode(address) } catch { return false }
  if (raw.length !== 25 || raw[0] !== 0x41) return false
  const check = sha256(sha256(raw.subarray(0, 21))).subarray(0, 4)
  return check.every((b, i) => b === raw[21 + i])
}

/** 未压缩公钥（65 字节，0x04 开头）→ TRON 地址。 */
export function addressFromPublicKey(uncompressed65) {
  const hash = keccak_256(uncompressed65.subarray(1))
  return encodeTron(hash.subarray(12))
}

/** 私钥 → TRON 地址。私钥无效（0 或 ≥ 群阶）时返回 null，由调用方重新取随机数。 */
export function addressFromPrivateKey(privateKey32) {
  if (!secp256k1.utils.isValidPrivateKey(privateKey32)) return null
  return addressFromPublicKey(secp256k1.getPublicKey(privateKey32, false))
}

/**
 * 校验并规整任务规则。返回 { prefix, suffix, caseInsensitive } 或抛出中文错误。
 * 前缀匹配的是固定的「T」后面那一段。
 */
export function normalizeRule(input) {
  const prefix = String(input?.prefix ?? '').trim()
  const suffix = String(input?.suffix ?? '').trim()
  const caseInsensitive = Boolean(input?.caseInsensitive)
  if (!prefix && !suffix) throw new Error('请至少填写前缀或后缀')
  for (const [name, rule] of [['前缀', prefix], ['后缀', suffix]]) {
    if (rule.length > MAX_RULE) throw new Error(`${name}最多 ${MAX_RULE} 个字符（再长几乎算不到）`)
    for (const c of rule) {
      const ok = BASE58.includes(c) || (caseInsensitive && (BASE58.includes(c.toLowerCase()) || BASE58.includes(c.toUpperCase())))
      if (!ok) throw new Error(`${name}里有 TRON 地址不会出现的字符「${c}」（base58 没有 0 O I l）`)
    }
  }
  if (prefix) {
    const first = prefix[0]
    const ok = SECOND_CHARS.includes(first) || (caseInsensitive && (SECOND_CHARS.includes(first.toLowerCase()) || SECOND_CHARS.includes(first.toUpperCase())))
    if (!ok) throw new Error(`TRON 地址 T 后面的第一个字符只会是 ${SECOND_CHARS} 之一，前缀以「${first}」开头永远算不到`)
  }
  return { prefix, suffix, caseInsensitive }
}

/** 生成一个匹配函数。 */
export function matcher(rule) {
  const pre = rule.caseInsensitive ? rule.prefix.toLowerCase() : rule.prefix
  const suf = rule.caseInsensitive ? rule.suffix.toLowerCase() : rule.suffix
  return address => {
    const hay = rule.caseInsensitive ? address.toLowerCase() : address
    return hay.startsWith(pre, 1) && hay.endsWith(suf)
  }
}

/**
 * 粗略估计平均要试多少次才中一个。
 * 一般字符约 1/58，不区分大小写时有大小写两种写法的字母约 1/29；
 * 前缀第一个字符只在 SECOND_CHARS 的 25 个里出现，按约 1/25 算（两头的 9、Z 更难）。
 */
export function expectedAttempts(rule) {
  const per = c => {
    if (!rule.caseInsensitive) return 58
    const both = c.toLowerCase() !== c.toUpperCase() && BASE58.includes(c.toLowerCase()) && BASE58.includes(c.toUpperCase())
    return both ? 29 : 58
  }
  let n = 1
  ;[...rule.prefix].forEach((c, i) => { n *= i === 0 ? 25 : per(c) })
  for (const c of rule.suffix) n *= per(c)
  return n
}

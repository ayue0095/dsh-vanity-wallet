/**
 * 加密私钥库：命中的私钥只以密文落盘。
 *
 * - 口令 → scrypt（N=2^17, r=8, p=1，盐 16 字节）→ 32 字节密钥。整个库用同一个口令。
 * - 每条私钥用 AES-256-GCM 单独加密，随机 12 字节 IV，并把地址作为附加认证数据（AAD），
 *   密文被挪到别的地址名下会解密失败。
 * - 库里存一段用同一把密钥加密的校验串，口令输错时在开任务之前就能发现，不会用错口令加密新命中。
 * - 文件权限 0600，先写临时文件再改名，写到一半断电不会把库写坏。
 *
 * 这里不打印、不记录私钥和口令。取明文私钥只有 reveal() 一条路，且每次都要口令。
 */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile, chmod } from 'node:fs/promises'
import { dirname } from 'node:path'
import { addressFromPrivateKey } from './tron.js'

const KDF = { name: 'scrypt', N: 131072, r: 8, p: 1 }
const CHECK_TEXT = 'dsh-vanity-wallet:check:v1'
const MIN_PASSPHRASE = 8

function scrypt(passphrase, salt, params) {
  return new Promise((resolve, reject) => {
    scryptCb(passphrase, salt, 32, { N: params.N, r: params.r, p: params.p, maxmem: 256 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

function seal(key, plain, aad) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ct = Buffer.concat([cipher.update(plain), cipher.final()])
  return { iv: iv.toString('base64'), ct: ct.toString('base64'), tag: cipher.getAuthTag().toString('base64') }
}

function open(key, box, aad) {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'))
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(box.ct, 'base64')), decipher.final()])
}

export class VaultError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function publicEntry(entry) {
  return {
    id: entry.id,
    chain: entry.chain,
    address: entry.address,
    label: entry.label,
    rule: entry.rule,
    createdAt: entry.createdAt,
  }
}

export class Vault {
  constructor(file) {
    this.file = file
    this.queue = Promise.resolve()
  }

  /** 所有写操作排队执行，避免两条命中同时写文件互相覆盖。 */
  serial(task) {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => {})
    return run
  }

  async read() {
    let text
    try {
      text = await readFile(this.file, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return null
      throw error
    }
    const data = JSON.parse(text)
    if (data?.version !== 1 || !Array.isArray(data.entries)) throw new VaultError('VAULT_INVALID', '私钥库文件格式认不出')
    return data
  }

  async write(data) {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
    await rename(tmp, this.file)
    await chmod(this.file, 0o600).catch(() => {})
  }

  async status() {
    const data = await this.read()
    return { exists: Boolean(data), count: data ? data.entries.length : 0, file: this.file }
  }

  async list() {
    const data = await this.read()
    return data ? data.entries.map(publicEntry).reverse() : []
  }

  /**
   * 用口令取得加密密钥。库不存在时用这个口令新建。
   * 返回的 Buffer 由调用方用完后 fill(0)。
   */
  unlock(passphrase) {
    return this.serial(async () => {
      if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) {
        throw new VaultError('PASSPHRASE_SHORT', `口令至少 ${MIN_PASSPHRASE} 位`)
      }
      let data = await this.read()
      if (!data) {
        const salt = randomBytes(16)
        const key = await scrypt(passphrase, salt, KDF)
        data = {
          version: 1,
          kdf: { ...KDF, salt: salt.toString('base64') },
          check: seal(key, Buffer.from(CHECK_TEXT, 'utf8')),
          entries: [],
        }
        await this.write(data)
        return key
      }
      const key = await scrypt(passphrase, Buffer.from(data.kdf.salt, 'base64'), data.kdf)
      let plain
      try {
        plain = open(key, data.check)
      } catch {
        key.fill(0)
        throw new VaultError('PASSPHRASE_WRONG', '口令不对')
      }
      const expected = Buffer.from(CHECK_TEXT, 'utf8')
      if (plain.length !== expected.length || !timingSafeEqual(plain, expected)) {
        key.fill(0)
        throw new VaultError('PASSPHRASE_WRONG', '口令不对')
      }
      return key
    })
  }

  /** 加密并存入一条命中。privateKey 由调用方清零。 */
  add(key, privateKey, { chain, address, label, rule }) {
    return this.serial(async () => {
      const data = await this.read()
      if (!data) throw new VaultError('VAULT_MISSING', '私钥库不存在')
      const entry = {
        id: randomUUID(),
        chain,
        address,
        label: String(label ?? '').slice(0, 60),
        rule,
        createdAt: new Date().toISOString(),
        secret: seal(key, Buffer.from(privateKey), address),
      }
      data.entries.push(entry)
      await this.write(data)
      return publicEntry(entry)
    })
  }

  /** 用口令解出一条私钥（十六进制）。解出后再从私钥算一遍地址，对不上就不给。 */
  async reveal(id, passphrase) {
    const data = await this.read()
    const entry = data?.entries.find(item => item.id === id)
    if (!entry) throw new VaultError('NOT_FOUND', '这条记录不存在')
    const key = await this.unlock(passphrase)
    let plain
    try {
      plain = open(key, entry.secret, entry.address)
    } catch {
      throw new VaultError('DECRYPT_FAILED', '解密失败：密文和地址对不上，文件可能被改过')
    } finally {
      key.fill(0)
    }
    try {
      if (addressFromPrivateKey(plain) !== entry.address) throw new VaultError('MISMATCH', '解出的私钥算出来的地址不对，不予显示')
      return { ...publicEntry(entry), privateKey: plain.toString('hex') }
    } finally {
      plain.fill(0)
    }
  }

  /** 删除一条记录。要口令，因为删了私钥就再也找不回来。 */
  async remove(id, passphrase) {
    const key = await this.unlock(passphrase)
    key.fill(0)
    return this.serial(async () => {
      const data = await this.read()
      const index = data?.entries.findIndex(item => item.id === id) ?? -1
      if (index < 0) throw new VaultError('NOT_FOUND', '这条记录不存在')
      const [removed] = data.entries.splice(index, 1)
      await this.write(data)
      return publicEntry(removed)
    })
  }
}

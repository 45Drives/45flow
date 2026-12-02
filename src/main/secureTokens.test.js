// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const ipc = vi.hoisted(() => ({ handlers: new Map() }))
vi.mock('electron', () => ({
  app: { getPath: () => '/unused', getAppPath: () => '/application' },
  safeStorage: {},
  ipcMain: { handle: (name, handler) => ipc.handlers.set(name, handler) },
}))
import { SecureTokenStore, isTrustedCredentialSender, registerSecureTokenHandlers } from './secureTokens'

let directory
let encryption
let available
let shouldReEncrypt
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), '45flow-secure-tokens-'))
  const key = randomBytes(32)
  available = true
  shouldReEncrypt = false
  encryption = {
    isAsyncEncryptionAvailable: vi.fn(async () => available),
    getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'),
    encryptStringAsync: vi.fn(async value => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body])
    }),
    decryptStringAsync: vi.fn(async value => {
      const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12), { authTagLength: 16 })
      decipher.setAuthTag(value.subarray(12, 28))
      const result = Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8')
      return { result, shouldReEncrypt }
    }),
  }
})
afterEach(() => fs.rmSync(directory, { recursive: true }))

describe('secure desktop credential store', () => {
  it('persists only ciphertext, restores across instances and clears individual connections', async () => {
    const credentials = { token: 'admin-jwt-secret', savedPassword: 'admin-password-secret' }
    const store = new SecureTokenStore(directory, encryption, 'linux')
    expect(await store.set('connection-one', credentials)).toEqual({ persistent: true })
    await store.set('connection-two', { token: 'another-token' })
    const ciphertext = fs.readFileSync(path.join(directory, 'connection-one.bin'))
    expect(ciphertext.includes(Buffer.from(credentials.token))).toBe(false)
    expect(ciphertext.includes(Buffer.from(credentials.savedPassword))).toBe(false)
    if (process.platform !== 'win32') {
      expect(fs.statSync(directory).mode & 0o777).toBe(0o700)
      expect(fs.statSync(path.join(directory, 'connection-one.bin')).mode & 0o777).toBe(0o600)
    }
    const restarted = new SecureTokenStore(directory, encryption, 'linux')
    expect(await restarted.get('connection-one')).toEqual(credentials)
    await restarted.clear('connection-one')
    expect(await restarted.get('connection-one')).toBeNull()
    expect(await restarted.get('connection-two')).toEqual({ token: 'another-token', savedPassword: undefined })
  })

  it.each(['basic_text', 'unknown'])('rejects %s even when Electron reports encryption available', async backend => {
    encryption.getSelectedStorageBackend.mockReturnValue(backend)
    const store = new SecureTokenStore(directory, encryption, 'linux')
    expect(await store.set('connection-one', { token: 'memory-token' })).toEqual({ persistent: false })
    expect((await store.get('connection-one'))?.token).toBe('memory-token')
    expect(fs.readdirSync(directory)).toEqual([])
    expect(encryption.encryptStringAsync).not.toHaveBeenCalled()
    expect(await new SecureTokenStore(directory, encryption, 'linux').get('connection-one')).toBeNull()
  })

  it('leaves encrypted data intact during a temporarily locked keyring and supports logout while locked', async () => {
    await new SecureTokenStore(directory, encryption, 'linux').set('connection-one', { token: 'original' })
    available = false
    const locked = new SecureTokenStore(directory, encryption, 'linux')
    expect(await locked.get('connection-one')).toBeNull()
    expect(fs.readdirSync(directory)).toEqual(['connection-one.bin'])
    await locked.clear('connection-one')
    available = true
    expect(await new SecureTokenStore(directory, encryption, 'linux').get('connection-one')).toBeNull()
  })

  it('removes stale ciphertext when credentials change in memory-only mode', async () => {
    const store = new SecureTokenStore(directory, encryption, 'linux')
    await store.set('connection-one', { token: 'old' })
    available = false
    await store.set('connection-one', { token: 'replacement' })
    expect(fs.readdirSync(directory)).toEqual([])
    expect((await store.get('connection-one'))?.token).toBe('replacement')
  })

  it.each(['darwin', 'win32'])('uses the OS-backed encryption API on %s', async platform => {
    const store = new SecureTokenStore(directory, encryption, platform)
    expect((await store.set('connection-one', { token: 'token' })).persistent).toBe(true)
    expect(encryption.getSelectedStorageBackend).not.toHaveBeenCalled()
  })

  it('re-encrypts stored credentials when the key store asks for it', async () => {
    await new SecureTokenStore(directory, encryption, 'linux').set('connection-one', { token: 'token' })
    const before = fs.readFileSync(path.join(directory, 'connection-one.bin'))
    shouldReEncrypt = true
    expect((await new SecureTokenStore(directory, encryption, 'linux').get('connection-one'))?.token).toBe('token')
    expect(fs.readFileSync(path.join(directory, 'connection-one.bin')).equals(before)).toBe(false)
    shouldReEncrypt = false
    expect((await new SecureTokenStore(directory, encryption, 'linux').get('connection-one'))?.token).toBe('token')
  })

  it('migrates credentials written by the legacy sync API that the async API cannot read', async () => {
    const legacyKey = randomBytes(32)
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', legacyKey, iv)
    const body = Buffer.concat([cipher.update(JSON.stringify({ token: 'legacy-token' }), 'utf8'), cipher.final()])
    const file = path.join(directory, 'connection-one.bin')
    fs.writeFileSync(file, Buffer.concat([iv, cipher.getAuthTag(), body]))
    encryption.isEncryptionAvailable = vi.fn(() => true)
    encryption.decryptString = vi.fn(value => {
      const decipher = createDecipheriv('aes-256-gcm', legacyKey, value.subarray(0, 12), { authTagLength: 16 })
      decipher.setAuthTag(value.subarray(12, 28))
      return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8')
    })
    expect((await new SecureTokenStore(directory, encryption, 'linux').get('connection-one'))?.token).toBe('legacy-token')
    delete encryption.decryptString
    delete encryption.isEncryptionAvailable
    expect((await new SecureTokenStore(directory, encryption, 'linux').get('connection-one'))?.token).toBe('legacy-token')
  })

  it('does not resurrect credentials cleared while a read is decrypting', async () => {
    await new SecureTokenStore(directory, encryption, 'linux').set('connection-one', { token: 'token' })
    shouldReEncrypt = true
    const store = new SecureTokenStore(directory, encryption, 'linux')
    const pending = store.get('connection-one')
    await store.clear('connection-one')
    expect(await pending).toBeNull()
    expect(fs.readdirSync(directory)).toEqual([])
    expect(await store.get('connection-one')).toBeNull()
  })

  it('rejects path traversal, invalid credentials and corrupt ciphertext explicitly', async () => {
    const store = new SecureTokenStore(directory, encryption, 'linux')
    await expect(store.get('../outside')).rejects.toThrow('Invalid credential connection ID')
    await expect(store.clear('')).rejects.toThrow('Invalid credential connection ID')
    await expect(store.set('valid', { token: 42 })).rejects.toThrow('Invalid connection credentials')
    fs.writeFileSync(path.join(directory, 'corrupt.bin'), 'not encrypted')
    await expect(store.get('corrupt')).rejects.toThrow()
    expect(fs.readFileSync(path.join(directory, 'corrupt.bin'), 'utf8')).toBe('not encrypted')
  })

  it('surfaces encryption/write errors without ever writing plaintext', async () => {
    const store = new SecureTokenStore(directory, encryption, 'linux')
    encryption.encryptStringAsync.mockRejectedValue(new Error('keyring locked'))
    await expect(store.set('valid', { token: 'sensitive' })).rejects.toThrow('keyring locked')
    expect(fs.readdirSync(directory)).toEqual([])
    expect((await store.get('valid'))?.token).toBe('sensitive')
    encryption.encryptStringAsync.mockResolvedValue(Buffer.from('ciphertext'))
    const notDirectory = path.join(directory, 'not-directory')
    fs.writeFileSync(notDirectory, 'file')
    await expect(new SecureTokenStore(notDirectory, encryption, 'linux')
      .set('valid', { token: 'sensitive' })).rejects.toThrow()
  })
})

describe('secure token IPC authorization', () => {
  const url = 'file:///application/renderer/index.html'
  function trusted(urlValue = `${url}#/home`) {
    const frame = { url: urlValue }
    const contents = { mainFrame: frame, isDestroyed: () => false }
    return { contents, event: { sender: contents, senderFrame: frame } }
  }
  it('accepts the app main frame including hash navigation', () => {
    const { contents, event } = trusted()
    expect(isTrustedCredentialSender(event, contents, url)).toBe(true)
  })
  it.each(['https://attacker.invalid/', 'file:///other/index.html', 'file://other/application/renderer/index.html'])(
    'rejects navigation to %s', untrusted => {
      const { contents, event } = trusted(untrusted)
      expect(isTrustedCredentialSender(event, contents, url)).toBe(false)
    })
  it('rejects subframes, guest webviews and other windows', () => {
    const { contents, event } = trusted()
    expect(isTrustedCredentialSender({ ...event, senderFrame: { url } }, contents, url)).toBe(false)
    expect(isTrustedCredentialSender({ ...event, sender: {} }, contents, url)).toBe(false)
    expect(isTrustedCredentialSender(event, null, url)).toBe(false)
  })
  it('registers only guarded handlers and returns non-sensitive errors', async () => {
    const { contents } = trusted()
    registerSecureTokenHandlers(() => contents)
    expect([...ipc.handlers.keys()].sort()).toEqual([
      'secureToken:clear', 'secureToken:get', 'secureToken:set', 'secureToken:status',
    ])
    for (const handler of ipc.handlers.values()) {
      await expect(handler({ sender: {}, senderFrame: null }, 'id', { token: 'secret' }))
        .rejects.toThrow('Secure credential storage operation failed')
    }
  })
})

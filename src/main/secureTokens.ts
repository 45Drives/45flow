import fs from 'fs'
import path from 'path'
import { app, safeStorage, ipcMain } from 'electron'
import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { pathToFileURL } from 'url'
import type { ConnectionCredentials } from '../shared/secureTokens'

function validateId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    throw new Error('Invalid credential connection ID')
  }
}

function validateCredentials(value: unknown): asserts value is ConnectionCredentials {
  if (!value || typeof value !== 'object' || !('token' in value) ||
      typeof value.token !== 'string' || value.token.length > 65536 ||
      ('savedPassword' in value && value.savedPassword !== undefined &&
        (typeof value.savedPassword !== 'string' || value.savedPassword.length > 65536))) {
    throw new Error('Invalid connection credentials')
  }
}

export type SecureTokenEncryption = Pick<typeof safeStorage,
  'isAsyncEncryptionAvailable' | 'getSelectedStorageBackend' | 'encryptStringAsync' | 'decryptStringAsync'> &
  // Electron <=44 builds wrote credentials with the sync API. On Linux the async API cannot read
  // those, so keep the sync decrypt (removed in Electron 46) as a one-time migration path.
  Partial<Pick<typeof safeStorage, 'isEncryptionAvailable' | 'decryptString'>>

export class SecureTokenStore {
  private readonly memory = new Map<string, ConnectionCredentials>()
  // Bumped on every set/clear so an in-flight read never caches or rewrites superseded credentials.
  private readonly generations = new Map<string, number>()

  constructor(
    private readonly directory: string,
    private readonly encryption: SecureTokenEncryption = safeStorage,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  async status() {
    const persistent = await this.encryption.isAsyncEncryptionAvailable() &&
      (this.platform !== 'linux' ||
        ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(this.encryption.getSelectedStorageBackend()))
    return { persistent }
  }

  private filename(id: string) {
    validateId(id)
    return path.join(this.directory, `${id}.bin`)
  }

  private bump(id: string) {
    const generation = (this.generations.get(id) ?? 0) + 1
    this.generations.set(id, generation)
    return generation
  }

  async get(id: string): Promise<ConnectionCredentials | null> {
    const filename = this.filename(id)
    const cached = this.memory.get(id)
    if (cached) return { ...cached }
    const generation = this.generations.get(id) ?? 0
    if (!(await this.status()).persistent) return null
    let encrypted: Buffer
    try {
      encrypted = fs.readFileSync(filename)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    const { result: plaintext, shouldReEncrypt } = await this.decrypt(encrypted)
    const credentials: unknown = JSON.parse(plaintext)
    validateCredentials(credentials)
    const result = { token: credentials.token, savedPassword: credentials.savedPassword }
    if ((this.generations.get(id) ?? 0) !== generation) {
      const current = this.memory.get(id)
      return current ? { ...current } : null
    }
    this.memory.set(id, result)
    if (shouldReEncrypt) {
      try {
        await this.persist(id, filename, result, generation)
      } catch {
        console.error('[secureToken] re-encryption failed; keeping existing ciphertext')
      }
    }
    return { ...result }
  }

  private async decrypt(encrypted: Buffer) {
    try {
      return await this.encryption.decryptStringAsync(encrypted)
    } catch (error) {
      const { isEncryptionAvailable, decryptString } = this.encryption
      if (typeof decryptString !== 'function' || typeof isEncryptionAvailable !== 'function') throw error
      let result: string
      try {
        if (!isEncryptionAvailable.call(this.encryption)) throw error
        result = decryptString.call(this.encryption, encrypted)
      } catch {
        throw error
      }
      return { result, shouldReEncrypt: true }
    }
  }

  async set(id: string, credentials: ConnectionCredentials) {
    const filename = this.filename(id)
    validateCredentials(credentials)
    const value = { token: credentials.token, savedPassword: credentials.savedPassword }
    const generation = this.bump(id)
    // Keep a usable session even if persistent storage fails.
    this.memory.set(id, value)
    const status = await this.status()
    if (!status.persistent) {
      if ((this.generations.get(id) ?? 0) === generation) this.removeFile(filename)
      return status
    }
    await this.persist(id, filename, value, generation)
    return status
  }

  async clear(id: string) {
    const filename = this.filename(id)
    this.bump(id)
    this.memory.delete(id)
    this.removeFile(filename)
  }

  private async persist(id: string, filename: string, value: ConnectionCredentials, generation: number) {
    const encrypted = await this.encryption.encryptStringAsync(JSON.stringify(value))
    if ((this.generations.get(id) ?? 0) !== generation) return
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    fs.chmodSync(this.directory, 0o700)
    const temporary = `${filename}.tmp`
    try {
      fs.writeFileSync(temporary, encrypted, { mode: 0o600, flag: 'w' })
      fs.chmodSync(temporary, 0o600)
      fs.renameSync(temporary, filename)
    } finally {
      this.removeFile(temporary)
    }
  }

  private removeFile(filename: string) {
    try {
      fs.unlinkSync(filename)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}

export function isTrustedCredentialSender(event: IpcMainInvokeEvent, contents: WebContents | null, rendererUrl: string) {
  if (!contents || contents.isDestroyed() || event.sender !== contents ||
      !event.senderFrame || event.senderFrame !== contents.mainFrame) return false
  const actual = new URL(event.senderFrame.url)
  const expected = new URL(rendererUrl)
  return actual.origin === expected.origin && actual.protocol === expected.protocol &&
    actual.host === expected.host && actual.pathname === expected.pathname
}

export function registerSecureTokenHandlers(getContents: () => WebContents | null) {
  const store = new SecureTokenStore(path.join(app.getPath('userData'), 'secure-tokens'))
  const rendererUrl = process.env.NODE_ENV === 'development'
    ? `http://localhost:${process.env.ELECTRON_RENDERER_PORT || process.argv[2]}/`
    : pathToFileURL(path.join(app.getAppPath(), 'renderer', 'index.html')).href
  const authorize = (event: IpcMainInvokeEvent) => {
    if (!isTrustedCredentialSender(event, getContents(), rendererUrl)) {
      console.error('[secureToken] rejected untrusted IPC sender')
      throw new Error('Credential access denied')
    }
  }
  const handle = (channel: string, operation: (id: string, credentials: ConnectionCredentials) => unknown) => {
    ipcMain.handle(channel, async (event, id, credentials) => {
      try {
        authorize(event)
        return await operation(id, credentials)
      } catch {
        console.error(`[secureToken] ${channel} failed`)
        throw new Error('Secure credential storage operation failed')
      }
    })
  }
  handle('secureToken:status', () => store.status())
  handle('secureToken:get', id => store.get(id))
  handle('secureToken:set', (id, credentials) => store.set(id, credentials))
  handle('secureToken:clear', id => store.clear(id))
}

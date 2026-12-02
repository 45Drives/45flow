// src/renderer/composables/useApi.ts
import { inject, computed } from 'vue'
import { useRouter } from 'vue-router'
import type { Ref } from 'vue'
import type { Server, ConnectionMeta } from '../types'
import { currentServerInjectionKey, connectionMetaInjectionKey } from '../keys/injection-keys'
import { pushNotification, Notification } from '@45drives/houston-common-ui'
import { clearLastSession } from './useSessionPersistence'
import { useConnections } from './useConnections'
import { mfaChallenge } from './staffMfa'
import type { Connection } from './useConnections'

export type ServerResult<T = any> = {
    connectionId: string
    serverName: string
    serverIp: string
    success: boolean
    data?: T
    error?: string
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
type ApiInit = RequestInit & {
    timeoutMs?: number
    retry?: number
    retryDelayMs?: number
    parse?: 'json' | 'text' | 'auto' | 'blob' | 'stream'
    suppressAuthRedirect?: boolean
    _isReauth?: boolean
    /** Opt in only for admin APIs with explicit, useful operational error messages. */
    exposeServerMessage?: boolean
}

const DEFAULT_TIMEOUT = 12_000

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

function shouldLogApiInfo(method?: string) {
    const m = String(method || 'GET').toUpperCase() as HttpMethod
    return !['GET', 'HEAD', 'OPTIONS'].includes(m)
}

function shouldRetry(method?: string, err?: any) {
    const m = String(method || 'GET').toUpperCase() as HttpMethod
    if (!['GET', 'HEAD', 'OPTIONS'].includes(m)) return false
    return !err || !('status' in err) // network/timeout errors (no Response)
}

async function parseAuto(res: Response, mode: 'json' | 'text' | 'auto' = 'auto') {
    if (mode === 'text') return res.text()
    if (mode === 'json') {
        if (res.status === 204) return undefined
        const t = await res.text()
        return t ? JSON.parse(t) : undefined
    }
    const ct = res.headers.get('content-type') || ''
    if (ct.includes('application/json')) {
        if (res.status === 204) return undefined
        const t = await res.text()
        return t ? JSON.parse(t) : undefined
    }
    return res.text()
}

const SESSION_EXPIRED_MESSAGE = window.electron?.isWeb
    ? 'Your session ended. Please sign in again.'
    : 'Login token expired or is no longer valid. Please log in again.'

export type UnauthorizedOutcome = 'reauthenticated' | 'signed-out' | 'stale'

const pendingUnauthorized = new Map<string, Promise<UnauthorizedOutcome>>()

/**
 * The server rejected `rejectedToken` for this connection. Sign in again with a remembered
 * password if there is one; otherwise end the session locally, tell the user, and leave the
 * active server (AppShell sends the user to the login screen once the token is gone).
 * Background work (polls, keepalive, WebSocket) calls this too, so a dead session never
 * leaves the app sitting on a page it can no longer load. Concurrent calls share one outcome.
 */
export function handleUnauthorized(
    connectionId: string,
    rejectedToken: string,
    options: { allowReauth?: boolean; loginBaseUrl?: string; navigate?: () => unknown } = {},
): Promise<UnauthorizedOutcome> {
    const key = `${connectionId}\n${rejectedToken}`
    const pending = pendingUnauthorized.get(key)
    if (pending) return pending
    const outcome = resolveUnauthorized(connectionId, rejectedToken, options)
        .finally(() => pendingUnauthorized.delete(key))
    pendingUnauthorized.set(key, outcome)
    return outcome
}

async function resolveUnauthorized(
    connectionId: string,
    rejectedToken: string,
    { allowReauth = true, loginBaseUrl, navigate }: { allowReauth?: boolean; loginBaseUrl?: string; navigate?: () => unknown },
): Promise<UnauthorizedOutcome> {
    const { activeConnection, getConnection, updateConnection } = useConnections()
    const conn = getConnection(connectionId)
    // A late response must not clear a newer login or restore a logged-out session.
    if (!conn || !rejectedToken || conn.token !== rejectedToken) return 'stale'

    let reason = SESSION_EXPIRED_MESSAGE
    if (allowReauth && conn.savedPassword && conn.username) {
        try {
            const loginRes = await fetch(`${loginBaseUrl || conn.baseUrl}/api/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: conn.username, password: conn.savedPassword }),
            })
            if (loginRes.ok) {
                const loginData = await loginRes.json()
                if (loginData.token && conn.token === rejectedToken) {
                    updateConnection(conn.connectionId, {
                        token: loginData.token,
                        tokenIssuedAt: Date.now(),
                        status: 'connected',
                        lastError: undefined,
                    })
                    return 'reauthenticated'
                }
            } else {
                // A saved password cannot supply a second factor; say so instead of a generic expiry.
                const body = await loginRes.json().catch(() => null)
                if (mfaChallenge(body?.error)) reason = 'Two-step sign-in is required. Sign in again and enter your authenticator code.'
            }
        } catch {
            window.appLog?.warn('auth.reauthentication-failed', { connectionId: conn.connectionId })
        }
    }

    if (conn.token !== rejectedToken) return 'stale'
    updateConnection(conn.connectionId, {
        token: '',
        savedPassword: undefined,
        status: 'disconnected',
        lastError: reason,
    })
    pushNotification(new Notification(
        'Login token expired',
        `${conn.name || conn.serverIp}: ${reason}`,
        'warning',
        8000,
    ))
    if (activeConnection.value?.connectionId === conn.connectionId) {
        clearLastSession()
        await navigate?.()
    }
    return 'signed-out'
}

/**
 * Create API client for a specific connection (or active connection if not specified)
 * @param connectionId - Optional connection ID. If not provided, uses active connection.
 * @param options - Opt into nginx HTTPS for APIs that require verified proxy context.
 */
export function useApi(
    connectionId?: string,
    options: { transport?: 'nginx-https'; router?: ReturnType<typeof useRouter> } = {},
) {
    return createApiClient(options.router ?? useRouter(), connectionId, options)
}

function createApiClient(
    router: ReturnType<typeof useRouter>,
    connectionId?: string,
    options: { transport?: 'nginx-https' } = {},
) {
    const { activeConnection, getConnection } = useConnections()

    // Resolve connection: use specified ID or fall back to active
    const connection = computed<Connection | null>(() => {
        if (connectionId) {
            return getConnection(connectionId)
        }
        return activeConnection.value
    })

    const baseUrl = computed(() => {
        const conn = connection.value
        if (!conn?.baseUrl) return ''
        if (options.transport !== 'nginx-https') return conn.baseUrl

        const url = new URL(conn.baseUrl)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            throw new Error('Admin networks require an HTTP or HTTPS server connection.')
        }
        if (url.protocol === 'http:') {
            const port = conn.httpsPort ?? 443
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                throw new Error("Invalid server HTTPS port. Check this server's connection settings.")
            }
            url.protocol = 'https:'
            url.port = String(port)
        }
        return url.href.replace(/\/$/, '')
    })
    const token = computed(() => connection.value?.token ?? '')
    let certificatePreparation: { key: string; promise: Promise<void> } | undefined

    async function prepareCertificate(conn: Connection, requestBaseUrl: string) {
        if (options.transport !== 'nginx-https' || !window.electron || window.electron.isWeb) return
        const ssh = conn.ssh
        if (!ssh) throw new Error('Reconnect to this server to establish SSH access before opening Admin Networks.')
        const details = {
            httpsUrl: requestBaseUrl, host: ssh.server, username: ssh.username,
            port: ssh.port ?? conn.sshPort ?? 22, keyPath: ssh.keyPath,
        }
        const key = JSON.stringify(details)
        if (!certificatePreparation || certificatePreparation.key !== key) {
            const promise = (async () => {
                const result = await window.electron.ipcRenderer.invoke('verify-nginx-certificate-over-ssh', details)
                if (result?.ok !== true) {
                    throw new Error(result?.error || 'Could not verify the nginx HTTPS certificate through SSH.')
                }
            })()
            certificatePreparation = { key, promise }
        }
        const current = certificatePreparation
        try { await current.promise } catch (error) {
            if (certificatePreparation === current) certificatePreparation = undefined
            throw error
        }
    }

    // Build a ConnectionMeta-compatible object from Connection for compatibility
    const meta = computed<ConnectionMeta>(() => {
        if (!connection.value) {
            return { port: 9095 }
        }
        return {
            token: connection.value.token,
            port: connection.value.apiPort,
            httpsHost: connection.value.baseUrl ? new URL(connection.value.baseUrl).hostname : undefined,
            apiBase: connection.value.baseUrl,
            ssh: connection.value.ssh
        }
    })

    async function apiFetch(path: string, init: ApiInit = {}) {
        const conn = connection.value
        if (!conn) throw new Error('No connection selected')
        const requestBaseUrl = baseUrl.value
        if (!requestBaseUrl) throw new Error('API base URL is not set')
        await prepareCertificate(conn, requestBaseUrl)
        const requestToken = conn.token

        const headers = new Headers(init.headers || {})
        if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData)) {
            headers.set('Content-Type', 'application/json')
        }
        if (requestToken && !headers.has('Authorization')) {
            headers.set('Authorization', `Bearer ${requestToken}`)
        }

        const urlPath = path.startsWith('/') ? path : `/${path}`
        const url = `${requestBaseUrl}${urlPath}`

        const method = (init.method || 'GET').toUpperCase()
        const retry = init.retry ?? 1
        const retryDelay = init.retryDelayMs ?? 500
        const parseMode = init.parse ?? 'auto'

        let lastErr: any

        for (let attempt = 0; attempt <= retry; attempt++) {
            const ctrl = new AbortController()
            const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT
            const timer = setTimeout(() => ctrl.abort(new DOMException('Timeout', 'AbortError')), timeoutMs)

            try {
                if (shouldLogApiInfo(method)) {
                    window.appLog?.info('api.request', { url, method, attempt, connectionId: conn.connectionId })
                }
                const signal = init.signal ? AbortSignal.any([ctrl.signal, init.signal]) : ctrl.signal
                const res = await fetch(url, { ...init, method, headers, signal })
                if (shouldLogApiInfo(method)) {
                    window.appLog?.info('api.response', { url, status: res.status, connectionId: conn.connectionId })
                }

                if (res.status === 401) {
                    // If caller wants to handle auth failure itself (polling), don't global-logout
                    if (init.suppressAuthRedirect) {
                        clearTimeout(timer)
                        const e = Object.assign(new Error('Unauthorized'), { status: 401 })
                        throw e
                    }

                    clearTimeout(timer)
                    const outcome = await handleUnauthorized(conn.connectionId, requestToken ?? '', {
                        allowReauth: !init._isReauth,
                        loginBaseUrl: requestBaseUrl,
                        navigate: () => router.push({ name: 'server-selection' }),
                    })
                    // Retry the original request with the new token
                    if (outcome === 'reauthenticated') return apiFetch(path, { ...init, _isReauth: true })

                    const e = Object.assign(new Error(SESSION_EXPIRED_MESSAGE), { status: 401 })
                    throw e
                }

                // Handle 403 premium_required — show friendly notification instead of raw error
                if (res.status === 403) {
                    const body = await res.clone().text().catch(() => '')
                    let parsed: any = null
                    try { parsed = body ? JSON.parse(body) : null } catch { parsed = null }

                    if (parsed?.error === 'premium_required') {
                        clearTimeout(timer)
                        pushNotification(new Notification(
                            'Pro Feature',
                            parsed.message || 'This feature requires a Pro license. Go to Settings → Go Pro to activate.',
                            'warning',
                            8000
                        ))
                        const e = Object.assign(new Error(parsed.message || 'Premium license required'), {
                            status: 403,
                            code: 'premium_required',
                        })
                        throw e
                    }
                    // Fall through to generic error handling for other 403s
                }

                if (!res.ok) {
                    const requestIdHeader = res.headers.get('x-request-id') || ''
                    const detail = await res.text().catch(() => res.statusText)
                    let parsed: any = null
                    try { parsed = detail ? JSON.parse(detail) : null } catch { parsed = null }

                    if (parsed && typeof parsed === 'object' && 'security' in parsed) {
                        window.appLog?.warn?.('api.security', {
                            url,
                            status: res.status,
                            security: (parsed as any).security,
                            connectionId: conn.connectionId
                        })
                    }

                    const requestIdBody = parsed && typeof parsed.requestId === 'string' ? parsed.requestId : ''
                    const requestId = requestIdBody || requestIdHeader
                    const parsedError = parsed && typeof parsed.error === 'string' ? parsed.error : ''
                    const parsedMessage = parsed && typeof parsed.message === 'string' ? parsed.message : ''
                    // Prefer human-readable message over error codes for user-facing errors
                    const scannerMissing = parsedError === 'scanner_unavailable' || parsed?.code === 'scanner_unavailable'
                    const baseMessage = scannerMissing
                        ? 'Malware scanning is required but not installed. An administrator can install it or turn scanning off in Settings.'
                        : res.status >= 500 && !init.exposeServerMessage
                        ? 'Internal server error'
                        : (parsedMessage || parsedError || detail || `HTTP ${res.status}`)

                    const e = Object.assign(new Error(baseMessage), {
                        status: res.status,
                        requestId: requestId || undefined,
                        code: parsedError || (parsed && typeof parsed.code === 'string' ? parsed.code : undefined),
                    })
                    throw e
                }

                clearTimeout(timer)

                if (parseMode === 'stream') return res
                
                // Handle blob parsing separately
                if (parseMode === 'blob') {
                    return await res.blob()
                }
                
                const parsed = await parseAuto(res, parseMode)
                if (parsed && typeof parsed === 'object' && 'security' in (parsed as any)) {
                    window.appLog?.info?.('api.security', {
                        url,
                        status: res.status,
                        security: (parsed as any).security,
                        connectionId: conn.connectionId
                    })
                }
                return parsed

            } catch (err: any) {
                clearTimeout(timer)
                lastErr = err
                const aborted = err?.name === 'AbortError'
                const networkish = aborted || (err instanceof TypeError && !('status' in err))
                const canRetry = attempt < retry && (networkish || shouldRetry(method, err))

                window.appLog?.warn?.('api.request.error', {
                    url,
                    status: err?.status,
                    code: err?.code,
                    requestId: err?.requestId,
                    message: String(err?.message || err),
                    attempt,
                    willRetry: canRetry,
                    connectionId: conn.connectionId
                })

                if (!canRetry) break
                await sleep(retryDelay * Math.pow(2, attempt))
            }
        }

        throw lastErr
    }

    return {
        baseUrl, apiFetch, meta, connection,
        apiFetchAll: <T = any>(connections: Connection[], path: string, init: ApiInit = {}) =>
            fetchAll<T>(connections, path, init, conn => createApiClient(router, conn.connectionId).apiFetch),
    }
}

/**
 * Fetch from multiple servers in parallel
 * Returns results from all servers, including errors for unreachable ones
 * @param connections - Array of connections to fetch from
 * @param path - API path to fetch
 * @param init - Fetch options
 * @returns Array of ServerResult objects with success/error status per server
 */
async function fetchAll<T>(
    connections: Connection[],
    path: string,
    init: ApiInit,
    requestFor: (connection: Connection) => (path: string, init: ApiInit) => Promise<T>,
): Promise<ServerResult<T>[]> {
    if (!connections.length) {
        return []
    }

    const promises = connections.map(async (conn): Promise<ServerResult<T>> => {
        try {
            if (!conn.baseUrl || !conn.token) {
                throw new Error('Invalid connection: missing baseUrl or token')
            }

            const data = await requestFor(conn)(path, init)
            return {
                connectionId: conn.connectionId,
                serverName: conn.name,
                serverIp: conn.serverIp,
                success: true,
                data,
            }
        } catch (err: any) {
            return {
                connectionId: conn.connectionId,
                serverName: conn.name,
                serverIp: conn.serverIp,
                success: false,
                error: err?.message || 'Request failed'
            }
        }
    })

    return Promise.all(promises)
}

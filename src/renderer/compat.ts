// Client/server version handshake with Houston Broadcaster.
//
// To require a newer Broadcaster, set MIN_BROADCASTER_VERSION (for example '3.0.0').
// null accepts every server. The server sets its own minimum client version in
// houston-broadcaster server/config/compat.js and reports it from GET /api/compat.
export const MIN_BROADCASTER_VERSION: string | null = null

export const CLIENT_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''
export const CLIENT_VERSION_HEADER = 'X-45Flow-Client-Version'

export function clientVersionHeaders(): Record<string, string> {
    return CLIENT_VERSION ? { [CLIENT_VERSION_HEADER]: CLIENT_VERSION } : {}
}

/** [major, minor, patch] from "1.2.3", "v1.2.3" or "1.2.3-2"; null when unparseable. */
export function parseVersion(value: unknown): [number, number, number] | null {
    const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:[-+][0-9A-Za-z.-]{0,64})?$/.exec(String(value ?? '').trim())
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

export function compareVersions(a: unknown, b: unknown): number | null {
    const left = parseVersion(a)
    const right = parseVersion(b)
    if (!left || !right) return null
    for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1
    return 0
}

export type ServerCompat = { version?: string | null; minClientVersion?: string | null }
export type CompatVerdict =
    | { ok: true }
    | { ok: false; reason: 'server_update_required' | 'client_update_required' | 'server_version_unknown'; message: string }

type CompatOptions = { clientVersion?: string; minServerVersion?: string | null }

/**
 * Decide whether this app and a server can work together.
 * `server` is null when the server predates the handshake (GET /api/compat returned 404).
 */
export function evaluateCompat(
    server: ServerCompat | null,
    { clientVersion = CLIENT_VERSION, minServerVersion = MIN_BROADCASTER_VERSION }: CompatOptions = {},
): CompatVerdict {
    if (minServerVersion && parseVersion(minServerVersion)) {
        const order = compareVersions(server?.version, minServerVersion)
        if (order === null || order < 0) {
            const current = parseVersion(server?.version) ? ` (it runs ${server!.version})` : ''
            return {
                ok: false,
                reason: 'server_update_required',
                message: `This version of 45Flow needs Houston Broadcaster ${minServerVersion} or newer on the server${current}. Update Broadcaster on the server, or use an earlier 45Flow version.`,
            }
        }
    }
    const minClient = server?.minClientVersion
    if (minClient && parseVersion(minClient)) {
        const order = compareVersions(clientVersion, minClient)
        if (order !== null && order < 0) {
            return {
                ok: false,
                reason: 'client_update_required',
                message: `This server needs 45Flow ${minClient} or newer (this app is ${clientVersion}). Update 45Flow, then sign in again.`,
            }
        }
    }
    return { ok: true }
}

/**
 * Ask the server for its version before sending credentials.
 *
 * A server that predates the handshake answers GET /api/compat with 404 (or 401, or a
 * 200 page that is not a handshake answer); that counts as "older than any minimum".
 * When MIN_BROADCASTER_VERSION is set, any answer that does not prove a new enough
 * server (network error, 403 from the admin network policy, 5xx) blocks sign-in, so
 * the minimum cannot be skipped by a failed check. With no minimum set those failures
 * do not block: the sign-in request reports them, and the server still enforces its
 * own minimum client version (HTTP 426).
 */
export async function checkServerCompat(
    fetchPath: (path: string) => Promise<Response>,
    options: CompatOptions = {},
): Promise<CompatVerdict> {
    let res: Response
    try {
        res = await fetchPath('/api/compat')
    } catch {
        return unverifiedServer(options, 'the server could not be reached')
    }
    const body = await res.json().catch(() => null)
    if (res.ok) {
        const isHandshake = body && typeof body === 'object' && 'version' in body
        return evaluateCompat(isHandshake ? body : null, options)
    }
    if (res.status === 404 || res.status === 401) return evaluateCompat(null, options)
    const detail = typeof body?.message === 'string' ? body.message
        : typeof body?.error === 'string' ? body.error
        : `HTTP ${res.status}`
    return unverifiedServer(options, detail)
}

function unverifiedServer({ minServerVersion = MIN_BROADCASTER_VERSION }: CompatOptions, detail: string): CompatVerdict {
    if (!minServerVersion || !parseVersion(minServerVersion)) return { ok: true }
    return {
        ok: false,
        reason: 'server_version_unknown',
        message: `45Flow could not confirm the server runs Houston Broadcaster ${minServerVersion} or newer (${detail.slice(0, 200)}). Check the connection and try again.`,
    }
}

/**
 * Readable text for a failed sign-in. The server returns 403 staff_access_required and
 * 426 client_update_required with their own message; a bare "Invalid credentials" gets
 * a hint about the account usually at fault after an upgrade.
 */
export function signInFailureMessage(status: number, body: { error?: string; message?: string } | null, username = ''): string {
    if (body?.message) return body.message
    if (status === 401 && (!body?.error || body.error === 'Invalid credentials')) {
        return invalidCredentialsHint(username)
    }
    return body?.error || `HTTP ${status}`
}

export function invalidCredentialsHint(username = ''): string {
    const base = 'Incorrect username or password.'
    if (username.trim() === 'root') {
        return `${base} On Ubuntu and Debian, root usually has no password. Sign in with the administrator account you use for sudo instead.`
    }
    return `${base} Use a server administrator account. An account with no password (SSH key only) needs one first: run "sudo passwd <username>" on the server.`
}

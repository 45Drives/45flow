import { computed, ref, shallowRef } from 'vue'
import { CLIENT_VERSION, clientVersionHeaders } from '../compat'
import checkerSource from '../assets/upgrade-readiness.py?raw'
import preparationGuide from '../../../docs/server-upgrade-readiness.md?raw'
import { handleUnauthorized } from './useApi'
import { useConnections } from './useConnections'

export type UpgradeCheck = {
    code: string
    status: 'pass' | 'warning' | 'blocked'
    title: string
    message: string
    remedy: string
    command?: string
    details?: string[]
}
export type UpgradeReport = {
    schemaVersion: 1
    policyVersion: string
    targetVersion: string
    installMode: 'fresh' | 'upgrade'
    checkedAt: string
    ready: boolean
    checks: UpgradeCheck[]
}
type Selection = { apiBase: string; token: string; serverName: string; targetVersion: string }
type Phase = 'review' | 'scheduled' | 'unknown' | 'complete'
class SessionError extends Error {}
const visible = ref(false)
const busy = ref(false)
const selection = shallowRef<Selection | null>(null)
const report = shallowRef<UpgradeReport | null>(null)
const error = ref('')
const notice = ref('')
const acknowledgeWarnings = ref(false)
const phase = ref<Phase>('review')
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

// Match the Broadcaster API's package syntax; the checker decides if the target is supported.
export function isUpgradePackageVersion(value: unknown): value is string {
    return typeof value === 'string' && value.length <= 100 && /^\d+\.\d+\.\d+-\d+[A-Za-z0-9.+~]*$/.test(value)
}

export function isUpgradeReport(value: unknown, target: string): value is UpgradeReport {
    return object(value) && value.schemaVersion === 1 && value.policyVersion === '2.6.1'
        && value.targetVersion === target && ['fresh', 'upgrade'].includes(String(value.installMode))
        && typeof value.checkedAt === 'string' && Number.isFinite(Date.parse(value.checkedAt))
        && typeof value.ready === 'boolean' && Array.isArray(value.checks)
        && value.checks.length > 0 && value.checks.length <= 50
        && value.checks.every(check => object(check) && ['pass', 'warning', 'blocked'].includes(String(check.status))
            && ['code', 'title', 'message', 'remedy'].every(key => typeof check[key] === 'string')
            && (check.command === undefined || typeof check.command === 'string')
            && (check.details === undefined || (Array.isArray(check.details) && check.details.every(item => typeof item === 'string'))))
        && value.ready === value.checks.every(check => check.status !== 'blocked')
}

async function request(target: Selection, path: string, body?: Record<string, unknown>): Promise<unknown> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 300_000)
    try {
        const response = await fetch(`${target.apiBase}${path}`, {
            method: body ? 'POST' : 'GET',
            headers: { Authorization: `Bearer ${target.token}`, ...clientVersionHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}),
            signal: controller.signal,
        })
        const data: unknown = await response.json().catch(() => null)
        if (!response.ok) {
            if (response.status === 401) {
                const connection = useConnections().connections.find(conn => conn.baseUrl === target.apiBase && conn.token === target.token)
                if (connection) {
                    const outcome = await handleUnauthorized(connection.connectionId, target.token, { loginBaseUrl: target.apiBase })
                    if (outcome === 'reauthenticated') {
                        target.token = connection.token
                        throw new SessionError('Your session was renewed. Recheck safety before submitting another upgrade request.')
                    }
                }
                throw new SessionError('Your session ended. Sign in again before reviewing this upgrade.')
            }
            if (response.status === 404) throw new Error('This server predates remote upgrade checks. Download the standalone checker and run it on the server before updating.')
            throw new Error(object(data) && typeof data.message === 'string' ? data.message
                : `The server could not verify the request (HTTP ${response.status}). Use the standalone checker; do not install blindly.`)
        }
        return data
    } finally { clearTimeout(timer) }
}

async function recheck() {
    const target = selection.value
    if (!target || busy.value || phase.value !== 'review') return
    busy.value = true
    report.value = null
    error.value = ''
    acknowledgeWarnings.value = false
    try {
        if (!isUpgradePackageVersion(target.targetVersion)) {
            throw new Error('The server did not provide a valid package build. Find the exact package version before running the standalone checker.')
        }
        const data = await request(target, '/api/admin/broadcaster-upgrade-readiness', { targetVersion: target.targetVersion })
        if (!isUpgradeReport(data, target.targetVersion)) throw new Error('The server did not return a valid readiness report. Run the standalone checker before updating.')
        report.value = data
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : 'Upgrade readiness could not be established. Run the standalone checker.'
        window.appLog?.warn('upgrade-readiness.failed', { message: error.value })
    } finally { busy.value = false }
}

async function openUpgradeReview(target: Selection) {
    if (busy.value) return
    selection.value = { ...target }
    phase.value = 'review'
    notice.value = ''
    visible.value = true
    await recheck()
}

const canInstall = computed(() => phase.value === 'review' && !busy.value
    && report.value?.ready === true && acknowledgeWarnings.value)

async function install() {
    const target = selection.value
    if (!target || !canInstall.value) return
    busy.value = true
    error.value = ''
    try {
        const data = await request(target, '/api/admin/broadcaster-update-install', {
            targetVersion: target.targetVersion, acknowledgeWarnings: true,
        })
        if (!object(data) || data.accepted !== true || data.targetVersion !== target.targetVersion) {
            throw new Error('The server did not confirm that this exact update was scheduled.')
        }
        phase.value = 'scheduled'
        notice.value = 'The update is scheduled, not yet complete. The server will restart; your saved connection has been kept. Check the installed version after it returns.'
    } catch (cause) {
        phase.value = 'unknown'
        report.value = null
        error.value = `${cause instanceof Error ? cause.message : 'The install request failed.'}${cause instanceof SessionError ? '' : ' Your connection has been kept.'} Scheduling was not confirmed; check the installed version and server package logs before retrying.`
        window.appLog?.warn('upgrade-install.unconfirmed', { message: error.value })
    } finally { busy.value = false }
}

async function checkInstalledVersion() {
    const target = selection.value
    if (!target || busy.value) return
    busy.value = true
    try {
        const data = await request(target, '/api/admin/broadcaster-update-check')
        if (!object(data) || typeof data.installedVersion !== 'string') {
            throw new Error('The server did not report its installed package version. Check package logs from the server console.')
        }
        if (data.installedVersion === target.targetVersion) {
            phase.value = 'complete'
            error.value = ''
            notice.value = `The server reports installed package ${data.installedVersion}. Verify existing shares, staff sign-in and network access before removing your backup.`
        } else {
            notice.value = `The server still reports ${data.installedVersion}; the requested update is not verified as complete. Wait if a transaction is running. Otherwise inspect journalctl -u houston-broadcaster-update and the package-manager logs before trying again.`
        }
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : 'The installed version could not be verified.'
    } finally { busy.value = false }
}

function downloadFile(source: string, name: string, type: string) {
    const url = URL.createObjectURL(new Blob([source], { type }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = name
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const downloadChecker = () => downloadFile(checkerSource, 'upgrade-readiness.py', 'text/x-python;charset=utf-8')
const downloadGuide = () => downloadFile(preparationGuide, 'server-upgrade-readiness.md', 'text/markdown;charset=utf-8')

export function useUpgradeReadiness() {
    return { visible, busy, selection, report, error, notice, phase, acknowledgeWarnings, canInstall,
        clientVersion: CLIENT_VERSION, openUpgradeReview, recheck, install, checkInstalledVersion, downloadChecker, downloadGuide }
}

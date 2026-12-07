import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUpgradeReadiness, isUpgradeReport } from './useUpgradeReadiness'

vi.mock('../compat', () => ({ CLIENT_VERSION: '1.0.14', clientVersionHeaders: () => ({ 'X-45Flow-Client-Version': '1.0.14' }) }))
const auth = vi.hoisted(() => ({ handleUnauthorized: vi.fn(), connections: [] }))
vi.mock('./useApi', () => ({ handleUnauthorized: auth.handleUnauthorized }))
vi.mock('./useConnections', () => ({ useConnections: () => ({ connections: auth.connections }) }))
const target = { apiBase: 'https://storage.example.test', token: 'test-token', serverName: 'Storage', targetVersion: '2.6.1-2bookworm' }
const report = (ready = true) => ({
    schemaVersion: 1, policyVersion: '2.6.1', targetVersion: target.targetVersion, ready,
    checkedAt: new Date().toISOString(), installMode: 'upgrade',
    checks: [{ code: 'storage', status: ready ? 'warning' : 'blocked', title: 'Storage', message: 'Check media', remedy: 'Verify existing shares' }],
})
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
let fetchMock
beforeEach(() => {
    auth.connections.length = 0
    auth.handleUnauthorized.mockReset()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('per-server upgrade review', () => {
    it('never enables installation for old servers, denied/unavailable requests, or malformed reports', async () => {
        const state = useUpgradeReadiness()
        for (const result of [response({}, 404), response({}, 403), response({}, 503), response({ ready: true }),
            response({ ...report(false), ready: true }), response(report(false))]) {
            fetchMock.mockResolvedValueOnce(result)
            await state.openUpgradeReview(target)
            state.acknowledgeWarnings.value = true
            expect(state.canInstall.value).toBe(false)
            await state.install()
        }
        expect(fetchMock.mock.calls.every(([url]) => url.endsWith('/broadcaster-upgrade-readiness'))).toBe(true)
        expect(state.selection.value.token).toBe('test-token')
    })

    it('requires explicit acknowledgment, resets it on recheck, and pins the exact server/target', async () => {
        const newerTarget = { ...target, targetVersion: '2.6.2-2bookworm' }
        fetchMock.mockResolvedValue(response({ ...report(), targetVersion: newerTarget.targetVersion }))
        const state = useUpgradeReadiness()
        await state.openUpgradeReview(newerTarget)
        expect(fetchMock).toHaveBeenCalledWith(`${newerTarget.apiBase}/api/admin/broadcaster-upgrade-readiness`,
            expect.objectContaining({ body: JSON.stringify({ targetVersion: newerTarget.targetVersion }) }))
        expect(state.canInstall.value).toBe(false)
        state.acknowledgeWarnings.value = true
        expect(state.canInstall.value).toBe(true)
        await state.recheck()
        expect(state.acknowledgeWarnings.value).toBe(false)
        state.acknowledgeWarnings.value = true
        fetchMock.mockResolvedValueOnce(response({ accepted: true, targetVersion: newerTarget.targetVersion }))
        await state.install()
        const [url, options] = fetchMock.mock.calls.at(-1)
        expect(url).toBe(`${newerTarget.apiBase}/api/admin/broadcaster-update-install`)
        expect(JSON.parse(options.body)).toEqual({ targetVersion: newerTarget.targetVersion, acknowledgeWarnings: true })
        expect(options.headers.Authorization).toBe('Bearer test-token')
        expect(options.headers['X-45Flow-Client-Version']).toBe('1.0.14')
        expect(state.phase.value).toBe('scheduled')
        expect(state.selection.value.token).toBe('test-token')
        expect(state.canInstall.value).toBe(false)
    })

    it('lets the server checker report an unsupported target without enabling installation', async () => {
        const olderTarget = { ...target, targetVersion: '2.6.0-9' }
        const blocked = {
            ...report(false), targetVersion: olderTarget.targetVersion, checks: [{
                code: 'target', status: 'blocked', title: 'Target version',
                message: 'This checker only certifies package builds of 45Flow 2.6.1 or later.',
                remedy: 'Pass the exact package version you are upgrading to.',
            }],
        }
        fetchMock.mockResolvedValueOnce(response(blocked))
        const state = useUpgradeReadiness()
        await state.openUpgradeReview(olderTarget)
        expect(state.report.value).toEqual(blocked)
        state.acknowledgeWarnings.value = true
        await state.install()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('keeps the session and prevents blind retries when acceptance is rejected or lost', async () => {
        const state = useUpgradeReadiness()
        for (const failure of [response({ message: 'Fix storage first' }, 409), response({ accepted: false }),
            new Error('network dropped')]) {
            fetchMock.mockResolvedValueOnce(response(report()))
            await state.openUpgradeReview(target)
            state.acknowledgeWarnings.value = true
            if (failure instanceof Error) fetchMock.mockRejectedValueOnce(failure)
            else fetchMock.mockResolvedValueOnce(failure)
            await state.install()
            expect(state.phase.value).toBe('unknown')
            expect(state.selection.value.token).toBe('test-token')
            expect(state.error.value).toContain('Your connection has been kept')
            const calls = fetchMock.mock.calls.length
            await state.install()
            expect(fetchMock).toHaveBeenCalledTimes(calls)
        }
    })

    it('only declares completion for the exact installed package, not merely a responding server', async () => {
        const state = useUpgradeReadiness()
        fetchMock.mockResolvedValueOnce(response(report()))
        await state.openUpgradeReview(target)
        fetchMock.mockResolvedValueOnce(response({ installedVersion: '2.5.5-1bookworm' }))
        await state.checkInstalledVersion()
        expect(state.phase.value).not.toBe('complete')
        fetchMock.mockResolvedValueOnce(response({ installedVersion: target.targetVersion }))
        await state.checkInstalledVersion()
        expect(state.phase.value).toBe('complete')
    })

    it('does not silently certify a report for another target or future checker policy', () => {
        expect(isUpgradeReport(report(), '2.6.1-3bookworm')).toBe(false)
        expect(isUpgradeReport({ ...report(), policyVersion: '2.7.0' }, target.targetVersion)).toBe(false)
    })

    it('uses shared session recovery for 401 without resubmitting a mutation', async () => {
        const state = useUpgradeReadiness()
        const connection = { connectionId: 'selected-server', baseUrl: target.apiBase, token: target.token }
        auth.connections.push(connection)
        auth.handleUnauthorized.mockImplementationOnce(async () => { connection.token = 'renewed'; return 'reauthenticated' })
        fetchMock.mockResolvedValueOnce(response({}, 401))
        await state.openUpgradeReview(target)
        expect(auth.handleUnauthorized).toHaveBeenCalledWith('selected-server', 'test-token', { loginBaseUrl: target.apiBase })
        expect(state.report.value).toBeNull()
        expect(state.error.value).toContain('session was renewed')
        fetchMock.mockResolvedValueOnce(response(report()))
        await state.recheck()
        expect(fetchMock.mock.calls.at(-1)[1].headers.Authorization).toBe('Bearer renewed')
    })
})

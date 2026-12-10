import { describe, expect, it, vi } from 'vitest'
import { checkServerCompat, compareVersions, evaluateCompat, signInFailureMessage } from './compat'

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

describe('version handshake', () => {
    it('compares release versions and ignores package revisions', () => {
        expect(compareVersions('2.10.0', '2.9.9')).toBe(1)
        expect(compareVersions('v3.0.0-2', '3.0.0')).toBe(0)
        expect(compareVersions('2.6.0', '3.0.0')).toBe(-1)
        expect(compareVersions('unknown', '3.0.0')).toBeNull()
    })

    it('accepts any server when no minimum is set', () => {
        expect(evaluateCompat(null, { clientVersion: '1.0.12', minServerVersion: null })).toEqual({ ok: true })
    })

    it('keeps legacy servers accessible with the shipped client policy', async () => {
        expect(await checkServerCompat(async () => json(404, {}))).toEqual({ ok: true })
        expect(await checkServerCompat(async () => json(200, { version: '2.5.6' }))).toEqual({ ok: true })
        expect(await checkServerCompat(async () => json(200, { version: '2.6.2', minClientVersion: '999.0.0' }),
            { clientVersion: '1.0.14' }))
            .toMatchObject({ ok: false, reason: 'client_update_required' })
    })

    it('blocks a server older than the minimum, or one that predates the handshake', () => {
        const options = { clientVersion: '1.0.12', minServerVersion: '3.0.0' }
        expect(evaluateCompat({ version: '2.6.0' }, options)).toMatchObject({ ok: false, reason: 'server_update_required' })
        expect(evaluateCompat({ version: '2.6.0' }, options).message).toContain('runs 2.6.0')
        expect(evaluateCompat(null, options)).toMatchObject({ ok: false, reason: 'server_update_required' })
        expect(evaluateCompat({ version: '3.0.1' }, options)).toEqual({ ok: true })
    })

    it('asks for an app update when the server needs a newer client', () => {
        const server = { version: '3.0.0', minClientVersion: '1.1.0' }
        expect(evaluateCompat(server, { clientVersion: '1.0.12', minServerVersion: null }))
            .toMatchObject({ ok: false, reason: 'client_update_required' })
        expect(evaluateCompat(server, { clientVersion: '1.1.0', minServerVersion: null })).toEqual({ ok: true })
    })

    describe('checkServerCompat', () => {
        const noMinimum = { clientVersion: '1.0.13', minServerVersion: null }
        const minimum = { clientVersion: '1.0.13', minServerVersion: '3.0.0' }
        const offline = () => vi.fn().mockRejectedValue(new Error('offline'))
        const answer = (status, body) => vi.fn().mockResolvedValue(json(status, body))
        const notJson = (status) => vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => { throw new SyntaxError('<html>') } })

        it('does not block sign-in on a failed check when no minimum is set', async () => {
            expect(await checkServerCompat(offline(), noMinimum)).toEqual({ ok: true })
            expect(await checkServerCompat(answer(403, {}), noMinimum)).toEqual({ ok: true })
            expect(await checkServerCompat(answer(502, null), noMinimum)).toEqual({ ok: true })
            expect(await checkServerCompat(answer(404, null), noMinimum)).toEqual({ ok: true })
        })

        it('treats a server without the handshake as older than the minimum', async () => {
            for (const fetchPath of [answer(404, null), notJson(404), answer(401, { error: 'Unauthorized' }), notJson(200), answer(200, { ok: true })]) {
                expect(await checkServerCompat(fetchPath, minimum)).toMatchObject({ ok: false, reason: 'server_update_required' })
            }
        })

        it('blocks sign-in when a minimum is set and the version cannot be confirmed', async () => {
            expect(await checkServerCompat(offline(), minimum)).toMatchObject({ ok: false, reason: 'server_version_unknown' })
            expect(await checkServerCompat(notJson(502), minimum)).toMatchObject({ ok: false, reason: 'server_version_unknown' })
            const denied = await checkServerCompat(answer(403, { code: 'admin_network_denied', error: 'Access denied from this network' }), minimum)
            expect(denied).toMatchObject({ ok: false, reason: 'server_version_unknown' })
            expect(denied.message).toContain('Access denied from this network')
        })

        it('accepts a server that reports a new enough version', async () => {
            const fetchPath = answer(200, { version: '3.0.0', minClientVersion: null })
            expect(await checkServerCompat(fetchPath, minimum)).toEqual({ ok: true })
            expect(fetchPath).toHaveBeenCalledWith('/api/compat')
            expect(await checkServerCompat(answer(200, { version: '2.6.0' }), minimum)).toMatchObject({ ok: false, reason: 'server_update_required' })
        })
    })
})

describe('sign-in failure text', () => {
    it("shows the server's message for staff access and client update refusals", () => {
        expect(signInFailureMessage(403, { error: 'staff_access_required', message: 'Ask an administrator.' })).toBe('Ask an administrator.')
        expect(signInFailureMessage(426, { error: 'client_update_required', message: 'Update 45Flow.' })).toBe('Update 45Flow.')
    })

    it('explains the passwordless root account on a bare invalid-credentials answer', () => {
        expect(signInFailureMessage(401, { error: 'Invalid credentials' }, 'root')).toMatch(/root usually has no password/)
        expect(signInFailureMessage(401, { error: 'Invalid credentials' }, 'alice')).toMatch(/sudo passwd/)
    })
})

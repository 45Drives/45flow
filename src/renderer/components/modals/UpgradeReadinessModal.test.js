import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import UpgradeReadinessModal from './UpgradeReadinessModal.vue'
import { useUpgradeReadiness } from '../../composables/useUpgradeReadiness'

vi.mock('../../compat', () => ({ CLIENT_VERSION: '1.0.14', clientVersionHeaders: () => ({ 'X-45Flow-Client-Version': '1.0.14' }) }))
vi.mock('../../composables/useApi', () => ({ handleUnauthorized: vi.fn() }))
vi.mock('../../composables/useConnections', () => ({ useConnections: () => ({ connections: [] }) }))
let app, host
afterEach(() => {
    app?.unmount()
    host?.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
})

describe('upgrade readiness dialog', () => {
    it('uses a themed acknowledgement checkbox that gates installation', async () => {
        const targetVersion = '2.6.1-2.el9'
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({
            schemaVersion: 1, policyVersion: '2.6.1', targetVersion, installMode: 'upgrade',
            checkedAt: new Date().toISOString(), ready: true, checks: [{
                code: 'media_backup', status: 'warning', title: 'Verify media backups',
                message: 'Media files are not backed up automatically.', remedy: 'Check backups before installing.',
            }],
        }) })))
        const state = useUpgradeReadiness()
        await state.openUpgradeReview({ apiBase: 'https://storage.example.test', token: 'test', serverName: 'Storage', targetVersion })
        host = document.createElement('div')
        document.body.appendChild(host)
        app = createApp(UpgradeReadinessModal)
        app.mount(host)
        await nextTick()
        const checkbox = document.body.querySelector('input[type="checkbox"]')
        const install = [...document.body.querySelectorAll('button')].find(button => button.textContent.includes('Back up and install'))
        expect(checkbox.classList.contains('input-checkbox')).toBe(true)
        expect(checkbox.checked).toBe(false)
        expect(install.disabled).toBe(true)
        checkbox.click()
        await nextTick()
        expect(state.acknowledgeWarnings.value).toBe(true)
        expect(install.disabled).toBe(false)
        state.busy.value = true
        await nextTick()
        expect(checkbox.disabled).toBe(true)
        expect(install.disabled).toBe(true)
        state.busy.value = false
    })

    it('shows actionable blockers and the offline checker without enabling install', async () => {
        const targetVersion = '2.6.2-2.el9'
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({
            schemaVersion: 1, policyVersion: '2.6.1', targetVersion, installMode: 'upgrade',
            checkedAt: new Date().toISOString(), ready: false, checks: [{
                code: 'staff', status: 'blocked', title: 'Administrator sign-in',
                message: 'This account would be locked out.', remedy: 'Enroll the approved account in the staff group.',
            }],
        }) })))
        const state = useUpgradeReadiness()
        await state.openUpgradeReview({ apiBase: 'https://storage.example.test', token: 'test', serverName: 'Storage', targetVersion })
        host = document.createElement('div')
        document.body.appendChild(host)
        app = createApp(UpgradeReadinessModal)
        app.mount(host)
        await nextTick()
        expect(document.body.textContent).toContain('This account would be locked out.')
        expect(document.body.textContent).toContain('Enroll the approved account')
        expect(document.body.textContent).toContain('Download standalone checker')
        expect(document.body.querySelector('pre')?.textContent).toBe(
            `sudo python3 ./upgrade-readiness.py --target-version ${targetVersion} --user YOUR_45FLOW_LOGIN --client-address YOUR_COMPUTER_IP --client-version 1.0.14`,
        )
        expect([...document.body.querySelectorAll('button')].find(button => button.textContent.includes('Back up and install')).disabled).toBe(true)
        expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true')
    })

    it('uses a placeholder rather than an invalid or guessed package in the manual command', async () => {
        const fetch = vi.fn()
        vi.stubGlobal('fetch', fetch)
        await useUpgradeReadiness().openUpgradeReview({
            apiBase: 'https://storage.example.test', token: 'test', serverName: 'Storage', targetVersion: '2.6.2-2 el9',
        })
        host = document.createElement('div')
        document.body.appendChild(host)
        app = createApp(UpgradeReadinessModal)
        app.mount(host)
        await nextTick()
        expect(document.body.querySelector('pre')?.textContent).toContain('--target-version TARGET_VERSION ')
        expect(fetch).not.toHaveBeenCalled()
    })

    it('renders affected paths, copyable commands, and collapses advisory warnings while blocked', async () => {
        const targetVersion = '2.6.1-2.el9'
        const writeText = vi.fn(async () => {})
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({
            schemaVersion: 1, policyVersion: '2.6.1', targetVersion, installMode: 'upgrade',
            checkedAt: new Date().toISOString(), ready: false, checks: [
                {
                    code: 'storage', status: 'blocked', title: 'Storage and existing projects',
                    message: '2 existing project(s) are outside your configured storage folder (/mnt/tank/45flow).',
                    remedy: 'Update your storage folder in Settings or move/remove old projects.',
                    details: ['/mnt/other/project-a', '/mnt/other/project-b'],
                    command: 'sudo sqlite3 /var/lib/sqlite/45drives/studioShare.db "SELECT root_dir FROM projects;"',
                },
                {
                    code: 'media_backup', status: 'warning', title: 'Verify media backups',
                    message: 'Media files are not backed up automatically.',
                    remedy: 'Check backups before installing.',
                },
            ],
        }) })))
        const state = useUpgradeReadiness()
        await state.openUpgradeReview({ apiBase: 'https://storage.example.test', token: 'test', serverName: 'Storage', targetVersion })
        host = document.createElement('div')
        document.body.appendChild(host)
        app = createApp(UpgradeReadinessModal)
        app.mount(host)
        await nextTick()
        expect(document.body.textContent).toContain('Fix 1 item before updating')
        expect(document.body.textContent).toContain('/mnt/other/project-a')
        expect(document.body.textContent).toContain('SELECT root_dir FROM projects')
        expect(document.body.textContent).toContain('Reminders before you update (1)')
        const copyCmdBtn = [...document.body.querySelectorAll('button')].find(b => b.textContent.trim() === 'Copy command')
        expect(copyCmdBtn).toBeTruthy()
        copyCmdBtn.click()
        await nextTick()
        expect(writeText).toHaveBeenCalledWith('sudo sqlite3 /var/lib/sqlite/45drives/studioShare.db "SELECT root_dir FROM projects;"')
        const copySummaryBtn = [...document.body.querySelectorAll('button')].find(b => b.textContent.trim() === 'Copy summary for IT')
        expect(copySummaryBtn).toBeTruthy()
        copySummaryBtn.click()
        await nextTick()
        expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('/mnt/other/project-a'))
    })
})

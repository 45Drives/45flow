import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import UpdatesSettingsPanel from './UpdatesSettingsPanel.vue'
import UpdateBanner from './UpdateBanner.vue'
import FlowModal from '../ui/FlowModal.vue'
import { useClientUpdates } from '../composables/useClientUpdates'

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), review: vi.fn(), connections: [], eligible: null }))
vi.mock('../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch }) }))
vi.mock('../composables/useConnections', () => ({ useConnections: () => ({ connections: mocks.connections }) }))
vi.mock('../composables/useLicenseStatus', () => ({ useLicenseStatus: () => ({ isUpdateEligible: mocks.eligible }) }))
vi.mock('../composables/useUpgradeReadiness', () => ({
  useUpgradeReadiness: () => ({ openUpgradeReview: mocks.review, busy: ref(false) }),
}))

let app, host
const flush = async () => { for (let i = 0; i < 12; i++) await nextTick() }
const button = text => [...document.querySelectorAll('button')].find(item => item.textContent.trim() === text)
async function mount(desktop = false, inSettings = false) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h('div', [
    ...(desktop ? [h(UpdateBanner)] : []),
    inSettings ? h(FlowModal, { modelValue: true, title: 'Settings' }, {
      default: () => h(UpdatesSettingsPanel, { connectionId: 'one' }),
    }) : h(UpdatesSettingsPanel, { connectionId: 'one' }),
  ]) })
  app.mount(host)
  await flush()
}
beforeEach(() => {
  mocks.eligible = ref(true)
  mocks.connections = [{ connectionId: 'one', baseUrl: 'https://server.example', token: `h.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.s`, serverName: 'Lab server' }]
  mocks.apiFetch.mockReset()
  mocks.review.mockReset()
  window.electron = { isWeb: true }
  const client = useClientUpdates()
  client.state.value = 'idle'
  client.busy.value = false
  client.enabled.value = false
  client.dismissed.value = false
  client.detailsMode.value = false
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  vi.useRealTimers()
})

describe('manual update checks', () => {
  it('checks the server without installing, then reviews the exact offered upgrade with the current token', async () => {
    mocks.apiFetch.mockResolvedValue({ updateAvailable: true, installedVersion: '2.6.0-3', candidateVersion: '2.6.1-2' })
    await mount()
    button('Check for server updates').click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/broadcaster-update-check', expect.objectContaining({ retry: 0 }))
    expect(host.textContent).toContain('2.6.0-3 → 2.6.1-2')
    expect(mocks.review).not.toHaveBeenCalled()
    mocks.connections[0].token = 'refreshed-session'
    button('Review server upgrade').click()
    await flush()
    expect(mocks.review).toHaveBeenCalledWith({
      apiBase: 'https://server.example', token: 'refreshed-session', serverName: 'Lab server', targetVersion: '2.6.1-2',
    })
    expect(host.textContent).toContain('Update the server, then reload this page')
  })

  it.each([
    [{ updateAvailable: false, checkDisabled: true }, 'Server update checks are off.'],
    [{ updateAvailable: false, entitlementExpired: true }, "update entitlement has expired"],
    [{ updateAvailable: false, installedVersion: '2.6.1-2' }, 'No newer server package is available.'],
    [{ updateAvailable: false, error: 'Repository unavailable' }, 'Repository unavailable'],
    [{}, 'invalid update response'],
  ])('does not offer an upgrade when the server returns %j', async (response, message) => {
    mocks.apiFetch.mockResolvedValue(response)
    await mount()
    button('Check for server updates').click()
    await flush()
    expect(host.textContent).toContain(message)
    expect(button('Review server upgrade')).toBeUndefined()
    if (response.error || !('updateAvailable' in response)) {
      expect(host.textContent).not.toContain('No newer server package')
      expect(host.textContent).not.toContain('Last checked')
    }
  })

  it('restricts server checks to admin sessions', async () => {
    mocks.eligible.value = false
    mocks.connections[0].token = `h.${btoa(JSON.stringify({ amr: ['open'] }))}.s`
    await mount()
    const download = host.querySelector('a[href="https://github.com/45Drives/45flow/releases/latest"]')
    expect(download?.target).toBe('_blank')
    expect(host.textContent).toMatch(/Windows:.*\.exe.*macOS:.*\.dmg.*Linux:.*\.deb.*\.rpm.*\.AppImage/s)
    expect(button('Check for server updates')).toBeUndefined()
    expect(host.textContent).toContain('Sign in as a server administrator')
  })

  it('uses the desktop updater, retains dismissed download details, and never starts another check over a ready update', async () => {
    const listeners = new Map()
    const invoke = vi.fn(async channel => channel === 'is-dev' ? false : null)
    window.electron = { isWeb: false, ipcRenderer: {
      invoke, on: (channel, callback) => listeners.set(channel, callback), removeListener: vi.fn(),
    } }
    await mount(true)
    expect(host.querySelector('a[href$="/releases/latest"]')).toBeNull()
    button('Check for client updates').click()
    await flush()
    expect(invoke).toHaveBeenCalledWith('update:check')
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    listeners.get('update:downloaded')(null, { version: '1.2.3' })
    await flush()
    button('Dismiss').click()
    await flush()
    expect(button('Restart & Install')).toBeUndefined()
    expect(host.textContent).toContain('downloaded and ready to install')
    button('View client update').click()
    await flush()
    expect(button('Restart & Install')).toBeDefined()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    button('Check for client updates').click()
    await flush()
    expect(invoke.mock.calls.filter(([channel]) => channel === 'update:check')).toHaveLength(1)
  })

  it('keeps the result in Settings after the up-to-date toast auto-hides and respects license gating', async () => {
    vi.useFakeTimers()
    const listeners = new Map()
    window.electron = { isWeb: false, ipcRenderer: {
      invoke: vi.fn(async () => false), on: (channel, callback) => listeners.set(channel, callback), removeListener: vi.fn(),
    } }
    await mount(true)
    listeners.get('update:none')()
    await flush()
    await vi.advanceTimersByTimeAsync(5000)
    expect(host.textContent).toContain('No newer client release is available.')
    expect(document.body.textContent).not.toContain('Up To Date')
    mocks.eligible.value = false
    await flush()
    expect(button('Check for client updates').disabled).toBe(true)
  })

  it('opens manual client-update controls above Settings rather than behind its backdrop', async () => {
    const listeners = new Map()
    window.electron = { isWeb: false, ipcRenderer: {
      invoke: vi.fn(async () => false), on: (channel, callback) => listeners.set(channel, callback), removeListener: vi.fn(),
    } }
    await mount(true, true)
    button('Check for client updates').click()
    await flush()
    listeners.get('update:available')(null, { version: '1.2.3' })
    await flush()
    const settings = [...document.querySelectorAll('.flow-modal')].find(item => item.querySelector('h2')?.textContent === 'Settings')
    const update = button('Download Update').closest('.flow-modal')
    expect(update).not.toBe(settings)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => expect(update.isConnected).toBe(false))
    expect(settings.isConnected).toBe(true)
  })
})

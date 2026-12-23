import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { compileStyle, parse } from '@vue/compiler-sfc'
import SettingsModal from '../modals/SettingsModal.vue'
import { createDefaultTextLayer } from '../../types/watermark'
import settingsSource from '../modals/SettingsModal.vue?raw'
import { serverSetupKey, useSetupReplay } from '../../composables/useSetupStatus'

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), connection: null, tourSteps: null }))
vi.mock('../../composables/useContextTour', () => ({ useContextTour: (_id, _flag, _available, steps) => { mocks.tourSteps = steps } }))
vi.mock('../../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch, baseUrl: ref('https://server.example'), meta: ref({}) }) }))
vi.mock('../../composables/useConnections', () => ({ useConnections: () => ({ activeConnection: mocks.connection, connections: ref([]), updateConnection: vi.fn() }) }))
vi.mock('../../composables/useThemeFromAlias', () => ({ useThemeFromAlias: () => ({ setCustomThemeColors: vi.fn(), setCustomThemeEnabled: vi.fn() }) }))
vi.mock('@45drives/houston-common-ui', () => ({ pushNotification: vi.fn(), Notification: class {} }))
vi.mock('./SetupSettingsPanel.vue', () => ({ default: { props: ['section'], template: '<div :data-settings-panel="section">Shared setup controls</div>' } }))
vi.mock('../AdminStaffMfaPanel.vue', () => ({ default: { template: '<div data-settings-panel="staff-mfa">Staff sign-in policy</div>' } }))
vi.mock('../StaffMfaRecovery.vue', () => ({ default: { template: '<div data-settings-panel="recovery-codes">Your recovery codes</div>' } }))
vi.mock('../AdminLoginLockoutsPanel.vue', () => ({ default: { template: '<div>Login lockouts</div>' } }))
vi.mock('../../ui/FlowModal.vue', () => ({
  default: { setup(_, { slots }) { return () => h('div', [slots.default?.(), slots.footer?.()]) } },
}))
let app, host
let layoutStyles
afterEach(() => {
  app?.unmount()
  host?.remove()
  layoutStyles?.remove()
  useSetupReplay(() => serverSetupKey(mocks.connection.value)).finish()
  vi.useRealTimers()
})
describe('revisiting skipped setup from Settings', () => {
  it('validates bandwidth and saves only the two server limits', async () => {
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockResolvedValue({ uploadMbps: 20, downloadMbps: null })
    window.electron = { isWeb: true }
    host = document.createElement('div')
    app = createApp(SettingsModal, { initialSection: 'bandwidth' })
    app.mount(host)
    await vi.waitFor(() => expect(host.querySelectorAll('input[placeholder="Unlimited"]')).toHaveLength(2))
    const [up, down] = host.querySelectorAll('input[placeholder="Unlimited"]')
    const save = host.querySelector('footer button')
    expect(up.value).toBe('20')
    up.value = ''
    up.dispatchEvent(new Event('input'))
    down.value = '1.5'
    down.dispatchEvent(new Event('input'))
    await nextTick()
    expect(save.disabled).toBe(true)
    down.value = '12'
    down.dispatchEvent(new Event('input'))
    await nextTick()
    save.click()
    await vi.waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledWith('/api/settings', {
      method: 'POST', body: JSON.stringify({ uploadMbps: null, downloadMbps: 12 }),
    }))
  })

  it('preserves manually expanded and collapsed groups across navigation and search', async () => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockImplementation(async url => url === '/api/admin/mail/staff-alerts'
      ? { emails: [], max: 20 } : {})
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'staffMfa' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    const group = label => [...host.querySelectorAll('.settings-nav details')]
      .find(item => item.querySelector('summary').textContent === label)
    const toggle = async (label, open) => {
      group(label).open = open
      group(label).dispatchEvent(new Event('toggle'))
      await nextTick()
    }
    const navigate = async label => {
      [...host.querySelectorAll('.settings-nav-btn')].find(item => item.textContent.trim() === label).click()
      for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    }
    expect(host.querySelectorAll('.settings-nav details[open]')).toHaveLength(1)
    await toggle('Sharing', true)
    await toggle('Email & alerts', true)
    await navigate('Staff alerts')
    expect(group('People & access').open).toBe(true)
    expect(group('Sharing').open).toBe(true)
    expect(group('Email & alerts').open).toBe(true)
    await toggle('Sharing', false)
    await navigate('Preferences')
    expect(group('Sharing').open).toBe(false)
    expect(group('People & access').open).toBe(true)
    expect(group('Email & alerts').open).toBe(true)
    expect(group('This app').open).toBe(true)
    const search = host.querySelector('input[type="search"]')
    search.value = 'sharing'
    search.dispatchEvent(new Event('input'))
    await nextTick()
    expect(group('Sharing').open).toBe(true)
    group('Sharing').dispatchEvent(new Event('toggle'))
    search.value = ''
    search.dispatchEvent(new Event('input'))
    await nextTick()
    expect(group('Sharing').open).toBe(false)
    expect(group('People & access').open).toBe(true)
    expect(group('Email & alerts').open).toBe(true)
  })

  it('opens a collapsed sidebar group for the tour step that points inside it, then restores it', async () => {
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockResolvedValue({})
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'staffMfa' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    const server = () => [...host.querySelectorAll('.settings-nav details')]
      .find(item => item.querySelector('summary').textContent === 'Server')
    const step = mocks.tourSteps().find(item => item.target === '[data-tour="settings-file-browsing"]')
    expect(server().open).toBe(false)
    await step.beforeShow()
    expect(server().open).toBe(true)
    expect(server().contains(host.querySelector('[data-tour="settings-file-browsing"]'))).toBe(true)
    step.cleanup()
    await nextTick()
    expect(server().open).toBe(false)
  })

  it('consolidates legacy sharing entry points into one guided Settings page', async () => {
    mocks.connection = ref({ connectionId: 'server-one', token: '' })
    const { descriptor } = parse(settingsSource)
    const style = compileStyle({
      source: descriptor.styles[0].content,
      id: SettingsModal.__scopeId,
      scoped: true,
    })
    expect(style.errors).toEqual([])
    layoutStyles = document.createElement('style')
    layoutStyles.textContent = `${style.code}\n.flex-col { flex-direction: column; }`
    document.head.appendChild(layoutStyles)
    mocks.apiFetch.mockReset().mockResolvedValue({ showFlowFolderDefault: false })
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'fileBrowsing' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }

    const content = host.querySelector('.settings-content')
    expect(getComputedStyle(content.parentElement.parentElement).flexDirection).toBe('row')
    expect(content.querySelector('.settings-page-title').textContent).toBe('File browsing')
    const nav = host.querySelector('.settings-nav')
    const main = content.parentElement
    expect(main.parentElement).toBe(nav.parentElement)
    expect(main.querySelector('footer button').textContent.trim()).toBe('Save changes')
    expect(nav.contains(main.querySelector('footer'))).toBe(false)

    const sharing = [...nav.querySelectorAll('button')].find(item => item.textContent.trim() === 'Internet sharing')
    sharing.click()
    await nextTick()
    const sharingLabels = [...nav.querySelectorAll('.settings-nav-btn')]
      .map(item => item.textContent.trim()).filter(label => ['Internet sharing', 'Share addresses', 'HTTPS certificate'].includes(label))
    expect(sharingLabels).toEqual(['Internet sharing'])
    expect(main.textContent).toContain('Choose your address')
    main.querySelector('[data-testid="share-option-domain"] input').click()
    await nextTick()
    expect(main.textContent).toContain('Check the connection')
    expect(main.textContent).toContain('Secure and enable sharing')
    expect(main.querySelector('footer button.btn-success').disabled).toBe(true)
    expect(host.querySelector('.settings-nav')).toBe(nav)
  })

  it.each([
    ['token cleared', connection => { connection.token = '' }],
    ['connection disconnected', connection => { connection.status = 'disconnected' }],
  ])('closes Settings on sign-out (%s) and keeps it closed after signing in', async (_label, signOut) => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', status: 'connected', token })
    mocks.apiFetch.mockReset().mockResolvedValue({ showFlowFolderDefault: false })
    window.electron = { isWeb: true }
    const confirm = vi.spyOn(window, 'confirm')
    const open = ref(true)
    const closed = vi.fn(() => { open.value = false })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ setup: () => () => open.value ? h(SettingsModal, { initialSection: 'fileBrowsing', onClose: closed }) : null })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }

    const toggle = [...host.querySelectorAll('[role="switch"]')].find(item => item.textContent.trim() === 'Show .45flow by default')
    toggle.click()
    await nextTick()
    expect([...host.querySelectorAll('button')].find(item => item.textContent.trim() === 'Save changes').disabled).toBe(false)

    mocks.connection.value.token = `${token}-refreshed`
    await nextTick()
    expect(closed).not.toHaveBeenCalled()
    signOut(mocks.connection.value)
    await nextTick()
    expect(closed).toHaveBeenCalledOnce()
    expect(confirm).not.toHaveBeenCalled()
    expect(host.querySelector('.settings-nav')).toBeNull()
    mocks.connection.value = { connectionId: 'server-one', status: 'connected', token }
    await nextTick()
    expect(host.querySelector('.settings-nav')).toBeNull()
    confirm.mockRestore()
  })

  it.each([true, false])('keeps two-step sign-in and recovery in a dedicated Settings section (admin=%s)', async admin => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: [admin ? 'pam' : 'open'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockResolvedValue({})
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'app' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    expect(host.querySelector('[data-settings-panel="recovery-codes"]')).toBeNull()
    const nav = [...host.querySelectorAll('.settings-nav-btn')].find(item => item.textContent.trim() === 'Two-step sign-in')
    expect(nav).toBeDefined()
    nav.click()
    await nextTick()
    expect(host.querySelector('[data-settings-panel="recovery-codes"]')).not.toBeNull()
    expect(!!host.querySelector('[data-settings-panel="staff-mfa"]')).toBe(admin)
    expect(host.querySelector('.settings-page-title').textContent).toBe('Two-step sign-in')
    if (admin) {
      const scanning = [...host.querySelectorAll('.settings-nav-btn')].find(item => item.textContent.trim() === 'Scanner status')
      scanning.click()
      await nextTick()
      expect(host.querySelector('[data-settings-panel="staff-mfa"]')).toBeNull()
      expect(host.querySelector('[data-settings-panel="recovery-codes"]')).toBeNull()
    }
  })

  it.each([true, false])('offers a non-destructive wizard replay only to admins (admin=%s)', async admin => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: [admin ? 'pam' : 'open'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockResolvedValue({})
    window.electron = { isWeb: true }
    const closed = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'maintenance', onClose: closed })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    const button = [...host.querySelectorAll('button')].find(item => item.textContent.trim() === 'Run setup again')
    expect(!!button).toBe(admin)
    if (!admin) return
    expect(host.textContent).toContain('Nothing is reset or deleted')
    const callsBefore = mocks.apiFetch.mock.calls.length
    button.click()
    await nextTick()
    expect(closed).toHaveBeenCalledOnce()
    expect(useSetupReplay(() => serverSetupKey(mocks.connection.value)).requested.value).toBe(true)
    expect(mocks.apiFetch).toHaveBeenCalledTimes(callsBefore)
  })

  it('loads a text-only Pro default in Link Options and saves an exclusive image replacement', async () => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', licensed: true, token })
    const fields = { defaultWatermarkId: null, defaultWatermarkSettings: null, defaultWatermarkText: createDefaultTextLayer() }
    mocks.apiFetch.mockReset().mockImplementation(async (url, opts) => {
      if (url === '/api/settings') {
        if (opts?.method === 'POST') Object.assign(fields, JSON.parse(opts.body))
        return { ...fields }
      }
      if (url === '/api/watermarks') return { items: [{ source: 'global', name: 'logo.png', path: '/tank/global/logo.png' }] }
      return { ok: true, presets: [] }
    })
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'linkOptions' })
    app.mount(host)
    const settle = async () => { for (let i = 0; i < 16; i++) { await Promise.resolve(); await nextTick() } }
    await settle()
    const save = () => host.querySelector('.settings-footer .btn-success')
    expect(save().disabled).toBe(true)
    expect(host.querySelector('[data-testid="wm-text-template"]').value).toBe(fields.defaultWatermarkText.template)
    host.querySelector('[data-testid="wm-image-toggle"]').click()
    await settle()
    expect(save().disabled).toBe(true)
    const select = host.querySelector('[aria-label="Select existing watermark"]')
    select.value = '/tank/global/logo.png'
    select.dispatchEvent(new Event('change'))
    await settle()
    expect(save().disabled).toBe(false)
    save().click()
    await settle()
    expect(fields).toMatchObject({ defaultWatermarkId: '/tank/global/logo.png', defaultWatermarkText: null,
      defaultWatermarkSettings: { position: { anchor: 'bottom-right' } } })
    expect(save().disabled).toBe(true)
  })

  it('routes legacy HTTPS certificate links to the HTTPS step in Internet sharing', async () => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockImplementation(async url => {
      if (url === '/api/settings') return { externalMode: 'custom', externalBaseCustom: 'https://share.example.com' }
      if (url === '/api/links/external-address-readiness') return { ready: false, reason: 'missing_hostname' }
      if (url === '/api/settings/letsencrypt/status') return { certMode: 'self-signed' }
      if (url === '/api/admin/noip') return { entitled: true, enabled: false, hostname: null, hasCredentials: false }
      if (url === '/api/settings/public-sharing/status') return {}
      return {}
    })
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'certificate' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    expect(host.querySelector('.settings-page-title').textContent).toBe('Internet sharing')
    expect(host.querySelector('[data-step="https"]').open).toBe(true)
    expect(host.querySelector('input[data-testid="email-input"]')).not.toBeNull()
    expect([...host.querySelectorAll('.settings-nav-btn')].filter(item => item.textContent.trim() === 'HTTPS certificate')).toHaveLength(0)
    // Advanced settings on this page save with the footer, so it must always be visible here.
    expect(host.querySelector('.settings-footer .btn-success')?.disabled).toBe(true)
  })

  it('saves the server-wide .45flow default without a Pro license', async () => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockReset().mockResolvedValue({ showFlowFolderDefault: false })
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'fileBrowsing' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    const toggle = [...host.querySelectorAll('[role="switch"]')].find(item => item.textContent.trim() === 'Show .45flow by default')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    toggle.click()
    await nextTick()
    const save = [...host.querySelectorAll('button')].find(item => item.textContent.trim() === 'Save changes')
    expect(save.disabled).toBe(false)
    save.click()
    await nextTick()
    const [, init] = mocks.apiFetch.mock.calls.find(([url, opts]) => url === '/api/settings' && opts?.method === 'POST')
    expect(JSON.parse(init.body).showFlowFolderDefault).toBe(true)
    expect(JSON.parse(init.body)).not.toHaveProperty('defaultWatermarkId')
  })
  it('opens every shared panel from the existing Settings section rail and removes old folder editing', async () => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockResolvedValue({})
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'storage' })
    app.mount(host)
    for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() }
    for (const [label, section] of [['Storage', 'storage'], ['Staff users', 'staff'], ['Upload security', 'uploads'], ['Watermarks', 'watermarks']]) {
      const nav = [...host.querySelectorAll('.settings-nav-btn')].find(item => item.textContent.trim() === label)
      expect(nav, label).toBeDefined()
      nav.click()
      await nextTick()
      expect(host.querySelector(`[data-settings-panel="${section}"]`)).not.toBeNull()
    }
    const preferences = [...host.querySelectorAll('.settings-nav-btn')].find(item => item.textContent.trim() === 'Preferences')
    preferences.click()
    await nextTick()
    expect(host.textContent).not.toContain('Default server folder')
    expect(host.querySelector('footer')).toBeNull()
    expect(host.textContent).toContain('No Save button is needed')
  })

  it('pins a nested form save bar and protects its draft when changing pages', async () => {
    vi.useFakeTimers()
    const token = `header.${btoa(JSON.stringify({ amr: ['pam'], exp: Date.now() / 1000 + 600 }))}.signature`
    mocks.connection = ref({ connectionId: 'server-one', token })
    mocks.apiFetch.mockImplementation(async url => url === '/api/admin/mail/staff-alerts'
      ? { emails: ['staff@example.test'], max: 20 } : { showFlowFolderDefault: false })
    window.electron = { isWeb: true }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsModal, { initialSection: 'staffAlerts' })
    app.mount(host)
    for (let i = 0; i < 15; i++) { await Promise.resolve(); await nextTick() }
    const content = host.querySelector('.settings-content')
    const save = [...host.querySelectorAll('footer button')].find(item => item.textContent.trim() === 'Save staff alerts')
    expect(save).toBeDefined()
    expect(content.contains(save)).toBe(false)
    expect(host.querySelectorAll('.settings-nav details[open]')).toHaveLength(1)
    expect(content.querySelector('input[type="password"]')).toBeNull()
    const draft = content.querySelector('textarea')
    draft.value = 'changed@example.test'
    draft.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(save.disabled).toBe(false)
    const confirm = vi.spyOn(window, 'confirm')
    const dialogButton = label => [...document.querySelectorAll('button')].find(item => item.textContent.trim() === label)
    const preferences = [...host.querySelectorAll('.settings-nav-btn')].find(item => item.textContent.trim() === 'Preferences')
    preferences.click()
    await nextTick()
    const changes = document.querySelector('[data-testid="unsaved-changes"]')
    expect(changes.textContent).toContain('Recipients addedchanged@example.test')
    expect(changes.textContent).toContain('Recipients removedstaff@example.test')
    dialogButton('Keep editing').click()
    for (let i = 0; i < 3; i++) { await Promise.resolve(); await nextTick() }
    expect(document.querySelector('[data-testid="unsaved-changes"]')).toBeNull()
    expect(host.querySelector('.settings-page-title').textContent).toBe('Staff alerts')
    expect(draft.value).toBe('changed@example.test')
    preferences.click()
    await nextTick()
    dialogButton('Discard and leave').click()
    for (let i = 0; i < 3; i++) { await Promise.resolve(); await nextTick() }
    expect(host.querySelector('.settings-page-title').textContent).toBe('Preferences')
    expect(host.querySelector('footer')).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })
})

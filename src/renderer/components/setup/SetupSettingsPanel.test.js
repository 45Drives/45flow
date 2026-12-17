import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SetupSettingsPanel from './SetupSettingsPanel.vue'

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), connection: null }))
vi.mock('@45drives/houston-common-ui', () => ({ Notification: vi.fn(), pushNotification: vi.fn() }))
vi.mock('../../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch }) }))
vi.mock('../../composables/useConnections', () => ({ useConnections: () => ({ activeConnection: mocks.connection }) }))
vi.mock('../FolderPicker.vue', () => ({
  default: { props: ['modelValue', 'base', 'startDir'], emits: ['update:modelValue'], template: '<div :data-picker-base="base"><button @click="$emit(\'update:modelValue\', \'tank/shared\')">Choose global folder</button><button @click="$emit(\'update:modelValue\', \'other/shared\')">Choose outside folder</button></div>' },
}))
vi.mock('../../ui/FlowSwitch.vue', () => ({
  default: { props: ['modelValue', 'disabled', 'label'], emits: ['update:modelValue'], template: '<button role="switch" :aria-label="label" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)">{{ modelValue ? \'On\' : \'Off\' }}</button>' },
}))
let app, host
const flush = async () => { for (let i = 0; i < 10; i++) { await Promise.resolve(); await nextTick() } }
const button = text => [...host.querySelectorAll('button')].find(item => item.textContent.includes(text))
const staffButton = username => [...host.querySelectorAll('li')].find(item => item.firstElementChild.textContent === username)?.querySelector('button')
const status = extra => ({
  ready: true, storageRoot: { configured: true, path: '/tank', fstype: 'zfs' },
  malwareScan: { required: true, scannerAvailable: false, locked: false },
  adminGroup: { required: true, exists: true, members: ['alice', 'bob'], currentUserIsMember: true },
  watermarks: { globalEnabled: false, globalDir: '' }, ...extra,
})
async function mount(section, initialStatus) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(SetupSettingsPanel, { section, connectionId: 'server-one', initialStatus })
  app.mount(host)
  await flush()
}
beforeEach(() => {
  mocks.connection = ref({ username: 'alice' })
  mocks.apiFetch.mockReset()
})
afterEach(() => { app?.unmount(); host?.remove() })
describe('shared setup / Settings panels', () => {
  it('saves Pro text without an image, reloads it and clears it on disable', async () => {
    mocks.connection.value.licensed = true
    const watermarks = { globalEnabled: false, globalDir: '', defaultWatermarkId: null, defaultWatermarkText: null }
    const writes = []
    mocks.apiFetch.mockImplementation(async (url, init) => {
      if (url === '/api/setup/status') return status({ watermarks: { ...watermarks } })
      if (url === '/api/admin/setup/settings') {
        writes.push(JSON.parse(init.body))
        Object.assign(watermarks, writes.at(-1))
      }
      return { ok: true, items: [], presets: [] }
    })
    await mount('watermarks')
    const toggle = () => host.querySelector('[aria-label="Watermark videos"]').click()
    toggle()
    await flush()
    expect(button('Save watermarks').disabled).toBe(true)
    host.querySelector('[data-testid="wm-text-toggle"]').click()
    await flush()
    const input = host.querySelector('[data-testid="wm-text-template"]')
    input.value = '  '
    input.dispatchEvent(new Event('input'))
    await flush()
    expect(button('Save watermarks').disabled).toBe(true)
    input.value = ' Draft {date} '
    input.dispatchEvent(new Event('input'))
    await flush()
    button('Save watermarks').click()
    await flush()
    expect(writes[0]).toEqual({ defaultWatermarkId: null, defaultWatermarkSettings: null,
      defaultWatermarkText: expect.objectContaining({ template: 'Draft {date}' }) })
    expect(host.querySelector('[data-testid="wm-text-template"]').value).toBe('Draft {date}')
    expect(button('Save watermarks').disabled).toBe(true)
    toggle()
    await flush()
    button('Save watermarks').click()
    await flush()
    expect(writes[1]).toEqual({ defaultWatermarkId: null, defaultWatermarkSettings: null, defaultWatermarkText: null })
  })
  it('offers only global and built-in images at fixed bottom-right in Community', async () => {
    const watermarks = { globalEnabled: false, globalDir: '', defaultWatermarkId: null }
    mocks.apiFetch.mockImplementation(async url => url === '/api/setup/status' ? status({ watermarks }) : { items: [
      { source: 'builtin', path: '/opt/45drives.png', name: '45drives.png' },
      { source: 'project', path: '/project/private.png', name: 'private.png' },
    ] })
    await mount('watermarks')
    host.querySelector('[aria-label="Watermark videos"]').click()
    await flush()
    expect(host.querySelector('[data-testid="wm-text-toggle"]')).toBeNull()
    expect(host.textContent).toContain('bottom-right')
    expect(host.textContent).not.toContain('private.png')
    const select = host.querySelector('[aria-label="Select existing watermark"]')
    select.value = '45drives'
    select.dispatchEvent(new Event('change'))
    await flush()
    button('Save watermarks').click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/setup/settings', expect.objectContaining({
      body: JSON.stringify({ defaultWatermarkId: '45drives' }),
    }))
  })
  it('adds and removes existing staff users while protecting the signed-in user', async () => {
    let bobMember = true
    mocks.apiFetch.mockImplementation(async (url, init) => {
      if (url === '/api/setup/status') return status()
      if (init?.method === 'POST') { bobMember = JSON.parse(init.body).member; return { ok: true } }
      return { members: bobMember ? ['alice', 'bob'] : ['alice'], accounts: [{ username: 'alice', member: true }, { username: 'bob', member: bobMember }] }
    })
    await mount('staff')
    const list = host.querySelector('ul')
    const bobRow = staffButton('bob').closest('li')
    expect(staffButton('alice').disabled).toBe(true)
    staffButton('bob').click()
    await flush()
    expect(host.querySelector('ul')).toBe(list)
    expect(bobRow.isConnected).toBe(true)
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/staff-accounts', expect.objectContaining({ method: 'POST', body: JSON.stringify({ username: 'bob', member: false }) }))
    expect(staffButton('bob').textContent).toContain('Add to staff')
    staffButton('bob').click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/staff-accounts', expect.objectContaining({ method: 'POST', body: JSON.stringify({ username: 'bob', member: true }) }))
    expect(mocks.apiFetch.mock.calls.filter(([url, init]) => url === '/api/admin/staff-accounts' && !init?.method)).toHaveLength(1)
    expect(mocks.apiFetch.mock.calls.filter(([url]) => url === '/api/setup/status')).toHaveLength(1)
  })
  it('keeps staff membership unchanged and shows an error when the save fails', async () => {
    mocks.apiFetch.mockImplementation(async (url, init) => {
      if (init?.method === 'POST') throw new Error('Membership denied')
      return { members: ['alice'], accounts: [{ username: 'alice', member: true }, { username: 'bob', member: false }] }
    })
    await mount('staff', status())
    staffButton('bob').click()
    await flush()
    expect(host.textContent).toContain('Membership denied')
    expect(staffButton('bob').textContent).toContain('Add to staff')
    expect(host.textContent).toContain('Staff users: alice')
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2)
  })
  it('keeps the row and button footprint during independent concurrent membership saves', async () => {
    const saves = new Map()
    mocks.apiFetch.mockImplementation((url, init) => {
      if (init?.method === 'POST') return new Promise(resolve => saves.set(JSON.parse(init.body).username, resolve))
      return Promise.resolve({ members: ['alice', 'bob'], accounts: [
        { username: 'alice', member: true }, { username: 'bob', member: true }, { username: 'carol', member: false },
      ] })
    })
    await mount('staff', status())
    const list = host.querySelector('ul')
    const bob = staffButton('bob')
    const originalText = bob.textContent
    bob.click()
    await flush()
    expect(bob.disabled).toBe(true)
    expect(bob.getAttribute('aria-busy')).toBe('true')
    expect(bob.textContent).toBe(originalText)
    expect(staffButton('carol').disabled).toBe(false)
    expect(host.querySelector('ul')).toBe(list)
    staffButton('carol').click()
    await flush()
    saves.get('carol')({ members: ['alice', 'bob', 'carol'], accounts: [{ username: 'carol', member: true }] })
    await flush()
    saves.get('bob')({ members: ['alice'], accounts: [{ username: 'bob', member: false }] })
    await flush()
    expect(staffButton('bob')).toBe(bob)
    expect(staffButton('bob').textContent).toContain('Add to staff')
    expect(staffButton('carol').textContent.replace('Remove from staff', '')).toContain('Remove from staff')
    expect(host.textContent).toContain('Staff users: alice, carol')
    expect(host.querySelector('.flow-notice--success')).toBeNull()
    expect(mocks.apiFetch.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(1)
  })
  it('shows a spinner while loading staff accounts and reuses wizard setup status', async () => {
    let resolveAccounts
    mocks.apiFetch.mockImplementation(url => url === '/api/admin/staff-accounts'
      ? new Promise(resolve => { resolveAccounts = resolve })
      : Promise.resolve(status()))
    await mount('staff', status())
    expect(host.querySelector('[role="status"]').textContent).toContain('Loading staff users')
    expect(host.textContent).not.toContain('No eligible local accounts found')
    expect(mocks.apiFetch.mock.calls.map(([url]) => url)).toEqual(['/api/admin/staff-accounts'])
    resolveAccounts({ members: ['alice'], accounts: [{ username: 'alice', member: true }] })
    await flush()
    expect(host.textContent).toContain('Staff users: alice')
  })
  it('warns before saving an unscanned upload policy and supports scanner installation', async () => {
    mocks.apiFetch.mockImplementation(async url => url === '/api/setup/status' ? status() : { ok: true })
    await mount('uploads')
    host.querySelector('[role=switch]').click()
    await flush()
    expect(host.textContent).toContain('may contain malware')
    button('Allow uploads without scanning').click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/setup/settings', expect.objectContaining({ body: JSON.stringify({ malwareScanPolicy: 'skip' }) }))
    button('Install scanner').click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/malware-scanner/install', expect.objectContaining({ method: 'POST', retry: 0 }))
  })
  it('shows a locked scanning policy without allowing edits', async () => {
    mocks.apiFetch.mockResolvedValue(status({ malwareScan: { required: true, scannerAvailable: false, locked: true } }))
    await mount('uploads')
    expect(host.querySelector('[role=switch]').disabled).toBe(true)
    expect(button('Save scanning policy').disabled).toBe(true)
    expect(host.textContent).toContain('locked by the server configuration')
  })
  it('constrains the global watermark folder to the storage root and saves an absolute path', async () => {
    mocks.apiFetch.mockImplementation(async url => url === '/api/setup/status' ? status() : { ok: true })
    await mount('watermarks')
    host.querySelector('[role=switch]').click()
    await flush()
    expect(host.querySelector('[data-picker-base="/tank"]')).not.toBeNull()
    button('Choose outside folder').click()
    await flush()
    button('Save watermarks').click()
    await flush()
    expect(host.textContent).toContain('inside the storage root')
    expect(mocks.apiFetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
    button('Choose global folder').click()
    await flush()
    button('Save watermarks').click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/admin/setup/settings', expect.objectContaining({ body: JSON.stringify({ globalWatermarkEnabled: true, globalWatermarkDir: '/tank/shared' }) }))
  })
})

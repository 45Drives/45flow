// C3 email-invitation client integration — bounded parent-host check.
//
// Mounts the REAL LinkDetailsModal.vue with the REAL EmailInvitationPanel.vue
// child (not stubbed), using the same createApp harness convention as
// QuickShareOverlay.test.js. Heavy, unrelated sibling modals/composables are
// stubbed so this stays a bounded check of the invitation integration point,
// not a full re-test of the whole modal. Confirms: the panel renders inside
// the modal's real template (not a standalone mocked screen), is visible with
// isPremiumActive=false (Free — must not be hidden behind the Pro-gated
// Comments/Activity/watermark areas), uses the host's injected apiFetch prop
// for the real POST, and the honest "not sent" wording from the server DTO
// reaches the DOM.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import LinkDetailsModal from './LinkDetailsModal.vue'

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), notify: vi.fn(), premium: false }))

vi.mock('@45drives/houston-common-ui', () => ({
  pushNotification: mocks.notify,
  Notification: class { constructor(title, message) { Object.assign(this, { title, message }) } },
}))
vi.mock('../../composables/useTimeFormat', () => ({ useTimeFormat: () => ({ hour12: { value: true } }) }))
vi.mock('../../composables/useTransferProgress', () => ({
  useTransferProgress: () => ({
    splitActiveTranscodeAssetVersions: () => ({ active: [], inactive: [] }),
    startPlaybackTranscodeTask: vi.fn(),
    startAssetVersionTranscodeTask: vi.fn(),
    startTranscodeTask: vi.fn(),
    restoreActiveTranscodes: vi.fn(),
  }),
}))
vi.mock('../../composables/useExternalAddressReadiness', () => ({
  useExternalAddressReadiness: () => ({ checkExternalAddressReady: vi.fn() }),
  describeExternalAddressNotReady: () => '',
  resolveCopyUrl: (url) => url,
}))
vi.mock('../../composables/useConnections', () => ({
  useConnections: () => ({ activeConnection: { value: null }, connections: [] }),
}))
vi.mock('../../composables/useLicenseStatus', () => ({
  useLicenseStatus: () => ({ isPremiumActive: ref(mocks.premium) }),
}))
vi.mock('../../composables/useRemoteTranscode', () => ({
  useRemoteTranscode: () => ({ runRemoteTranscode: vi.fn(), isRemoteTranscoding: () => false }),
}))
vi.mock('../../composables/useClientTranscode', () => ({
  useClientTranscode: () => ({ enabled: { value: false } }),
}))
vi.mock('../../composables/useCommentCategories', () => ({
  useCommentCategories: () => ({ getCategoriesForLink: vi.fn().mockResolvedValue([]) }),
}))
vi.mock('../../composables/useTourManager', () => ({
  useTourManager: () => ({ requestTour: vi.fn(), cancelTour: vi.fn() }),
}))
vi.mock('../../composables/useOnboarding', () => ({
  useOnboarding: () => ({ onboarding: { value: { linkDetailsTourDone: true, linkDetailsEditTourDone: true } }, markDone: vi.fn() }),
}))
vi.mock('./AddUsersModal.vue', () => ({ default: {} }))
vi.mock('./EditLinkFilesModal.vue', () => ({ default: {} }))
vi.mock('./CommentsReviewModal.vue', () => ({ default: {} }))
vi.mock('./CategoryManagementModal.vue', () => ({ default: {} }))
vi.mock('../PathInput.vue', () => ({ default: {} }))
vi.mock('../LinkTranscodeStatus.vue', () => ({ default: {} }))
vi.mock('../../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch }) }))
vi.mock('../WatermarkPreview.vue', () => ({ default: {} }))

let app
let host
let modal
async function flush() {
  for (let i = 0; i < 5; i++) await nextTick()
}
const link = {
  id: 42,
  type: 'download',
  title: 'Sample link',
  notes: '',
  token: 'tok-abc',
  url: 'https://files.example.test/link/tok-abc',
  createdAt: Date.now(),
  expiresAt: null,
  isDisabled: false,
  access_mode: 'open',
  allow_comments: false,
  generateReviewProxy: false,
  proxyQualities: [],
  watermark: false,
  upload_enabled: false,
  share_enabled: true,
}
async function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(LinkDetailsModal, { modelValue: true, link, apiFetch: mocks.apiFetch })
  app.mount(host)
  await flush()
  // FlowModal teleports its panel to <body>, so query the real modal panel.
  modal = document.querySelector('.flow-modal__panel')
}
afterEach(() => {
  app?.unmount()
  document.querySelectorAll('.flow-modal-leave-active').forEach(el => el.remove())
  host?.remove()
  mocks.apiFetch.mockReset()
  mocks.notify.mockReset()
  mocks.premium = false
})

describe('LinkDetailsModal hosts the real email invitation panel', () => {
  it('renders Invite by email always visible (Free, isPremiumActive=false), not standalone', async () => {
    await mount()
    expect(modal.textContent).toContain('Invite by email')
    // Confirm it is inside the real modal DOM, not a separately
    // mounted/mocked screen: its own input/button live under the same modal panel.
    const emailInput = modal.querySelector('input[type="email"]')
    expect(emailInput).not.toBeNull()
  })

  it('posts through the host apiFetch prop to the exact link id and shows the honest unsent state', async () => {
    await mount()
    mocks.apiFetch.mockResolvedValueOnce({
      ok: true,
      invitation: {
        id: 7, linkId: 42, recipientEmail: 'reviewer@external.test', status: 'pending',
        attemptCount: 0, lastOutcome: null, createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z',
        invitationUrl: 'https://files.example.test/link/tok-abc',
        mail: { configured: false, sent: false, message: 'SMTP delivery is not configured for this installation; the invitation has been queued but not sent.' },
      },
    })
    const emailInput = modal.querySelector('input[type="email"]')
    emailInput.value = 'reviewer@external.test'
    emailInput.dispatchEvent(new Event('input'))
    await flush()
    const sendButton = [...modal.querySelectorAll('button')].find(b => b.textContent.includes('Send invitation'))
    sendButton.click()
    await flush()
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/links/42/invite', {
      method: 'POST',
      body: JSON.stringify({ recipientEmail: 'reviewer@external.test' }),
    })
    expect(modal.textContent).toContain('Not sent')
    expect(modal.textContent).toContain("Email isn't set up on this server yet")
    expect(modal.textContent).not.toContain('Invitation sent')
  })
})

describe('LinkDetailsModal edit: Review and Upload switches', () => {
  const sharing = { ...link, target: { files: [{ relPath: '/tank/P/a.mov' }, { relPath: '/tank/P/sub/b.mov' }] } }
  const button = (text) => [...modal.querySelectorAll('button')].find(b => b.textContent.trim() === text)
  const toggle = (name) => [...modal.querySelectorAll('[role="switch"]')].find(s => s.textContent.trim() === name)
  const selectedTab = () => modal.querySelector('[role="tablist"][aria-label="Edit link"] [aria-selected="true"]').textContent.trim()

  it('shows usage and clears a link total without changing the per-file cap', async () => {
    const upload = {
      ...link, type: 'upload', share_enabled: false, upload_enabled: true, target: { dirRel: 'incoming' },
      upload_file_bytes: 2000000000, upload_total_bytes: 10000000000, uploaded_bytes: 500000000,
      upload_mbps: 12, download_mbps: null,
    }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(LinkDetailsModal, { modelValue: true, link: upload, apiFetch: mocks.apiFetch })
    app.mount(host)
    await flush()
    modal = document.querySelector('.flow-modal__panel')
    expect(modal.textContent).toContain('500 MB of 10 GB used')
    button('Edit').click()
    await flush()
    const [file, total] = modal.querySelectorAll('input[placeholder="No link limit"]')
    expect(file.value).toBe('2 GB')
    const speed = modal.querySelector('input[placeholder="Use server limit"]')
    expect(speed.value).toBe('12')
    speed.value = ''
    speed.dispatchEvent(new Event('input'))
    total.value = ''
    total.dispatchEvent(new Event('input'))
    await flush()
    button('Save & close').click()
    await flush()
    const patch = mocks.apiFetch.mock.calls.find(([, options]) => options?.method === 'PATCH')
    expect(JSON.parse(patch[1].body)).toMatchObject({ uploadFileBytes: 2000000000, uploadTotalBytes: null })
    expect(JSON.parse(patch[1].body)).toMatchObject({ uploadMbps: null })
  })

  it.each(['free', 'open', 'restricted'])('respects text watermark availability and save mode (%s)', async mode => {
    mocks.premium = mode !== 'free'
    const access_mode = mode === 'restricted' ? 'restricted' : 'open'
    const item = { ...sharing, access_mode, generateReviewProxy: true, watermarkText: null }
    const users = [{ user_id: 7, user_name: 'reviewer', role_name: 'feedback' }]
    mocks.apiFetch.mockImplementation(async path => path.endsWith('/details')
      ? { link: item, users, files: sharing.target.files } : { users })
    const open = ref(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(LinkDetailsModal, { modelValue: open.value, link: item, apiFetch: mocks.apiFetch }) })
    app.mount(host)
    open.value = true
    await flush()
    modal = document.querySelector('.flow-modal__panel')
    button('Edit').click()
    await flush()
    button('Playback').click()
    await flush()
    toggle('Watermark').click()
    await flush()
    button('Configure…').click()
    await flush()
    if (!mocks.premium) {
      expect(document.querySelector('[data-testid="wm-text-toggle"]')).toBeNull()
      expect(document.body.textContent).toContain('Choose Local Image')
      return
    }
    expect(document.body.textContent).not.toContain('Choose Local Image')
    document.querySelector('[data-testid="wm-text-toggle"]').click()
    await flush()
    const input = document.querySelector('[data-testid="wm-text-template"]')
    const personal = access_mode === 'restricted'
    if (!personal) {
      expect(input.value).not.toContain('{recipient}')
      input.value = 'For {email}'
      input.dispatchEvent(new Event('input'))
      await flush()
      expect(document.body.textContent).toContain('Limit access to invited people')
      expect([...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply Settings').disabled).toBe(true)
    }
    input.value = personal ? 'For {email}' : 'Preview {link}'
    input.dispatchEvent(new Event('input'))
    await flush()
    const apply = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply Settings')
    expect(apply.disabled).toBe(false)
    mocks.notify.mockClear()
    apply.click()
    await flush()
    expect(document.body.textContent).toContain('You have unsaved changes')
    expect(mocks.notify).not.toHaveBeenCalled()
    button('Save & close').click()
    await flush()
    const patch = mocks.apiFetch.mock.calls.find(([, options]) => options?.method === 'PATCH')
    expect(patch).toBeDefined()
    const body = JSON.parse(patch[1].body)
    expect(body.watermarkFile).toBeNull()
    expect(body.watermark).toBe(!personal)
    if (personal) {
      expect(body.recipientWatermarks.defaultSpec.text.template).toBe('For {email}')
      expect(body.watermarkText).toBeUndefined()
    } else expect(body.watermarkText.template).toBe('Preview {link}')
  })

  it('summarises what each one does and jumps to its tab when turned on', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(LinkDetailsModal, { modelValue: true, link: sharing, apiFetch: mocks.apiFetch })
    app.mount(host)
    await flush()
    modal = document.querySelector('.flow-modal__panel')
    button('Edit').click()
    await flush()
    expect(modal.textContent).toContain('2 files from /tank/P/')
    expect(button('Manage files…')).toBeDefined()

    toggle('Upload').click()
    await flush()
    expect(selectedTab()).toBe('Uploads')

    button('Details').click()
    await flush()
    expect(modal.textContent).toContain('Uploads go to /tank/P/')

    toggle('Review').click()
    await flush()
    expect(selectedTab()).toBe('Details')
    toggle('Review').click()
    await flush()
    expect(selectedTab()).toBe('Files')
  })

  it('lists unsaved edits in an in-app prompt before closing', async () => {
    const closed = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(LinkDetailsModal, { modelValue: true, link: sharing, apiFetch: mocks.apiFetch, 'onUpdate:modelValue': closed })
    app.mount(host)
    await flush()
    modal = document.querySelector('.flow-modal__panel')
    const confirm = vi.spyOn(window, 'confirm')
    button('Edit').click()
    await flush()
    toggle('Upload').click()
    await flush()
    const closeButton = () => [...modal.querySelectorAll('.flow-modal__header-actions button')].find(b => b.textContent.trim() === 'Close')
    const list = () => [...document.querySelectorAll('[data-testid="unsaved-changes"]')].find(el => !el.closest('.flow-modal-leave-active')) ?? null
    const answer = (text) => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text).click()

    closeButton().click()
    await flush()
    expect(list().textContent).toContain('Uploads')
    expect(list().textContent).toMatch(/Uploads\s*Off → .*On/)
    expect(list().textContent).toContain('Save uploads to')
    answer('Keep editing')
    await flush()
    expect(list()).toBeNull()
    expect(closed).not.toHaveBeenCalled()

    closeButton().click()
    await flush()
    answer('Discard and close')
    await flush()
    expect(closed).toHaveBeenCalledWith(false)
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it('does not mark an unchanged restricted link as dirty because it has no shared password', async () => {
    const restricted = {
      ...sharing,
      access_mode: 'restricted',
      auth_mode: 'password',
      users: [{ user_id: 7, user_name: 'reviewer', role_name: 'feedback' }],
      target: { ...sharing.target, watermarkText: { template: 'For {recipient}' } },
    }
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(LinkDetailsModal, { modelValue: true, link: restricted, apiFetch: mocks.apiFetch })
    app.mount(host)
    await flush()
    modal = document.querySelector('.flow-modal__panel')
    button('Edit').click()
    await flush()
    expect(modal.textContent).not.toContain('You have unsaved changes')
  })
})

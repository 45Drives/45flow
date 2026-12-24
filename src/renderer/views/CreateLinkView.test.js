import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import CreateLinkView from './CreateLinkView.vue'
import { createDefaultTextLayer } from '../types/watermark'
import { pushNotification } from '../composables/useNotificationQueue'

const mocks = vi.hoisted(() => ({ premium: true, apiFetch: vi.fn(async () => ({})) }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@45drives/houston-common-ui', () => ({ Notification: class {}, pushNotification: vi.fn() }))
vi.mock('../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch, meta: ref({}) }) }))
vi.mock('../composables/useHeader', () => ({ useHeader: vi.fn() }))
vi.mock('../composables/useContextTour', () => ({ useContextTour: vi.fn() }))
vi.mock('../composables/useResilientNav', () => ({ useResilientNav: () => ({}) }))
vi.mock('../composables/useNotificationQueue', () => ({ pushNotification: vi.fn() }))
vi.mock('../composables/useLicenseStatus', () => ({ useLicenseStatus: () => ({ isPremiumActive: ref(mocks.premium) }) }))
vi.mock('../composables/useActiveProject', () => ({ useActiveProject: () => ({ activeProject: ref(null) }) }))
vi.mock('../composables/useClientTranscode', () => ({ useClientTranscode: () => ({ enabled: ref(false) }) }))
vi.mock('../composables/useRemoteTranscode', () => ({ useRemoteTranscode: () => ({}) }))
vi.mock('../composables/useTransferProgress', () => ({ useTransferProgress: () => ({}) }))
vi.mock('../composables/useCommentCategories', () => ({ useCommentCategories: () => ({ getDefaultCategories: () => [] }) }))
vi.mock('../composables/useExternalAddressReadiness', () => ({
  useExternalAddressReadiness: () => ({}), describeExternalLinkCreateError: () => '',
}))
vi.mock('../components/FolderPicker.vue', () => ({ default: () => null }))
vi.mock('../components/FileExplorer.vue', () => ({ default: () => null }))
vi.mock('../components/PathInput.vue', () => ({ default: () => null }))
vi.mock('../components/CommonLinkControls.vue', () => ({ default: () => null }))
vi.mock('../components/LinkEmailComposer.vue', () => ({ default: { methods: { reset: vi.fn() }, render: () => null } }))
vi.mock('../components/EmailInvitationPanel.vue', () => ({ default: () => null }))
vi.mock('../components/LinkAccessMode.vue', () => ({ default: () => null }))
vi.mock('../components/CheckPortForwarding.vue', () => ({ default: () => null }))
vi.mock('../components/UploadSpecRulesEditor.vue', () => ({ default: () => null }))
vi.mock('../components/modals/ConfirmDeleteModal.vue', () => ({ default: () => null }))
vi.mock('../components/modals/AddUsersModal.vue', () => ({ default: () => null }))
vi.mock('../components/modals/CategoryManagementModal.vue', () => ({ default: () => null }))

let app
afterEach(() => {
  app?.unmount()
  vi.clearAllMocks()
  mocks.apiFetch.mockReset()
  vi.unstubAllGlobals()
})

async function mountEditor({ premium = true, sharing = false, uploading = true, watermark = true } = {}) {
  mocks.premium = premium
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
  const host = document.createElement('div')
  app = createApp(CreateLinkView)
  const state = app.mount(host).$.setupState
  await vi.waitFor(() => expect(state.initializing).toBe(false))
  state.opts.uploadEnabled.value = uploading
  state.uploadDest = '/incoming'
  state.autoWatermarkUploads = uploading && watermark
  if (sharing) state.shareFiles = ['movie.mp4']
  await nextTick()
  if (!uploading && watermark) state.watermarkEnabled = true
  await nextTick()
  return { state, host }
}

function requestBody() {
  const call = mocks.apiFetch.mock.calls.find(([url]) => url === '/api/magic-link')
  return call && JSON.parse(call[1].body)
}

it('does not notify when opening the form or selecting Internet', async () => {
  const { state } = await mountEditor({ sharing: true, watermark: false })
  expect(pushNotification).not.toHaveBeenCalled()
  state.opts.usePublicBase.value = false
  await nextTick()
  state.opts.usePublicBase.value = true
  await nextTick()
  expect(pushNotification).not.toHaveBeenCalled()
})

it('blocks conflicting limits and sends exact byte allowances on a free combined link', async () => {
  mocks.apiFetch.mockImplementation(async url => url === '/api/projects' ? { supportsUploadLimits: true, supportsBandwidthLimits: true } : {})
  const { state, host } = await mountEditor({ premium: false, sharing: true, watermark: false })
  const [file, total] = host.querySelectorAll('input[placeholder="No link limit"]')
  file.value = '500 MB'
  total.value = '0.4'
  for (const input of [file, total]) input.dispatchEvent(new Event('input'))
  await nextTick()
  expect(host.textContent).toContain('cannot exceed the link total')
  expect(state.canGenerate).toBe(false)
  total.value = '1.5 TB'
  total.dispatchEvent(new Event('input'))
  const [up, down] = host.querySelectorAll('input[placeholder="Use server limit"]')
  up.value = '0'
  up.dispatchEvent(new Event('input'))
  expect(state.canGenerate).toBe(false)
  up.value = '8'
  down.value = '25'
  for (const input of [up, down]) input.dispatchEvent(new Event('input'))
  await state.generateLink()
  expect(requestBody()).toMatchObject({ uploadMbps: 8, downloadMbps: 25 })
  expect(requestBody()).toMatchObject({ uploadFileBytes: 500000000, uploadTotalBytes: 1500000000000 })
  state.resetAll()
  expect(state.limitsDraft).toEqual({ file: '', total: '' })
  expect(state.speeds).toEqual({ upload: '', download: '' })
})

it('restores never-expiring links and saved proxy choices after reset', async () => {
  mocks.apiFetch.mockImplementation(async url => url === '/api/settings'
    ? { defaultExpirySeconds: null, defaultUseProxyFiles: false, defaultProxyQualities: ['1080p'],
      defaultWatermarkText: { ...createDefaultTextLayer(), template: 'Draft' } } : {})
  const { state } = await mountEditor({ sharing: true, watermark: false })
  expect(state.opts.expiresSec.value).toBe(0)
  expect(state.proxyQualities).toEqual(['1080p'])
  expect(state.autoTranscodeProxyQualities).toEqual(['1080p'])
  expect(state.autoTranscodeUploads).toBe(true)
  expect(state.watermarkEnabled).toBe(true)
  state.opts.setPreset(2, 'days')
  state.proxyQualities = []
  state.resetAll()
  expect(state.opts.expiresSec.value).toBe(0)
  expect(state.proxyQualities).toEqual(['1080p'])
})

it.each([[false, true], [true, true], [true, false]])('submits only Pro text (sharing %s, uploading %s)', async (sharing, uploading) => {
  const { state, host } = await mountEditor({ sharing, uploading })
  const toggle = host.querySelector('[data-testid="wm-text-toggle"]')
  expect(toggle).not.toBeNull()
  toggle.checked = true
  toggle.dispatchEvent(new Event('change'))
  await nextTick()
  const input = host.querySelector('[data-testid="wm-text-template"]')
  input.value = 'Draft {link}'
  input.dispatchEvent(new Event('input'))
  state.selectedExistingWatermark = 'stale.png'
  await nextTick()
  await state.generateLink()
  expect(state.error).toBeFalsy()
  const body = requestBody()
  expect(body).toMatchObject({ watermark: true, watermarkText: { template: 'Draft {link}' } })
  if (uploading) expect(body.autoWatermarkUploads).toBe(true)
  expect(body.watermarkFile).toBeUndefined()
  expect(body.watermarkSettings).toBeUndefined()
})

it.each([true, false])('submits only an image with license-appropriate placement (Pro: %s)', async premium => {
  const { state, host } = await mountEditor({ premium })
  expect(!!host.querySelector('[data-testid="wm-text-toggle"]')).toBe(premium)
  state.selectedExistingWatermark = 'logo.png'
  await state.generateLink()
  const body = requestBody()
  expect(body).toMatchObject({ autoWatermarkUploads: true, watermark: true, watermarkFile: 'logo.png' })
  expect(body.watermarkSettings).toEqual(premium ? state.watermarkSettings : undefined)
  expect(body.watermarkText).toBeUndefined()
})

it('does not fall back to a stale image for blank or recipient-specific upload text', async () => {
  const { state } = await mountEditor()
  state.selectedExistingWatermark = 'stale.png'
  state.watermarkImageEnabled = false
  for (const template of [' ', 'For {recipient}']) {
    state.watermarkTextLayer = { ...createDefaultTextLayer(), template }
    await state.generateLink()
    expect(state.error).toBeTruthy()
    expect(requestBody()).toBeUndefined()
  }
})

it.each([true, false])('seeds server default text only for Pro (Pro: %s)', async premium => {
  const defaultWatermarkText = { ...createDefaultTextLayer(), template: 'Proof {date}' }
  mocks.apiFetch.mockImplementation(async url => url === '/api/settings' ? { defaultWatermarkText } : {})
  const { state } = await mountEditor({ premium })
  expect(state.watermarkTextLayer).toEqual(premium ? defaultWatermarkText : null)
  expect(state.watermarkImageEnabled).toBe(!premium)
  if (premium) {
    await state.generateLink()
    expect(requestBody().watermarkText).toEqual(defaultWatermarkText)
  }
})

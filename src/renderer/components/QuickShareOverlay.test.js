import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import QuickShareOverlay from './QuickShareOverlay.vue'
import { connectionMetaInjectionKey, currentServerInjectionKey } from '../keys/injection-keys'

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  createUploadTask: vi.fn(),
  finishUpload: vi.fn(),
  httpUploadStart: vi.fn(),
  notify: vi.fn(),
  logError: vi.fn(),
  state: { suppressAutoOpen: false, tasks: [] },
  onboarding: { quickShareTourDone: true },
  requestTour: vi.fn(),
  cancelTour: vi.fn(),
}))
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/' }) }))
vi.mock('@45drives/houston-common-ui', () => ({
  pushNotification: mocks.notify,
  Notification: class { constructor(title, message) { Object.assign(this, { title, message }) } },
}))
vi.mock('../composables/useLog', () => ({ appLog: { info: vi.fn(), error: mocks.logError } }))
vi.mock('../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch }) }))
vi.mock('../composables/useConnections', () => ({ useConnections: () => ({ activeConnection: { value: null } }) }))
vi.mock('../composables/useActiveProject', () => ({ useActiveProject: () => ({ activeProject: { value: null } }) }))
vi.mock('../composables/useClientTranscode', () => ({
  useClientTranscode: () => ({ enabled: { value: false }, hwAccel: { value: false } }),
}))
vi.mock('../composables/useUploadTranscode', () => ({ useUploadTranscode: vi.fn() }))
vi.mock('../composables/useTransferProgress', () => ({
  useTransferProgress: () => ({
    state: mocks.state, createUploadTask: mocks.createUploadTask,
    finishUpload: mocks.finishUpload, updateUpload: vi.fn(),
  }),
}))
vi.mock('../composables/useLinkRefresh', () => ({ signalLinkCreated: vi.fn() }))
vi.mock('../composables/useTourManager', () => ({ useTourManager: () => ({ requestTour: mocks.requestTour, cancelTour: mocks.cancelTour }) }))
vi.mock('../composables/useOnboarding', () => ({
  useOnboarding: () => ({ onboarding: { value: mocks.onboarding }, markDone: vi.fn() }),
}))
vi.mock('../composables/useLicenseStatus', () => ({ useLicenseStatus: () => ({ isPremiumActive: { value: false } }) }))
vi.mock('../composables/useCommentCategories', () => ({ useCommentCategories: () => ({ getDefaultCategories: vi.fn() }) }))
vi.mock('./FolderPicker.vue', () => ({ default: {} }))
vi.mock('./modals/AddUsersModal.vue', () => ({ default: {} }))
vi.mock('./modals/PortForwardingModal.vue', () => ({ default: {} }))
vi.mock('./modals/CategoryManagementModal.vue', () => ({ default: {} }))
vi.mock('./LinkAccessMode.vue', () => ({ default: {} }))
vi.mock('./VideoOptionsPanel.vue', () => ({ default: {} }))
vi.mock('./WatermarkCustomizer.vue', () => ({ default: {} }))
vi.mock('./WatermarkPreview.vue', () => ({ default: {} }))

let app
let host
let state
let server
const files = [
  { path: '/local/document.pdf', name: 'document.pdf', size: 100 },
  { path: '/local/report.xlsx', name: 'report.xlsx', size: 200 },
]

beforeEach(async () => {
  vi.clearAllMocks()
  mocks.state.suppressAutoOpen = false
  mocks.onboarding.quickShareTourDone = true
  mocks.apiFetch.mockResolvedValue({})
  window.electron = { httpUploadStart: mocks.httpUploadStart }
  host = document.createElement('div')
  app = createApp({ ...QuickShareOverlay, render: () => null })
  app.provide(connectionMetaInjectionKey, ref({ apiBase: 'http://server', token: 'test-token' }))
  server = ref(null)
  app.provide(currentServerInjectionKey, server)
  const vm = app.mount(host)
  await nextTick()
  state = vm.$.setupState
  state.droppedFiles = files
  state.destFolder = '/uploads'
  state.accessMode = 'open'
  mocks.apiFetch.mockClear()
})
afterEach(() => {
  app.unmount()
  host.remove()
  delete window.electron
})

describe('Quick Share preflight wiring', () => {
  it('does not notify when loading defaults or selecting Internet', async () => {
    await state.loadLinkDefaults()
    await nextTick()
    expect(mocks.notify).not.toHaveBeenCalled()
    state.usePublicBase = false
    await nextTick()
    state.usePublicBase = true
    await nextTick()
    expect(mocks.notify).not.toHaveBeenCalled()
  })

  it('queues batch video work only at link creation, after all uploads finish', async () => {
    const clips = ['early.mov', 'late.mov'].map(name => ({ name, path: `/local/${name}`, size: 100 }))
    state.droppedFiles = clips
    state.proxyQualities = ['720p', '1080p']
    mocks.apiFetch.mockImplementation(async url => url === '/api/magic-link'
      ? { viewUrl: 'https://server/link/test' }
      : { ok: true, allAllowed: true, files: clips.map(f => ({ name: f.name, allowed: true })) })
    mocks.httpUploadStart.mockImplementation(async ({ src }) => ({
      id: src, done: Promise.resolve({ ok: true }),
    }))
    await state.startUploadAndShare()
    expect(mocks.httpUploadStart).toHaveBeenCalledTimes(2)
    for (const [opts] of mocks.httpUploadStart.mock.calls) {
      expect(opts).toMatchObject({ hls: false, proxy: false, watermark: false })
    }
    const links = mocks.apiFetch.mock.calls.filter(([url]) => url === '/api/magic-link')
    expect(links).toHaveLength(1)
    expect(JSON.parse(links[0][1].body)).toMatchObject({
      hls: true, generateReviewProxy: true, proxyQualities: ['720p', '1080p'],
    })
  })

  it('blocks a non-media share with an invalid download speed and resets it on the next drop', async () => {
    mocks.apiFetch.mockResolvedValue({ supportsBandwidthLimits: true, defaultRestrictAccess: false })
    await state.loadProjectOptions()
    expect(state.supportsBandwidth).toBe(true)
    state.speeds.download = '-10'
    await state.startUploadAndShare()
    expect(mocks.httpUploadStart).not.toHaveBeenCalled()
    expect(state.shareBlockReason).toContain('Mbps')
    state.resetWizard()
    await nextTick()
    expect(state.speeds.download).toBe('')
  })

  it('does not upload the allowed PDF when another file is rejected', async () => {
    mocks.apiFetch.mockResolvedValue({
      ok: true, allAllowed: false,
      files: [
        { name: 'document.pdf', allowed: true },
        { name: 'report.xlsx', allowed: false, reason: 'File too large' },
      ],
    })
    await state.startUploadAndShare()
    expect(mocks.httpUploadStart).not.toHaveBeenCalled()
    expect(mocks.createUploadTask).not.toHaveBeenCalled()
    expect(mocks.apiFetch).toHaveBeenCalledOnce()
    expect(state.uploadPhase).toBe('error')
    expect(state.errorMsg).toContain('Nothing was uploaded')
    expect(state.errorMsg).toContain('report.xlsx: File too large')
    expect(state.busy).toBe(false)
    expect(mocks.state.suppressAutoOpen).toBe(false)
    expect(mocks.logError).toHaveBeenCalledWith('quick_share.failed', expect.any(Object))
  })

  it('waits for the entire check before creating transfer tasks or starting uploads', async () => {
    let finish
    mocks.apiFetch.mockReturnValue(new Promise(resolve => { finish = resolve }))
    mocks.httpUploadStart.mockResolvedValue({ id: 'upload-one', done: Promise.resolve({ ok: false, error: 'Test transfer stopped' }) })
    const pending = state.startUploadAndShare()
    expect(state.uploadPhase).toBe('validating')
    expect(mocks.httpUploadStart).not.toHaveBeenCalled()
    expect(mocks.createUploadTask).not.toHaveBeenCalled()
    state.cancel()
    expect(state.droppedFiles).toHaveLength(2)
    finish({ ok: true, allAllowed: true, files: files.map(file => ({ name: file.name, allowed: true })) })
    await pending
    expect(mocks.createUploadTask).toHaveBeenCalledOnce()
    expect(mocks.httpUploadStart).toHaveBeenCalledOnce()
    expect(state.errorMsg).toBe('Test transfer stopped')
  })
})

describe('Quick Share defaults', () => {
  it('starts with 1080p when no sizes are saved and honors a saved 720p choice', async () => {
    mocks.apiFetch.mockResolvedValue({ defaultProxyQualities: null })
    await state.loadLinkDefaults()
    expect(state.proxyQualities).toEqual(['1080p'])
    mocks.apiFetch.mockResolvedValue({ defaultProxyQualities: ['720p'] })
    await state.loadLinkDefaults()
    expect(state.proxyQualities).toEqual(['720p'])
  })

  it('applies expiry and proxy defaults on each drop, keeping video shareable without proxies', async () => {
    state.droppedFiles = [{ path: '/local/movie.mp4', name: 'movie.mp4', size: 100 }]
    mocks.apiFetch.mockResolvedValue({ defaultExpirySeconds: null, defaultUseProxyFiles: false,
      defaultProxyQualities: ['720p', '1080p'], defaultRestrictAccess: false })
    state.resetWizard()
    await nextTick()
    state.destFolder = '/uploads'
    expect(state.expiresSec).toBe(0)
    expect(state.proxyQualities).toEqual(['720p', '1080p'])
    state.proxyQualities = []
    await nextTick()
    expect(state.proxyQualities).toEqual([])
    expect(state.canProceed).toBe(true)

    mocks.apiFetch.mockResolvedValue({ defaultExpirySeconds: 1209600, defaultUseProxyFiles: true,
      defaultProxyQualities: ['720p', '1080p'] })
    state.resetWizard()
    await nextTick()
    expect([state.expiresValue, state.expiresUnit]).toEqual([2, 'weeks'])
    expect(state.proxyQualities).toEqual(['720p', '1080p'])
  })

  it('starts links as invite-only when the server has no saved default', async () => {
    mocks.apiFetch.mockResolvedValue({})
    await state.loadLinkDefaults()
    expect(state.accessMode).toBe('restricted')
  })

  it('makes the user pick an active, non-archived project outside a project', async () => {
    mocks.apiFetch.mockResolvedValue({
      projects: [
        { id: 1, name: 'Alpha', root_dir: '/tank/alpha' },
        { id: 2, name: 'Off', root_dir: '/tank/off', is_disabled: 1 },
        { id: 3, name: 'Old', root_dir: '/tank/old', archived: 1 },
        { id: 4, name: 'Beta', root_dir: '/tank/beta' },
      ],
    })
    await state.loadProjectOptions()
    expect(state.projectOptions.map(p => p.name)).toEqual(['Alpha', 'Beta'])
    expect(state.activeProject).toBeNull()
    state.pickedProjectId = 4
    expect(state.activeProject).toEqual({ id: 4, name: 'Beta', root_dir: '/tank/beta' })
  })

  it('opens the first drop with real files and server defaults even while the tour is queued', async () => {
    mocks.onboarding.quickShareTourDone = false
    mocks.requestTour.mockReturnValue(true)
    mocks.apiFetch.mockImplementation(async (url) => (
      url === '/api/settings' ? { defaultRestrictAccess: false } : { projects: [] }
    ))
    server.value = { ip: '10.0.0.5' }
    state.accessMode = 'restricted'
    state.droppedFiles = []

    state.onDocDrop({
      preventDefault() {},
      dataTransfer: { files: [{ name: 'clip.mp4', size: 10, path: '/local/clip.mp4' }], items: [] },
    })
    expect(state.showModal).toBe(true)
    expect(state.droppedFiles).toEqual([{ path: '/local/clip.mp4', name: 'clip.mp4', size: 10 }])
    await vi.waitFor(() => expect(state.accessMode).toBe('open'))
    expect(mocks.requestTour).toHaveBeenCalledWith('quickShare', expect.arrayContaining([
      expect.objectContaining({ target: '[data-tour="qs-files"]' }),
    ]), expect.any(Function))
    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/settings', expect.anything())

    state.cancel()
    await nextTick()
    expect(mocks.cancelTour).toHaveBeenCalledWith('quickShare')
  })

  it('omits media-only tour steps when non-media files are dropped', async () => {
    mocks.onboarding.quickShareTourDone = false
    mocks.requestTour.mockReturnValue(true)
    server.value = { ip: '10.0.0.5' }
    state.droppedFiles = []

    state.onDocDrop({
      preventDefault() {},
      dataTransfer: { files: [{ name: 'notes.pdf', size: 10, path: '/local/notes.pdf' }], items: [] },
    })
    await nextTick()
    expect(mocks.requestTour).toHaveBeenCalledWith('quickShare', expect.any(Array), expect.any(Function))
    const steps = mocks.requestTour.mock.calls[0][1]
    expect(steps.some(s => s.target === '[data-tour="qs-advanced-btn"]')).toBe(false)
    expect(steps.some(s => s.target === '[data-tour="qs-video-options"]')).toBe(false)
  })
})

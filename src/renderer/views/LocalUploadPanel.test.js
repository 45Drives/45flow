import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import LocalUploadPanel from './LocalUploadPanel.vue'
import { connectionMetaInjectionKey } from '../keys/injection-keys'
import { createDefaultTextLayer } from '../types/watermark'

const mocks = vi.hoisted(() => ({ premium: false, desktop: false, transcode: vi.fn(), upload: vi.fn() }))
vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn() }))
vi.mock('@45drives/houston-common-ui', () => ({ Notification: class {}, pushNotification: vi.fn() }))
vi.mock('../components/FolderPicker.vue', () => ({ default: () => null }))
vi.mock('../components/PathInput.vue', () => ({ default: () => null }))
vi.mock('../components/ProjectBackButton.vue', () => ({ default: () => null }))
vi.mock('../composables/useHeader', () => ({ useHeader: vi.fn() }))
vi.mock('../composables/useContextTour', () => ({ useContextTour: vi.fn() }))
vi.mock('../composables/useResilientNav', () => ({ useResilientNav: () => ({ to: vi.fn() }) }))
vi.mock('../composables/useConnections', () => ({ useConnections: () => ({ activeConnection: ref(null) }) }))
vi.mock('../composables/useActiveProject', () => ({ useActiveProject: () => ({ activeProject: ref(null) }) }))
vi.mock('../composables/useApi', () => ({ useApi: () => ({
  apiFetch: async url => url === '/api/settings' ? mocks.settings :
    url.endsWith('/register') ? { ok: true, fileId: 7, assetVersionId: 8 } : { ok: true, presets: [] },
}) }))
vi.mock('../composables/projectWatermarks', () => ({
  loadProjectWatermarks: async () => ({ custom: ['logo.png'], defaults: [] }),
  canonicalWatermarkSelection: value => value,
}))
vi.mock('../composables/useLicenseStatus', () => ({ useLicenseStatus: () => ({ isPremiumActive: ref(mocks.premium) }) }))
vi.mock('../composables/useClientTranscode', () => ({
  useClientTranscode: () => ({ enabled: ref(mocks.desktop), hwAccel: ref(false) }),
}))
vi.mock('../composables/useUploadTranscode', () => ({ useUploadTranscode: () => ({ runClientTranscode: mocks.transcode }) }))
vi.mock('../composables/useTransferProgress', () => ({ useTransferProgress: () => ({
  state: { tasks: [], open: true }, createUploadTask: () => 'task', updateUpload: vi.fn(), finishUpload: vi.fn(),
}) }))

let app, host, state
const toggle = name => host.querySelector(`[data-testid="wm-${name}-toggle"]`)
async function mount({ premium = true, desktop = false, name = 'video.mp4', settings } = {}) {
  mocks.settings = settings || {}
  mocks.premium = premium
  mocks.desktop = desktop
  mocks.transcode.mockResolvedValue({ ok: true })
  mocks.upload.mockResolvedValue({ id: 'upload', done: Promise.resolve({ ok: true }) })
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
  vi.stubGlobal('electron', {
    isWeb: !desktop, httpUploadStart: mocks.upload, downloadWatermark: vi.fn(async () => null),
    ipcRenderer: { on: vi.fn(), removeListener: vi.fn() },
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(LocalUploadPanel)
  app.provide(connectionMetaInjectionKey, ref({ apiBase: 'http://server' }))
  state = app.mount(host).$.setupState
  await new Promise(resolve => setTimeout(resolve, 0))
  state.destFolderRel = 'uploads'
  state.selected = [{ name, path: `/local/${name}`, size: 4 }]
  if (!settings) state.watermarkAfterUpload = true
  await nextTick()
}

afterEach(() => {
  app?.unmount()
  host?.remove()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Add Files watermark selection', () => {
  it.each([true, false])('applies a saved text default to images only on Pro (premium=%s)', async premium => {
    const defaultWatermarkText = { ...createDefaultTextLayer(), template: 'Internal' }
    await mount({ premium, name: 'still.jpg', settings: { defaultWatermarkText } })
    expect(state.watermarkAfterUpload).toBe(premium)
    expect(state.watermarkTextLayer).toEqual(premium ? defaultWatermarkText : null)
    await state.onStartUpload()
    expect(mocks.upload.mock.calls[0][0]).toMatchObject({
      watermark: premium, watermarkText: premium ? defaultWatermarkText : undefined, watermarkFile: undefined,
    })
  })

  it('Community exposes one image picker and never submits custom settings', async () => {
    await mount({ premium: false, name: 'photo.jpg' })
    expect(toggle('text')).toBeNull()
    expect(host.querySelectorAll('[aria-label="Existing watermark image"]')).toHaveLength(1)
    expect(state.canStart).toBe(false)
    state.selectedExistingWatermark = 'logo.png'
    await nextTick()
    expect(host.textContent).toContain('bottom-right')
    await state.onStartUpload()
    expect(mocks.upload.mock.calls[0][0]).toMatchObject({
      watermark: true, watermarkFile: 'logo.png', watermarkSettings: undefined, watermarkText: undefined,
    })
  })

  it('renders desktop text without uploading or downloading a previously selected image', async () => {
    await mount({ desktop: true })
    state.selectedExistingWatermark = 'logo.png'
    toggle('text').click()
    await nextTick()
    expect(host.querySelector('[aria-label="Existing watermark image"]')).toBeNull()
    state.watermarkTextLayer.template = '  Private {date}  '
    await state.onStartUpload()
    await vi.waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1))
    expect(window.electron.downloadWatermark).not.toHaveBeenCalled()
    const opts = mocks.upload.mock.calls[0][0]
    expect(opts).toMatchObject({
      clientTranscode: true, fileId: 7, assetVersionId: 8, watermark: true, watermarkFile: undefined,
      watermarkText: { template: 'Private {date}' }, watermarkSettings: undefined,
    })
    expect(mocks.transcode.mock.calls[0][0]).toMatchObject({ watermarkPath: undefined, watermarkText: opts.watermarkText })
  })

  it('blocks empty text even with a cached image, then switches back to custom image only', async () => {
    await mount()
    expect(host.querySelectorAll('[aria-label="Existing watermark image"]')).toHaveLength(1)
    state.selectedExistingWatermark = 'logo.png'
    toggle('text').click()
    await nextTick()
    state.watermarkTextLayer.template = '{recipient} {link}'
    expect(state.canStart).toBe(false)
    toggle('image').click()
    await nextTick()
    state.watermarkSettings.opacity = 42
    await state.onStartUpload()
    expect(mocks.upload.mock.calls[0][0]).toMatchObject({
      watermarkFile: 'logo.png', watermarkText: undefined, watermarkSettings: { opacity: 42 },
    })
  })

  it('falls back to server watermarking if a desktop image download fails', async () => {
    await mount({ desktop: true })
    state.selectedExistingWatermark = 'logo.png'
    await state.onStartUpload()
    expect(mocks.transcode).not.toHaveBeenCalled()
    expect(mocks.upload.mock.calls[0][0]).toMatchObject({ clientTranscode: false, watermarkFile: 'logo.png' })
  })
})

import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

vi.mock('../ui/FlowNotice.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('../ui/FlowSwitch.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../composables/useApi', () => ({ useApi: () => ({ apiFetch: async () => ({ presets: [] }) }) }))
vi.mock('@45drives/houston-common-ui', () => ({ pushNotification: vi.fn(), Notification: vi.fn() }))

import LinkRecipientCopies from './LinkRecipientCopies.vue'

let app
let host

async function flush() {
  for (let i = 0; i < 6; i++) await nextTick()
}

function response(state) {
  return {
    ok: true,
    enabled: true,
    defaultSpec: { image: null, text: null },
    recipients: [{
      userId: 7,
      name: 'Reviewer',
      mode: 'default',
      status: { state, done: 0, total: 1, failed: state === 'failed' ? 1 : 0 },
      files: [{ fileId: 11, name: 'clip.mp4', jobs: { proxy_mp4: { status: state, error: 'processing failed' } } }],
    }],
  }
}

afterEach(() => {
  app?.unmount()
  host?.remove()
})

it('switches personal copies to a library image without adding default text', async () => {
  const apiFetch = vi.fn(async (path) => path.startsWith('/api/watermarks')
    ? { items: [{ source: 'project', path: 'logo.png', name: 'Logo' }] }
    : response('ready'))
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(LinkRecipientCopies, { linkId: 42, projectId: 2, apiFetch })
  app.mount(host)
  await flush()
  const click = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label).click()
  click('Edit watermark')
  await flush()
  host.querySelector('[data-testid="wm-image-toggle"]').click()
  await flush()
  const picker = host.querySelector('[aria-label="Personal watermark image"]')
  picker.value = 'logo.png'
  picker.dispatchEvent(new Event('change'))
  await flush()
  click('Save')
  await flush()
  const [, options] = apiFetch.mock.calls.find(([, opts]) => opts?.method === 'PUT')
  expect(JSON.parse(options.body).defaultSpec).toMatchObject({ image: { file: 'logo.png' }, text: null })
})

it('retries failed recipient copies and reloads their status', async () => {
  const apiFetch = vi.fn()
    .mockResolvedValueOnce(response('failed'))
    .mockResolvedValueOnce({ ok: true, retried: 1 })
    .mockResolvedValueOnce(response('processing'))
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(LinkRecipientCopies, { linkId: 42, apiFetch })
  app.mount(host)
  await flush()

  const retry = [...host.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Retry')
  expect(retry).toBeDefined()
  retry.click()
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(3))

  expect(apiFetch).toHaveBeenNthCalledWith(2, '/api/links/42/recipient-watermarks/7/retry', {
    method: 'POST',
    retry: 0,
    exposeServerMessage: true,
  })
  expect(host.textContent).toContain('Preparing 0/1')
})

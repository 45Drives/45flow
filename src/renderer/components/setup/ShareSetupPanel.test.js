import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import ShareSetupPanel from './ShareSetupPanel.vue'
import { provideSettingsForms } from '../../composables/useSettingsForms'

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('../../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch }) }))

let app, host
const flush = async () => { for (let i = 0; i < 10; i++) { await Promise.resolve(); await nextTick() } }
const button = text => [...host.querySelectorAll('button')].find(item => item.textContent.includes(text))
const option = id => host.querySelector(`[data-testid="share-option-${id}"] input`)
const status = extra => ({
  ready: true,
  storageRoot: { configured: true, path: '/tank', fstype: 'zfs' },
  shareAddress: { externalBase: '', httpsPort: 443 },
  ...extra,
})
const calls = url => mocks.apiFetch.mock.calls.filter(([u]) => u === url)
const check = (id, state, message = `${id} ${state}`) => ({ id, state, label: id, message })

function routes(overrides = {}) {
  const table = {
    '/api/admin/noip': { entitled: true, enabled: false, hostname: null, hasCredentials: false, state: {} },
    '/api/settings/letsencrypt/status': { certMode: 'self-signed', certEmail: 'ops@example.com' },
    '/api/admin/public-address/preflight': {
      ready: true, publicIp: '203.0.113.10', localIp: '192.168.1.20',
      checks: [check('dns', 'ok'), check('certificate', 'pending')],
    },
    '/api/links/external-address-readiness': { ready: false, reason: 'missing_hostname' },
    ...overrides,
  }
  mocks.apiFetch.mockImplementation(async (url) => {
    const value = table[url] ?? { ok: true }
    if (value instanceof Error) throw value
    return typeof value === 'function' ? value() : value
  })
}

async function mount(initialStatus = status()) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(ShareSetupPanel, { status: initialStatus, connectionId: 'server-one' })
  app.mount(host)
  await flush()
}

async function typeInto(selector, value) {
  const input = host.querySelector(selector)
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
}

beforeEach(() => { mocks.apiFetch.mockReset(); vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] }) })
afterEach(() => { app?.unmount(); host?.remove(); vi.useRealTimers() })

describe('sharing setup panel', () => {
  it('defaults to office-only sharing and saves nothing', async () => {
    routes()
    await mount()
    expect(option('lan').checked).toBe(true)
    expect(host.querySelector('[data-testid="share-lan"]').textContent).toContain('Nothing else to set up')
    expect(calls('/api/admin/setup/settings')).toHaveLength(0)
    expect(button('Use automatic address')).toBeUndefined()
  })

  it('warns when the saved address is a raw IP', async () => {
    routes()
    await mount(status({ shareAddress: { externalBase: 'https://203.0.113.10', httpsPort: 443 } }))
    expect(host.querySelector('[data-testid="raw-ip-warning"]').textContent).toContain('203.0.113.10')
    expect(option('lan').checked).toBe(true)
  })

  it('points readiness problems at the steps on this page, not back to Settings', async () => {
    routes({ '/api/links/external-address-readiness': { ready: false, reason: 'certificate_not_trusted' } })
    await mount(status({ shareAddress: { externalBase: 'https://share.example.com', httpsPort: 443 } }))
    const summary = host.querySelector('[data-testid="sharing-summary"]').textContent
    expect(summary).toContain('Finish step 3')
    expect(summary).not.toContain('Settings →')
  })

  it('guides an own-domain setup through DNS, certificate and save', async () => {
    routes({
      '/api/links/external-address-readiness': { ready: true, base: 'https://share.example.com' },
    })
    await mount()
    option('domain').click()
    await flush()
    await typeInto('[data-testid="domain-input"]', 'Share.Example.com')
    await vi.advanceTimersByTimeAsync(700)
    await flush()

    const preflight = calls('/api/admin/public-address/preflight')
    expect(JSON.parse(preflight.at(-1)[1].body)).toEqual({ hostname: 'share.example.com', mode: 'direct', probe: false })
    expect(host.querySelector('[data-testid="direct-instructions"]').textContent).toContain('203.0.113.10')
    expect(host.querySelector('[data-testid="direct-instructions"]').textContent).toContain('192.168.1.20')
    expect(host.querySelector('[data-testid="email-input"]').value).toBe('ops@example.com')

    button('Finish setup').click()
    await flush()
    await vi.advanceTimersByTimeAsync(0)
    await flush()

    const le = calls('/api/settings/letsencrypt/setup')[0]
    expect(JSON.parse(le[1].body)).toEqual({ domain: 'share.example.com', email: 'ops@example.com' })
    expect(le[1].exposeServerMessage).toBe(true)
    expect(JSON.parse(calls('/api/admin/setup/settings')[0][1].body)).toEqual({ externalBase: 'https://share.example.com' })
    expect(host.querySelector('[data-testid="share-done"]').textContent).toContain('https://share.example.com')
  })

  it('explains why an IP or partial name cannot be used, without checking it', async () => {
    routes()
    await mount()
    option('domain').click()
    await flush()
    const field = () => host.querySelector('[data-testid="share-direct"] [role="alert"]')?.textContent || ''
    await typeInto('[data-testid="domain-input"]', '203.0.113.5')
    expect(field()).toContain('not an IP address')
    await typeInto('[data-testid="domain-input"]', 'myshare')
    expect(field()).toContain('full domain name')
    await vi.advanceTimersByTimeAsync(700)
    expect(calls('/api/admin/public-address/preflight')).toHaveLength(0)
    await typeInto('[data-testid="domain-input"]', 'share.example.com')
    expect(field()).toBe('')
  })

  it('keeps Finish locked and polls until DNS points here', async () => {
    let dnsState = 'fail'
    routes({
      '/api/admin/public-address/preflight': () => ({
        ready: dnsState === 'ok', publicIp: '203.0.113.10',
        checks: [check('dns', dnsState, 'add an A record'), check('certificate', 'pending')],
      }),
    })
    await mount()
    option('domain').click()
    await flush()
    await typeInto('[data-testid="domain-input"]', 'share.example.com')
    await vi.advanceTimersByTimeAsync(700)
    await flush()
    expect(button('Finish setup').disabled).toBe(true)
    expect(host.querySelector('[data-testid="finish-hint"]').textContent).toContain('points to this server')

    dnsState = 'ok'
    await vi.advanceTimersByTimeAsync(8000)
    await flush()
    expect(button('Finish setup').disabled).toBe(false)
  })

  it('skips the certificate request when a trusted one already exists', async () => {
    routes({
      '/api/admin/public-address/preflight': { ready: true, publicIp: '203.0.113.10', checks: [check('dns', 'ok'), check('certificate', 'ok')] },
    })
    await mount(status({ shareAddress: { externalBase: 'https://share.example.com', httpsPort: 8443 } }))
    expect(option('domain').checked).toBe(true)
    await vi.advanceTimersByTimeAsync(700)
    await flush()
    button('Finish setup').click()
    await flush()
    expect(calls('/api/settings/letsencrypt/setup')).toHaveLength(0)
    expect(JSON.parse(calls('/api/admin/setup/settings')[0][1].body)).toEqual({ externalBase: 'https://share.example.com:8443' })
  })

  it('shows the plain-language certificate failure and does not save', async () => {
    routes({
      '/api/settings/letsencrypt/setup': Object.assign(new Error("Let's Encrypt couldn't reach share.example.com on port 80."), { status: 500 }),
    })
    await mount()
    option('domain').click()
    await flush()
    await typeInto('[data-testid="domain-input"]', 'share.example.com')
    await vi.advanceTimersByTimeAsync(700)
    await flush()
    button('Finish setup').click()
    await flush()
    expect(host.querySelector('[data-testid="share-error"]').textContent).toContain('port 80')
    expect(calls('/api/admin/setup/settings')).toHaveLength(0)
  })

  it('reports readiness problems after saving', async () => {
    routes({ '/api/links/external-address-readiness': { ready: false, reason: 'certificate_not_trusted' } })
    await mount()
    option('domain').click()
    await flush()
    await typeInto('[data-testid="domain-input"]', 'share.example.com')
    await vi.advanceTimersByTimeAsync(700)
    await flush()
    button('Finish setup').click()
    await flush()
    expect(host.querySelector('[data-testid="share-not-ready"]').textContent).toContain("isn't trusted")
  })

  it('selects No-IP when a No-IP hostname is already configured', async () => {
    routes({
      '/api/admin/noip': { entitled: true, enabled: true, hostname: 'studio.ddns.net', hasCredentials: true, state: {} },
    })
    await mount()
    await flush()
    expect(option('noip').checked).toBe(true)
    await vi.advanceTimersByTimeAsync(700)
    await flush()
    expect(JSON.parse(calls('/api/admin/public-address/preflight').at(-1)[1].body).hostname).toBe('studio.ddns.net')
  })

  it('ignores a leftover No-IP hostname after its sign-in was removed', async () => {
    routes({
      '/api/admin/noip': { entitled: true, enabled: false, hostname: 'studio.ddns.net', hasCredentials: false, state: {} },
    })
    await mount()
    await flush()
    expect(option('lan').checked).toBe(true)
  })

  it('treats a saved No-IP setup as saved until its form is edited', async () => {
    routes({
      '/api/admin/noip': { entitled: true, enabled: true, hostname: 'studio.ddns.net', hasCredentials: true, state: {} },
    })
    let forms
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      setup() {
        forms = provideSettingsForms()
        return () => h(ShareSetupPanel, {
          status: status({ shareAddress: { externalBase: 'https://203.0.113.10', httpsPort: 443 } }), connectionId: 'server-one',
        })
      },
    })
    app.mount(host)
    await flush()
    const guard = () => [...forms.guards].map(fn => fn()).find(Boolean) ?? null
    expect(option('noip').checked).toBe(true)
    expect(guard()).toBeNull()
    expect(button('Save No-IP').disabled).toBe(true)
    await typeInto('[data-testid="noip-hostname-form"] input[type="password"]', 'new-secret')
    expect(guard()).toBe('dirty')
    expect(button('Save No-IP').disabled).toBe(true)
    await typeInto('[data-testid="noip-hostname-form"] input[type="text"]:not([placeholder="yourstudio.ddns.net"])', 'me@example.com')
    expect(button('Save No-IP').disabled).toBe(false)
  })

  it('keeps a refused No-IP sign-in in the form and sends no extra update', async () => {
    const saved = { entitled: true, enabled: true, hostname: 'studio.ddns.net', hasCredentials: true, state: {} }
    let reply = Object.assign(new Error("No-IP didn't accept that username or password. Nothing was saved."), { status: 400, code: 'noip_rejected' })
    mocks.apiFetch.mockImplementation(async (url, init) => {
      if (url === '/api/admin/noip' && init?.method === 'PUT') { if (reply instanceof Error) throw reply; return reply }
      if (url === '/api/admin/noip') return saved
      return { ok: true }
    })
    await mount()
    const user = '[data-testid="noip-hostname-form"] input[type="text"]:not([placeholder="yourstudio.ddns.net"])'
    const pass = '[data-testid="noip-hostname-form"] input[type="password"]'
    await typeInto(user, 'me@example.com')
    await typeInto(pass, 'wrong')
    button('Save No-IP').click()
    await flush()
    const form = host.querySelector('[data-testid="noip-hostname-form"]')
    expect(form.textContent).toContain("didn't accept that username or password")
    expect(host.querySelector(user).value).toBe('me@example.com')
    expect(button('Save No-IP').disabled).toBe(false)
    expect(calls('/api/admin/noip/update')).toHaveLength(0)

    reply = { ...saved, verified: true, state: { lastOutcome: 'updated' } }
    button('Save No-IP').click()
    await flush()
    expect(host.querySelector(user).value).toBe('')
    expect(calls('/api/admin/noip/update')).toHaveLength(0)
  })

  it('keeps the address choice open and reveals the gateway field without jumping the page', async () => {
    routes()
    const scrolled = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function () { scrolled.push(this.dataset.testid) }
    try {
      await mount()
      option('gateway').click()
      await flush()
      expect(scrolled).toEqual([])
      expect(host.querySelector('[data-step="address"][open]')).not.toBeNull()
      expect(host.querySelector('[data-testid="gateway-input"]')).not.toBeNull()
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('verifies a gateway before using it, without requesting a certificate', async () => {
    let ready = false
    routes({
      '/api/links/external-address-readiness': { ready: true, base: 'https://share.example.com' },
      '/api/admin/public-address/preflight': () => ({
        ready, checks: [check('dns', 'ok'), check('gatewayTls', 'ok'), check('gatewayRoute', ready ? 'ok' : 'fail'), check('gatewayPeers', 'warn')],
      }),
    })
    await mount()
    option('gateway').click()
    await flush()
    await typeInto('[data-testid="gateway-input"]', 'share.example.com')
    const steps = host.querySelector('[data-testid="gateway-steps"]')
    expect(steps.textContent).toContain('SHARE_GATEWAY_PEERS=198.18.0.1')
    const render = steps.querySelector('[data-testid="gateway-render-command"]').textContent
    expect(render).toContain('GATEWAY_DOMAIN=share.example.com')
    expect(render).toContain('/opt/45drives/houston-broadcaster/dist/render-gateway-nginx.js --write 45flow-share-gateway.conf')
    expect(render).toContain('root@share.example.com:/etc/nginx/conf.d/')
    expect(steps.querySelector('[data-testid="gateway-cert-command"]').textContent).toContain('-d share.example.com')
    expect(steps.querySelector('[data-testid="gateway-guide-link"]').getAttribute('href')).toMatch(/45Flow_User_Guide\.md#share-gateway-hide-your-office-ip$/)
    expect(steps.textContent).not.toContain('support')
    expect(button('Use this gateway').disabled).toBe(true)

    button('Check gateway').click()
    await flush()
    expect(JSON.parse(calls('/api/admin/public-address/preflight').at(-1)[1].body)).toEqual({ hostname: 'share.example.com', mode: 'gateway', probe: true })
    expect(button('Use this gateway').disabled).toBe(true)

    ready = true
    button('Check gateway').click()
    await flush()
    button('Use this gateway').click()
    await flush()
    expect(calls('/api/settings/letsencrypt/setup')).toHaveLength(0)
    expect(JSON.parse(calls('/api/admin/setup/settings')[0][1].body)).toEqual({ externalBase: 'https://share.example.com' })
    expect(host.querySelector('[data-testid="share-done"]')).not.toBeNull()
  })
})

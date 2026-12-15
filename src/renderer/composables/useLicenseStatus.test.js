import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useLicenseStatus } from './useLicenseStatus'

const mocks = vi.hoisted(() => ({ connection: null, connections: [], updateConnection: vi.fn(), checkUpdate: vi.fn() }))
vi.mock('./checkBroadcasterUpdate', () => ({ checkBroadcasterUpdateInBackground: mocks.checkUpdate }))
vi.mock('./useConnections', () => ({
  useConnections: () => ({
    activeConnection: mocks.connection,
    updateConnection: mocks.updateConnection,
    getConnection: id => mocks.connections.find(connection => connection.connectionId === id)
      || (mocks.connection.value?.connectionId === id ? mocks.connection.value : null),
  }),
}))

const trialInfo = expiresAt => ({ notes: 'trial', perpetual: false, expiresAt })

beforeEach(() => {
  mocks.connection = ref(null)
  mocks.connections = []
  mocks.updateConnection.mockReset()
  mocks.checkUpdate.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('license presentation and feature eligibility', () => {
  it('rechecks updates for the activated server, not the active tab or routine polls', async () => {
    mocks.connection.value = { connectionId: 'active', baseUrl: 'https://active', token: 'active-token' }
    mocks.connections = [{ connectionId: 'other', baseUrl: 'https://other', token: 'other-token',
      serverName: 'Other', status: 'connected' }]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, licensed: true })))
    const status = useLicenseStatus()
    await status.checkLicenseInBackground()
    expect(mocks.checkUpdate).not.toHaveBeenCalled()
    await status.refreshAfterActivation('other')
    expect(mocks.checkUpdate).toHaveBeenCalledExactlyOnceWith('https://other', 'other-token', 'Other', false)
  })

  it('keeps an active trial and its countdown', () => {
    mocks.connection.value = {
      licensed: true,
      licenseInfo: trialInfo(new Date(Date.now() + 5 * 86400000).toISOString()),
    }
    const status = useLicenseStatus()
    expect(status.isTrial.value).toBe(true)
    expect(status.trialDaysRemaining.value).toBe(5)
    expect(status.isTrialExpired.value).toBe(false)
    expect(status.isFallback.value).toBe(false)
    expect(status.isPremiumActive.value).toBe(true)
    expect(status.isUpdateEligible.value).toBe(true)
  })

  it.each([undefined, trialInfo('2020-01-01T00:00:00Z')])(
    'presents expired Pro as legacy, even with old trial metadata: %j', licenseInfo => {
      mocks.connection.value = { licensed: false, licenseFallback: true, licenseInfo }
      const status = useLicenseStatus()
      expect(status.isTrial.value).toBe(false)
      expect(status.isFallback.value).toBe(true)
      expect(status.isPremiumActive.value).toBe(true)
      expect(status.isUpdateEligible.value).toBe(false)
    },
  )

  it('does not present an expired Community trial as an active trial with zero days', () => {
    mocks.connection.value = {
      licensed: false,
      licenseFallback: false,
      licenseReason: 'trial_expired',
      licenseInfo: trialInfo('2020-01-01T00:00:00Z'),
    }
    const status = useLicenseStatus()
    expect(status.isTrial.value).toBe(false)
    expect(status.isTrialExpired.value).toBe(true)
    expect(status.trialDaysRemaining.value).toBe(0)
    expect(status.isPremiumActive.value).toBe(false)
    expect(status.isUpdateEligible.value).toBe(false)
  })

  it('updates presentation when switching servers or renewing a legacy license', () => {
    const status = useLicenseStatus()
    expect(status.isPremiumActive.value).toBe(false)
    expect(status.isTrial.value).toBe(false)
    mocks.connection.value = {
      licensed: false, licenseFallback: true, licenseInfo: trialInfo('2020-01-01T00:00:00Z'),
    }
    expect(status.isFallback.value).toBe(true)
    expect(status.isTrial.value).toBe(false)
    mocks.connection.value = {
      licensed: true, licenseFallback: false, licenseInfo: { perpetual: true },
    }
    expect(status.isFallback.value).toBe(false)
    expect(status.isTrial.value).toBe(false)
    expect(status.isPremiumActive.value).toBe(true)
    expect(status.isUpdateEligible.value).toBe(true)
    mocks.connection.value = { licensed: false, licenseFallback: false }
    expect(status.isPremiumActive.value).toBe(false)
    expect(status.isTrial.value).toBe(false)
    expect(status.licenseInfo.value).toBeNull()
  })

  it('applies all license fields when refreshing a non-active connection', async () => {
    const connection = { connectionId: 'other', baseUrl: 'https://other.example', token: 'token' }
    mocks.connections = [connection]
    mocks.updateConnection.mockImplementation((id, updates) => {
      const target = mocks.connections.find(item => item.connectionId === id)
      if (target) Object.assign(target, updates)
    })
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true, licensed: false, fallback: true, reason: 'expired',
        license: { licenseId: 'lic-1', expiresAt: '2026-01-01' },
        metadata: { customerEmail: 'owner@example.com' },
      }),
    })
    vi.stubGlobal('fetch', fetch)

    const status = useLicenseStatus()
    const result = await status.refreshLicenseStatus('other')

    expect(fetch).toHaveBeenCalledWith('https://other.example/api/license/status', {
      headers: { Authorization: 'Bearer token' },
    })
    expect(result.reason).toBe('expired')
    expect(mocks.updateConnection).toHaveBeenCalledWith('other', expect.objectContaining({
      licensed: false,
      licenseFallback: true,
      licenseReason: 'expired',
      licenseInfo: { licenseId: 'lic-1', expiresAt: '2026-01-01', customerEmail: 'owner@example.com' },
      licenseCheckedAt: expect.any(Number),
    }))
    expect(connection.licensed).toBe(false)
    expect(connection.licenseFallback).toBe(true)
    expect(connection.licenseReason).toBe('expired')
    expect(connection.licenseInfo).toMatchObject({ licenseId: 'lic-1', customerEmail: 'owner@example.com' })
  })

  it('refreshes licensing when the app returns to the foreground', async () => {
    mocks.connection.value = {
      connectionId: 'active', baseUrl: 'https://active.example', token: 'token',
      licensed: false, licenseFallback: false, licenseCheckedAt: Date.now(),
    }
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, licensed: true, fallback: false, reason: 'ok', license: { perpetual: true } }),
    })
    vi.stubGlobal('fetch', fetch)
    const status = useLicenseStatus()
    mocks.updateConnection.mockImplementation((id, updates) => {
      if (mocks.connection.value?.connectionId === id) Object.assign(mocks.connection.value, updates)
    })

    status.startBackgroundCheck()
    window.dispatchEvent(new Event('focus'))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(fetch).toHaveBeenCalledOnce()
    expect(mocks.updateConnection).toHaveBeenCalledWith('active', expect.objectContaining({
      licensed: true, licenseFallback: false, licenseReason: 'ok',
      licenseInfo: { perpetual: true },
    }))
    expect(status.isPremiumActive.value).toBe(true)
    expect(status.isUpdateEligible.value).toBe(true)
    status.stopBackgroundCheck()
  })

  it('refreshes server licensing while the app remains open', async () => {
    vi.useFakeTimers()
    mocks.connection.value = {
      connectionId: 'active', baseUrl: 'https://active.example', token: 'token',
      licensed: false, licenseFallback: false, licenseCheckedAt: Date.now(),
    }
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, licensed: true, fallback: false, license: { perpetual: true } }),
    })
    vi.stubGlobal('fetch', fetch)
    const status = useLicenseStatus()
    mocks.updateConnection.mockImplementation((id, updates) => {
      if (mocks.connection.value?.connectionId === id) Object.assign(mocks.connection.value, updates)
    })

    status.startBackgroundCheck()
    try {
      await vi.advanceTimersByTimeAsync(30_000)
      expect(fetch).toHaveBeenCalledOnce()
      expect(status.isPremiumActive.value).toBe(true)
    } finally {
      status.stopBackgroundCheck()
    }
  })
})

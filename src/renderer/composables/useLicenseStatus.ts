// useLicenseStatus.ts
// Reactive license status composable for feature gating.
// Sources state from useConnections().activeConnection.licensed.
// Server-side enforcement (requireLicense middleware) is the real gate;
// client-side gating via this composable is UX polish.

import { computed } from 'vue'
import { useConnections } from './useConnections'
import { checkBroadcasterUpdateInBackground } from './checkBroadcasterUpdate'

export interface LicenseInfo {
  licenseId?: string
  perpetual?: boolean
  expiresAt?: string | null
  issuedAt?: string
  customerEmail?: string | null
  activatedAt?: string | null
  notes?: string | null
}

const LICENSE_CHECK_INTERVAL_MS = 30 * 1000
let _bgCheckTimer: ReturnType<typeof setInterval> | null = null
let _bgCheckRefCount = 0
let _foregroundHandler: (() => void) | null = null
let _lastForegroundCheckAt = 0
const FOREGROUND_CHECK_THROTTLE_MS = 30 * 1000

export function useLicenseStatus() {
  const { activeConnection, updateConnection, getConnection } = useConnections()

  /**
   * Premium features are active when:
   *  - Server is actively licensed, OR
   *  - Server was previously licensed (fallback mode — keeps features, no updates)
   */
  const isPremiumActive = computed<boolean>(() => {
    const conn = activeConnection.value
    return conn?.licensed === true || conn?.licenseFallback === true
  })

  /**
   * Update eligibility requires an ACTIVE license (not fallback).
   * Community (never licensed) and fallback (expired) users don't get updates.
   */
  const isUpdateEligible = computed<boolean>(() => {
    return activeConnection.value?.licensed === true
  })

  /**
   * True when the server was previously licensed but the license has expired.
   * Features still work but no new app updates.
   */
  const isFallback = computed<boolean>(() => {
    const conn = activeConnection.value
    return conn?.licenseFallback === true && conn?.licensed !== true
  })

  const licenseInfo = computed<LicenseInfo | null>(() => {
    const conn = activeConnection.value
    if (!conn?.licensed && !conn?.licenseFallback && conn?.licenseReason !== 'trial_expired') return null
    return (conn as any).licenseInfo ?? null
  })

  const isTrial = computed<boolean>(() => {
    const info = licenseInfo.value
    if (!info || !isUpdateEligible.value || isTrialExpired.value) return false
    return info.notes === 'trial' && !info.perpetual && !!info.expiresAt
  })

  const isTrialExpired = computed<boolean>(() => {
    const conn = activeConnection.value
    return conn?.licenseReason === 'trial_expired'
  })

  const trialDaysRemaining = computed<number | null>(() => {
    const info = licenseInfo.value
    if (!info?.expiresAt) return null
    const now = Date.now()
    const expires = new Date(info.expiresAt).getTime()
    const days = Math.ceil((expires - now) / (1000 * 60 * 60 * 24))
    return Math.max(0, days)
  })

  /** Refresh and apply the authoritative license state for any saved connection. */
  async function refreshLicenseStatus(connectionId: string): Promise<any | null> {
    const conn = getConnection(connectionId)
    if (!conn?.baseUrl || !conn?.token) return null

    try {
      const res = await fetch(`${conn.baseUrl}/api/license/status`, {
        headers: { 'Authorization': `Bearer ${conn.token}` },
      })
      if (!res.ok) return null

      const body = await res.json().catch(() => null)
      if (!body?.ok) return null

      const updates: Record<string, any> = {
        licensed: !!body.licensed,
        licenseFallback: !!body.fallback,
        licenseReason: body.reason || undefined,
        licenseCheckedAt: Date.now(),
        // The status response is authoritative, including when it clears a
        // previously cached license's metadata.
        licenseInfo: {
          ...(body.license || {}),
          ...(body.metadata || {}),
        },
      }

      updateConnection(connectionId, updates)
      return body
    } catch {
      // Silently fail — background check should not disrupt the user
      return null
    }
  }

  async function refreshAfterActivation(connectionId: string) {
    const conn = getConnection(connectionId)
    if (conn?.status === 'connected' && conn.token) {
      void checkBroadcasterUpdateInBackground(conn.baseUrl, conn.token, conn.serverName || conn.name || conn.serverIp, false)
    }
    return refreshLicenseStatus(connectionId)
  }

  /** Perform a background license status check against the active connection's server */
  async function checkLicenseInBackground() {
    const conn = activeConnection.value
    if (!conn) return
    await refreshLicenseStatus(conn.connectionId)
  }

  // Start/stop background polling with ref counting (shared across components)
  function startBackgroundCheck() {
    _bgCheckRefCount++
    if (_bgCheckRefCount === 1) {
      // Immediate check if stale (> interval since last check)
      const conn = activeConnection.value
      if (conn && (!conn.licenseCheckedAt || Date.now() - conn.licenseCheckedAt > LICENSE_CHECK_INTERVAL_MS)) {
        checkLicenseInBackground()
      }
      _bgCheckTimer = setInterval(checkLicenseInBackground, LICENSE_CHECK_INTERVAL_MS)
      _foregroundHandler = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        const now = Date.now()
        if (now - _lastForegroundCheckAt < FOREGROUND_CHECK_THROTTLE_MS) return
        _lastForegroundCheckAt = now
        void checkLicenseInBackground()
      }
      if (typeof window !== 'undefined') window.addEventListener('focus', _foregroundHandler)
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', _foregroundHandler)
    }
  }

  function stopBackgroundCheck() {
    _bgCheckRefCount = Math.max(0, _bgCheckRefCount - 1)
    if (_bgCheckRefCount === 0 && _bgCheckTimer) {
      clearInterval(_bgCheckTimer)
      _bgCheckTimer = null
    }
    if (_bgCheckRefCount === 0 && _foregroundHandler) {
      if (typeof window !== 'undefined') window.removeEventListener('focus', _foregroundHandler)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', _foregroundHandler)
      _foregroundHandler = null
    }
  }

  return {
    isPremiumActive,
    isUpdateEligible,
    isFallback,
    isTrial,
    isTrialExpired,
    trialDaysRemaining,
    licenseInfo,
    refreshLicenseStatus,
    refreshAfterActivation,
    checkLicenseInBackground,
    startBackgroundCheck,
    stopBackgroundCheck,
  }
}

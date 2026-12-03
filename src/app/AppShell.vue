<template>
  <div
    class="w-screen h-screen overflow-hidden flex flex-col text-default bg-default app-bg-textured">
    <header
      v-if="!hideHeader"
      class="grid grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center w-full min-h-16 shrink-0 px-2 sm:px-4 py-1 gap-2 bg-accent"
    >
      <!-- Left (logo) -->
      <div class="justify-self-start">
        <!-- <DynamicBrandingLogo :division="divisionCode" :height="12"/> -->
        <div class="flow-logo-gradient mx-auto my-auto ml-2" role="img" aria-label="45Flow" data-tour="flow-logo"
          :style="{
            '--flow-logo-src': `url(${flowLogo})`,
          }" />
      </div>

      <!-- Center (title) -->
      <!-- Phones: the branding logo would collide with the controls, so it shows from sm up. -->
      <div class="header-division-logo min-w-0 w-32 md:w-40 lg:w-48 justify-self-center text-center items-center text-2xl font-semibold whitespace-nowrap">
        <!-- {{ headerTitle || (route.meta.title as string) || '45Flow' }} -->
        <!-- <div class="flow-logo-gradient mx-auto my-auto ml-2" role="img" aria-label="45Flow" data-tour="flow-logo" :style="{
          '--flow-logo-src': `url(${flowLogo})`,
        }" /> -->
        <DivisionLogo :division="divisionCode" />
        
      </div>

      <!-- Right (menu) -->
      <div class="col-start-2 sm:col-start-3 justify-self-end w-full text-right flex flex-wrap justify-end items-center gap-1 sm:gap-2 min-w-0">
        <!-- The server name also shows on the project page; on phones the controls need the room. -->
        <div data-tour="connection-switcher" class="hidden md:block">
          <ConnectionSwitcher v-if="route.name !== 'server-selection' && isPremiumActive && !isWeb" />
          <BasicServerBadge v-else-if="route.name !== 'server-selection'" />
        </div>
        <span v-if="isFallback && route.name !== 'server-selection' && activeConnection?.status === 'connected'" class="flow-chip flow-chip--warning whitespace-nowrap" title="Pro legacy mode: premium features remain available at your current version. Renew your license to restore app and server updates.">
          License Expired
        </span>
        <span v-else-if="isTrial && trialDaysRemaining !== null && route.name !== 'server-selection' && activeConnection?.status === 'connected'" class="flow-chip flow-chip--warning whitespace-nowrap">
          Pro Trial — {{ trialDaysRemaining }} {{ trialDaysRemaining === 1 ? 'day' : 'days' }} left
        </span>
        <span v-else-if="isTrialExpired && route.name !== 'server-selection' && activeConnection?.status === 'connected'" class="flow-chip flow-chip--danger whitespace-nowrap">
          Trial Expired
        </span>
        <div class="inline-flex items-center gap-1 sm:gap-2" data-tour="header-utilities">
          <NotificationBell v-if="hasActiveSession && route.name !== 'server-selection'" @open-settings="openSettingsAt" />
          <button
            v-if="hasActiveSession && route.name !== 'server-selection'"
            class="p-1.5 rounded-md hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            title="Activity Log"
            aria-label="Activity Log"
            data-tour="view-logs"
            @click="showLogs = true"
          >
            <ClipboardDocumentListIcon class="w-5 h-5 text-default" />
          </button>
          <button
            v-if="hasActiveSession && route.name !== 'server-selection'"
            class="p-1.5 rounded-md hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            title="Settings"
            aria-label="Settings"
            data-tour="settings"
            @click="openSettingsAt()"
          >
            <Cog6ToothIcon class="w-5 h-5 text-default" />
          </button>
          <GlobalMenu />
          <button
            class="theme-icon-btn"
            :class="darkMode ? 'theme-icon-btn--sun' : 'theme-icon-btn--moon'"
            :title="darkMode ? 'Switch to light mode' : 'Switch to dark mode'"
            :aria-label="darkMode ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleDarkMode()"
          >
            <component :is="darkMode ? SunIcon : MoonIcon" class="w-6 h-6" />
          </button>
        </div>
      </div>
    </header>


    <p v-if="credentialStorageNotice" role="status" class="px-4 py-2 text-sm bg-accent text-default">
      {{ credentialStorageNotice }}
    </p>
    <main class="flex-1 min-h-0 w-full overflow-hidden">
      <router-view v-if="route.name === 'server-selection'" />
      <SetupGate v-else-if="hasActiveSession" @blocked="setupBlocked = $event" @projects-configured="setupProjectsConfigured = $event">
        <router-view />
      </SetupGate>
    </main>
    <QuickShareOverlay v-if="hasActiveSession && route.name !== 'server-selection' && !setupBlocked" />
    <SettingsModal v-if="showSettings" :initial-section="settingsSection" @close="showSettings = false" />
    <LogViewModal v-if="showLogs" @close="showLogs = false" />
    <GlobalModalConfirm />
    <UpgradeReadinessModal v-if="upgradeReviewVisible" />
    <NotificationView />
    <SessionIdlePrompt v-if="isWeb" />
    <UpdateBanner v-if="!isWeb" />
    <TransferProgressDock v-if="!hideTransfers && !setupBlocked && setupProjectsConfigured !== false" />
    <GuidedTour v-if="activeTour && (!setupBlocked || (route.name === 'server-selection' && activeTour.id === 'connect'))"
      :key="activeTour.id" :steps="activeTour.steps" :active="true"
      @done="finishTour" @skip="skipTour" @disable="disableAllTours" @unavailable="cancelTour(activeTour.id)" />
  </div>
</template>

<script setup lang="ts">
import { ref, provide, onMounted, onBeforeUnmount, watch, computed, defineAsyncComponent } from 'vue'
import { GlobalModalConfirm, NotificationView, toggleDarkMode, useDarkModeState } from '@45drives/houston-common-ui'
import DivisionLogo from './DivisionLogo.vue'
import { reportError, reportSuccess } from '../renderer/composables/useNotificationQueue'
import { MoonIcon, SunIcon, Cog6ToothIcon, ClipboardDocumentListIcon } from '@heroicons/vue/24/outline'
import { divisionCodeInjectionKey, currentServerInjectionKey, discoveryStateInjectionKey, thisOsInjectionKey, connectionMetaInjectionKey } from '../renderer/keys/injection-keys'
import type { Server, DivisionType, DiscoveryState, ConnectionMeta } from '../renderer/types'
import { useServerDiscovery } from '../renderer/composables/useServerDiscovery'
import { useThemeFromAlias } from '../renderer/composables/useThemeFromAlias'
import { useRoute, useRouter } from 'vue-router'
import { useHeaderTitle } from '../renderer/composables/useHeaderTitle'
import { registerIpcActionListener } from "../renderer/composables/registerIpcActionListener";
import { useConnections } from '../renderer/composables/useConnections'
import { useLicenseStatus } from '../renderer/composables/useLicenseStatus'
import { useActiveProject } from '../renderer/composables/useActiveProject'
import { useWebSocketManager } from '../renderer/composables/useWebSocketManager'
import { useApi } from '../renderer/composables/useApi'
import { useTransferProgress } from '../renderer/composables/useTransferProgress'
import TransferProgressDock from '../renderer/components/TransferProgressDock.vue'
import UpdateBanner from '../renderer/components/UpdateBanner.vue'
import GlobalMenu from '../renderer/components/GlobalMenu.vue'
import ConnectionSwitcher from '../renderer/components/ConnectionSwitcher.vue'
import BasicServerBadge from '../renderer/components/BasicServerBadge.vue'
import GuidedTour from '../renderer/components/GuidedTour.vue'
import SetupGate from '../renderer/components/setup/SetupGate.vue'
import SessionIdlePrompt from '../renderer/components/SessionIdlePrompt.vue'
import { useSessionIdle } from '../renderer/composables/useSessionIdle'
import { useDesktopSession } from '../renderer/composables/useDesktopSession'
import NotificationBell from '../renderer/components/NotificationBell.vue'
// Loaded on first use to keep them out of the entry chunk.
const QuickShareOverlay = defineAsyncComponent(() => import('../renderer/components/QuickShareOverlay.vue').then(m => m.default))
const SettingsModal = defineAsyncComponent(() => import('../renderer/components/modals/SettingsModal.vue').then(m => m.default))
const LogViewModal = defineAsyncComponent(() => import('../renderer/components/modals/LogViewModal.vue').then(m => m.default))
const UpgradeReadinessModal = defineAsyncComponent(() => import('../renderer/components/modals/UpgradeReadinessModal.vue').then(m => m.default))
import { useUpgradeReadiness } from '../renderer/composables/useUpgradeReadiness'
const { visible: upgradeReviewVisible } = useUpgradeReadiness()
import { initNotificationCenter } from '../renderer/composables/useNotificationCenter'
import { useTourManager } from '../renderer/composables/useTourManager'
import flowLogo from '../../assets/logos/45Flow-w.png'

const { activeTour, finishTour, skipTour, cancelTour, disableAllTours } = useTourManager()

// Initialize multi-server connection management
const { activeConnection, credentialStorageNotice } = useConnections()
const isWeb = window.electron?.isWeb === true
const { isPremiumActive, isUpdateEligible, isFallback, isTrial, isTrialExpired, trialDaysRemaining } = useLicenseStatus()
const { activeProject } = useActiveProject()
const { apiFetch } = useApi()
const transfer = useTransferProgress()

// Initialize WebSocket manager (auto-connects to active connection)
useWebSocketManager()

// Initialize notification center (tracks history + enforces visible limit)
initNotificationCenter()

// Reactive window title based on license status
watch([isPremiumActive, isFallback], ([licensed, fallback]) => {
  const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''
  if (licensed && fallback) {
    document.title = `45Flow (Pro — Legacy) v${version}`
  } else if (licensed) {
    document.title = `45Flow (Pro Edition) v${version}`
  } else {
    document.title = `45Flow (Community Edition) v${version}`
  }
}, { immediate: true })

// Notify main process of update eligibility changes (only active license = eligible)
watch(isUpdateEligible, (eligible) => {
  window.electron?.ipcRenderer.send('license:update-eligible', eligible)
}, { immediate: true })

// Legacy provide for backwards compatibility during migration
// Components will gradually migrate to useConnections() directly
const currentServer = ref<Server | null>(null)
const divisionCode = ref<DivisionType>('default')
const thisOS = ref<string>('')
const route = useRoute()
const router = useRouter()

// Sync legacy currentServer ref with active connection
watch(activeConnection, (conn) => {
  if (conn) {
    currentServer.value = {
      ip: conn.serverIp,
      name: conn.name,
      lastSeen: conn.lastConnectedAt,
      status: conn.status === 'connected' ? 'complete' : 'not complete',
      setupComplete: conn.setupComplete,
      serverName: conn.serverName,
      serverInfo: conn.serverInfo
    } as Server
  } else {
    currentServer.value = null
  }
}, { immediate: true })

const hideHeader = computed(() => route.meta.hideHeader === true)
const { headerTitle } = useHeaderTitle()
const hideTransfers = computed(() => route.meta.hideTransfers === true)
const darkMode = useDarkModeState()

const hasActiveSession = computed(() =>
  !!activeConnection.value?.token && activeConnection.value.status === 'connected'
)

// Global utility modals opened from the header icon buttons
const showSettings = ref(false)
const settingsSection = ref<string | undefined>()
function openSettingsAt(section?: string) {
  settingsSection.value = section
  showSettings.value = true
}
const showLogs = ref(false)
const setupBlocked = ref(true)
const setupProjectsConfigured = ref<boolean | null>(null)

// Browser sessions end after a period of inactivity; keep them alive while the user is active.
const sessionIdle = useSessionIdle()
watch(() => isWeb && hasActiveSession.value, (active) => (active ? sessionIdle.start() : sessionIdle.stop()), { immediate: true })

// Desktop sessions also end after a period of inactivity; keep them alive while the user is active.
const desktopSession = useDesktopSession()
watch(() => !isWeb && hasActiveSession.value, (active) => (active ? desktopSession.start() : desktopSession.stop()), { immediate: true })

watch([hasActiveSession, () => activeConnection.value?.connectionId, () => route.name], async () => {
  if (!route.name || route.name === 'server-selection' || hasActiveSession.value) return

  const connection = activeConnection.value
  await router.replace({
    name: 'server-selection',
    query: connection
      ? { reconnect: connection.connectionId, serverIp: connection.serverIp, username: connection.username }
      : { skipAutoLogin: 'true' },
  })
}, { immediate: true })

provide(currentServerInjectionKey, currentServer)
provide(divisionCodeInjectionKey, divisionCode)
provide(thisOsInjectionKey, thisOS)

const { discoveryState } = useServerDiscovery()
provide(discoveryStateInjectionKey, discoveryState as DiscoveryState)

// Build ConnectionMeta from active connection for legacy compatibility
// Use a writable ref so Connect2Server can set it during login before activeConnection exists
const connectionMeta = ref<ConnectionMeta>({ port: 9095 })
watch(activeConnection, (conn) => {
  if (!conn) {
    connectionMeta.value = { port: 9095 }
    return
  }
  connectionMeta.value = {
    token: conn.token,
    port: conn.apiPort,
    httpsHost: conn.baseUrl ? new URL(conn.baseUrl).hostname : undefined,
    apiBase: conn.baseUrl,
    ssh: conn.ssh
  }
}, { immediate: true, deep: true })
provide(connectionMetaInjectionKey, connectionMeta)

const { currentDivision, currentTheme, setThemeControlsUnlocked } = useThemeFromAlias()

watch(currentDivision, (d) => { divisionCode.value = d as DivisionType }, { immediate: true })

let unregisterIpcListener: (() => void) | null = null

// Periodically re-check for newly queued server-side transcodes (e.g. files
// uploaded by a recipient via an upload link with auto-transcode enabled) so
// they surface in the Transfer Dock without requiring an app restart.
const LINK_UPLOAD_TRANSCODE_POLL_MS = 15000
let linkUploadTranscodePoll: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  setThemeControlsUnlocked(true)

  const isJson = (s: string) => { try { JSON.parse(s); return true } catch { return false } }

  const notificationHandler = (_e: any, message: string) => {
    if (message.startsWith('Error')) return reportError(new Error(message))
    if (isJson(message)) {
      const m = JSON.parse(message)
      m.error ? reportError(new Error(m.error)) : reportSuccess(message)
    } else {
      reportSuccess(message)
    }
  }

  window.electron?.ipcRenderer.on('notification', notificationHandler)

  unregisterIpcListener = registerIpcActionListener({
    vueRouter: router,
  })

  linkUploadTranscodePoll = setInterval(() => {
    if (activeConnection.value?.token) {
      transfer.restoreActiveTranscodes(apiFetch)
    }
  }, LINK_UPLOAD_TRANSCODE_POLL_MS)

  onBeforeUnmount(() => {
    window.electron?.ipcRenderer.removeListener('notification', notificationHandler)
  })
})

onBeforeUnmount(() => {
  unregisterIpcListener?.()
  if (linkUploadTranscodePoll) clearInterval(linkUploadTranscodePoll)
})
</script>

<style scoped>
.header-division-logo {
  display: none;
}

@media (min-width: 640px) {
  .header-division-logo {
    display: block;
  }
}

.theme-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  background: transparent;
  line-height: 1;
  cursor: pointer;
  transition: all 0.2s ease-in-out;
}

.theme-icon-btn--moon {
  color: #60a5fa;
  text-shadow: 0 0 10px rgba(96, 165, 250, 0.45);
}

.theme-icon-btn--moon:hover {
  color: #bfdbfe;
}

.theme-icon-btn--sun {
  color: #f59e0b;
  text-shadow: 0 0 10px rgba(245, 158, 11, 0.45);
}

.theme-icon-btn--sun:hover {
  color: #fde68a;
}

.flow-logo-gradient {
   height: clamp(3rem, 6vw, 3.45rem);
   width: clamp(3rem, 6vw, 3.45rem);

   background: var(--flow-logo-theme-fill, var(--btn-primary-fill));
   background-size: var(--flow-logo-bg-size, 100% 100%);
   background-position: var(--flow-logo-bg-position, center);
   background-repeat: no-repeat;

   -webkit-mask-image: var(--flow-logo-src);
   -webkit-mask-size: contain;
   -webkit-mask-repeat: no-repeat;
   -webkit-mask-position: center;

   mask-image: var(--flow-logo-src);
   mask-size: contain;
   mask-repeat: no-repeat;
   mask-position: center;
 }
</style>

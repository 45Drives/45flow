<template>
  <teleport to="body">
    <component
      v-if="isVisible"
      :is="detailsMode ? FlowModal : 'div'"
      v-bind="detailsMode ? { modelValue: true, title, size: 'lg', busy } : {
        class: 'fixed right-4 bottom-4 z-banner w-[560px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-default bg-default shadow-2xl p-6 text-left'
      }"
      @close="dismiss"
    >
      <div v-if="!detailsMode" class="text-xl font-semibold text-default">{{ title }}</div>
      <div 
        class="text-base leading-relaxed text-default mt-2 break-words"
        :class="{ 'whitespace-pre-wrap font-mono text-sm': state === 'manual' }"
      >
        {{ message }}
      </div>

      <div v-if="state === 'downloading'" class="mt-4">
        <div class="h-3 w-full bg-well rounded overflow-hidden">
          <div
            class="h-full bg-primary transition-all duration-300"
            :style="{ width: `${Math.max(0, Math.min(progressPercent, 100))}%` }"
          />
        </div>
        <div class="text-sm text-default mt-1">{{ progressPercent.toFixed(1) }}%</div>
      </div>

      <div class="flex flex-wrap gap-3 mt-5">
        <button
          v-if="canCheckNow"
          class="btn btn-secondary px-4 py-2 text-sm"
          :disabled="busy"
          @click="checkNow"
        >
          Check Now
        </button>
        <button
          v-if="state === 'available'"
          class="btn btn-primary px-4 py-2 text-sm"
          :disabled="busy"
          @click="downloadNow"
        >
          Download Update
        </button>
        <button
          v-if="state === 'downloaded' || state === 'installing'"
          class="btn btn-success px-4 py-2 text-sm"
          :disabled="busy"
          @click="installNow"
        >
          {{ state === 'installing' ? 'Installing…' : 'Restart & Install' }}
        </button>
        <button
          class="btn btn-dismiss px-4 py-2 text-sm"
          :disabled="busy"
          @click="dismiss"
        >
          Dismiss
        </button>
      </div>
    </component>
  </teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useLicenseStatus } from '../composables/useLicenseStatus'
import { useClientUpdates, type ClientUpdateState } from '../composables/useClientUpdates'
import FlowModal from '../ui/FlowModal.vue'

const { isUpdateEligible } = useLicenseStatus()

const { enabled, busy, state, latestVersion, progressPercent, errorMessage, dismissed, detailsMode, check, isVisible } = useClientUpdates()
let hideTimer: ReturnType<typeof setTimeout> | null = null

const canCheckNow = computed(() => isUpdateEligible.value && ['none', 'error'].includes(state.value))

const title = computed(() => {
  if (state.value === 'checking') return 'Checking for updates...'
  if (state.value === 'available' || state.value === 'downloading') return 'Update Available'
  if (state.value === 'downloaded' || state.value === 'installing') return 'Update Ready'
  if (state.value === 'manual') return 'Manual Installation Required'
  if (state.value === 'error') return 'Update Error'
  if (state.value === 'none') return 'Up To Date'
  return ''
})

const message = computed(() => {
  if (state.value === 'checking') return 'Looking for the latest release.'
  if (state.value === 'available') return latestVersion.value ? `Version ${latestVersion.value} is available. Would you like to download it?` : 'A new version is available. Would you like to download it?'
  if (state.value === 'downloading') return latestVersion.value ? `Downloading version ${latestVersion.value}.` : 'Downloading update package.'
  if (state.value === 'downloaded') return latestVersion.value ? `Version ${latestVersion.value} is ready to install.` : 'The update is ready to install.'
  if (state.value === 'installing') return 'Installing update…'
  if (state.value === 'manual') return errorMessage.value || 'The update has been downloaded. Please install it manually using your package manager.'
  if (state.value === 'error') return errorMessage.value || 'Unable to check or download update.'
  if (state.value === 'none') return 'You already have the latest version.'
  return ''
})

/** Extract a display-ready error string. The main process already normalises
 *  updater errors via normalizeUpdaterError(), so this is just a safe extractor. */
function toUserFriendlyError(input: unknown): string {
  const raw = String((input as any)?.message || input || '').trim()
  return raw || 'We could not check for updates right now. Please try again later.'
}

function clearHideTimer() {
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
}

function scheduleAutoHide(ms = 5000) {
  clearHideTimer()
  hideTimer = setTimeout(() => {
    dismissed.value = true
    detailsMode.value = false
  }, ms)
}

function setState(next: ClientUpdateState) {
  clearHideTimer()
  dismissed.value = false
  state.value = next
  if (next === 'none') scheduleAutoHide(4500)
}

async function checkNow() {
  if (busy.value || ['downloading', 'downloaded', 'installing', 'manual'].includes(state.value)) {
    dismissed.value = false
    return
  }
  if (!isUpdateEligible.value) {
    errorMessage.value = 'App updates require an active 45Flow license. Activate or renew in Settings → Go Pro.'
    setState('error')
    return
  }
  busy.value = true
  try {
    setState('checking')
    await window.electron?.ipcRenderer.invoke('update:check')
  } catch (err: any) {
    errorMessage.value = toUserFriendlyError(err)
    setState('error')
  } finally {
    busy.value = false
  }
}

async function downloadNow() {
  if (!isUpdateEligible.value) {
    errorMessage.value = 'App updates require an active 45Flow license. Activate or renew in Settings → Go Pro.'
    setState('error')
    return
  }
  busy.value = true
  try {
    setState('downloading')
    await window.electron?.ipcRenderer.invoke('update:download')
  } catch (err: any) {
    errorMessage.value = toUserFriendlyError(err)
    setState('error')
  } finally {
    busy.value = false
  }
}

async function installNow() {
  busy.value = true
  setState('installing')
  
  try {
    const result = await window.electron?.ipcRenderer.invoke('update:install')
    
    // If manual installation is required (Linux deb/rpm), show instructions
    if (result && !result.ok && result.manualInstall) {
      errorMessage.value = result.error
      setState('manual')
      busy.value = false
      return
    }
    
    // If there's an error but not manual install, show it
    if (result && !result.ok) {
      errorMessage.value = result.error || 'Installation failed.'
      setState('error')
      busy.value = false
      return
    }
    
    // Otherwise app is restarting automatically (this won't execute as app quits)
  } catch (err: any) {
    // App is likely restarting, but handle unexpected errors
    errorMessage.value = toUserFriendlyError(err)
    setState('error')
    busy.value = false
  }
}

function dismiss() {
  clearHideTimer()
  dismissed.value = true
  detailsMode.value = false
}

const onChecking = () => setState('checking')
const onAvailable = (_event: unknown, info: any) => {
  latestVersion.value = String(info?.version || '')
  setState('available')
}
const onNone = () => setState('none')
const onProgress = (_event: unknown, payload: any) => {
  if (typeof payload?.percent === 'number') progressPercent.value = payload.percent
  setState('downloading')
}
const onDownloaded = (_event: unknown, info: any) => {
  latestVersion.value = String(info?.version || latestVersion.value || '')
  setState('downloaded')
}
const onError = (_event: unknown, payload: any) => {
  errorMessage.value = toUserFriendlyError(payload?.message)
  setState('error')
}

onMounted(async () => {
  const ipc = window.electron?.ipcRenderer
  if (!ipc) {
    enabled.value = false
    return
  }

  try {
    const isDev = await ipc.invoke<boolean>('is-dev')
    enabled.value = !isDev
  } catch (cause) {
    enabled.value = false
    errorMessage.value = toUserFriendlyError(cause)
    setState('error')
    window.appLog?.warn('client-updater.unavailable', { message: errorMessage.value })
  }

  if (!enabled.value) return
  check.value = async () => {
    detailsMode.value = true
    await checkNow()
  }

  ipc.on('update:checking', onChecking)
  ipc.on('update:available', onAvailable)
  ipc.on('update:none', onNone)
  ipc.on('update:progress', onProgress)
  ipc.on('update:downloaded', onDownloaded)
  ipc.on('update:error', onError)
})

onBeforeUnmount(() => {
  check.value = null
  enabled.value = false
  clearHideTimer()
  const ipc = window.electron?.ipcRenderer
  ipc?.removeListener?.('update:checking', onChecking as any)
  ipc?.removeListener?.('update:available', onAvailable as any)
  ipc?.removeListener?.('update:none', onNone as any)
  ipc?.removeListener?.('update:progress', onProgress as any)
  ipc?.removeListener?.('update:downloaded', onDownloaded as any)
  ipc?.removeListener?.('update:error', onError as any)
})
</script>

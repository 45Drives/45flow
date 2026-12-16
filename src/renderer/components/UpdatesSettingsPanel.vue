<template>
  <section class="space-y-6" aria-label="Software updates">
    <div>
      <h4 class="text-sm font-semibold">45Flow client</h4>
      <p class="text-sm text-muted mt-1">Version {{ CLIENT_VERSION }} · {{ isWeb ? 'Web app' : 'Desktop app' }}</p>
      <template v-if="isWeb">
        <p class="text-sm text-muted mt-2">The web app is delivered by this server. Update the server, then reload this page to load the new client.</p>
        <a href="https://github.com/45Drives/45flow/releases/latest" target="_blank" rel="noopener noreferrer"
          class="btn btn-secondary btn-sm mt-3">Download 45Flow desktop app<span class="sr-only"> from GitHub (opens in a new tab)</span></a>
        <p class="text-sm text-muted mt-2">Under Assets on GitHub, choose the file for your computer:</p>
        <ul class="text-sm mt-1 space-y-1">
          <li><strong>Windows:</strong> .exe</li>
          <li><strong>macOS:</strong> .dmg for Apple silicon and Intel</li>
          <li><strong>Linux:</strong> .deb for Ubuntu/Debian, .rpm for Fedora/Rocky Linux, or .AppImage for other distributions</li>
        </ul>
      </template>
      <template v-else>
        <p v-if="!isUpdateEligible" class="text-sm text-muted mt-2">Desktop app updates require an active Pro license. Activate or renew in Go Pro.</p>
        <p v-else-if="!client.enabled.value" class="text-sm text-muted mt-2">Update checks need an installed production app with a working updater. Development builds do not run the updater.</p>
        <p class="text-sm mt-2" role="status">{{ clientStatus }}</p>
        <div class="flex flex-wrap gap-2 mt-3">
          <FlowButton :disabled="!client.enabled.value || !client.check.value || !isUpdateEligible || client.busy.value || ['checking', 'downloading', 'downloaded', 'installing', 'manual'].includes(client.state.value)"
            @click="client.check.value?.()">Check for client updates</FlowButton>
          <FlowButton v-if="['available', 'downloading', 'downloaded', 'installing', 'manual', 'error'].includes(client.state.value)"
            @click="client.showDetails">View client update</FlowButton>
        </div>
      </template>
    </div>
    <div class="border-t border-default pt-5">
      <h4 class="text-sm font-semibold">45Flow server (Broadcaster)</h4>
      <p class="text-sm text-muted mt-1">{{ connection?.serverName || connection?.serverIp || 'Current server' }}</p>
      <p v-if="!admin" class="text-sm text-muted mt-2">Sign in as a server administrator to check for server updates.</p>
      <template v-else>
        <FlowNotice v-if="error" tone="danger" size="sm" class="mt-3" live>{{ error }}</FlowNotice>
        <FlowNotice v-if="result?.checkDisabled" tone="warning" size="sm" class="mt-3">
          Server update checks are off.
          <template #actions><FlowButton size="xs" @click="emit('open-section', 'outbound')">Open outbound connections</FlowButton></template>
        </FlowNotice>
        <FlowNotice v-else-if="result?.entitlementExpired" tone="warning" size="sm" class="mt-3">The server's update entitlement has expired. Renew the license in Go Pro to receive updates.</FlowNotice>
        <p v-else-if="result" class="text-sm mt-3" role="status">
          {{ result.updateAvailable ? `Update available: ${result.installedVersion || 'unknown'} → ${result.candidateVersion}` : `No newer server package is available. Installed: ${result.installedVersion || 'unknown'}.` }}
        </p>
        <p v-if="checkedAt" class="text-xs text-muted mt-2">Last checked {{ checkedAt }}</p>
        <div class="flex flex-wrap gap-2 mt-3">
          <FlowButton :disabled="checking" :loading="checking" loading-text="Checking…" @click="checkServer">Check for server updates</FlowButton>
          <FlowButton v-if="result?.updateAvailable && !result.checkDisabled && !result.entitlementExpired" variant="primary"
            :disabled="checking || readiness.busy.value" @click="reviewUpgrade">Review server upgrade</FlowButton>
        </div>
        <p class="text-xs text-muted mt-2">Checking does not install anything. Review upgrade safety before installing a server update.</p>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { CLIENT_VERSION } from '../compat'
import { useApi } from '../composables/useApi'
import { useConnections } from '../composables/useConnections'
import { isAdminSession } from '../composables/adminSession'
import { useLicenseStatus } from '../composables/useLicenseStatus'
import { useClientUpdates } from '../composables/useClientUpdates'
import { useUpgradeReadiness } from '../composables/useUpgradeReadiness'
import FlowButton from '../ui/FlowButton.vue'
import FlowNotice from '../ui/FlowNotice.vue'

const props = defineProps<{ connectionId: string }>()
const emit = defineEmits<{ 'open-section': [section: 'outbound'] }>()
const { connections } = useConnections()
const connection = computed(() => connections.find(item => item.connectionId === props.connectionId))
const { apiFetch } = useApi(props.connectionId)
const admin = computed(() => isAdminSession(connection.value?.token))
const { isUpdateEligible } = useLicenseStatus()
const client = useClientUpdates()
const readiness = useUpgradeReadiness()
const isWeb = window.electron?.isWeb === true
const checking = ref(false)
const error = ref('')
const checkedAt = ref('')
type UpdateResult = { updateAvailable: boolean; installedVersion?: string; candidateVersion?: string; checkDisabled?: boolean; entitlementExpired?: boolean }
const result = ref<UpdateResult | null>(null)
const clientStatus = computed(() => {
  switch (client.state.value) {
    case 'checking': return 'Checking for client updates…'
    case 'available': return `Client version ${client.latestVersion.value} is available.`
    case 'none': return 'No newer client release is available.'
    case 'downloading': return `Downloading client update: ${client.progressPercent.value.toFixed(1)}%.`
    case 'downloaded': return 'Client update downloaded and ready to install.'
    case 'installing': return 'Installing client update…'
    case 'manual': return 'Client update requires manual installation. Open the update details for instructions.'
    case 'error': return client.errorMessage.value
    default: return ''
  }
})

async function checkServer() {
  if (checking.value || !admin.value) return
  checking.value = true
  error.value = ''
  result.value = null
  try {
    const data = await apiFetch('/api/admin/broadcaster-update-check', { retry: 0, timeoutMs: 120_000 })
    if (!data || data.error || typeof data.updateAvailable !== 'boolean'
      || (data.checkDisabled !== undefined && typeof data.checkDisabled !== 'boolean')
      || (data.entitlementExpired !== undefined && typeof data.entitlementExpired !== 'boolean')
      || (!data.checkDisabled && !data.entitlementExpired && (typeof data.installedVersion !== 'string' || !data.installedVersion))
      || (data.updateAvailable && (typeof data.candidateVersion !== 'string' || !data.candidateVersion))) {
      throw new Error(typeof data?.error === 'string' ? data.error : 'The server returned an invalid update response. Try again.')
    }
    result.value = data
    checkedAt.value = new Date().toLocaleTimeString()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not check server updates. Try again.'
    window.appLog?.warn('settings.update-check.failed', { message: error.value })
  } finally { checking.value = false }
}

async function reviewUpgrade() {
  const current = connection.value
  if (!current || !result.value?.candidateVersion) return
  await readiness.openUpgradeReview({
    apiBase: current.baseUrl, token: current.token,
    serverName: current.serverName || current.serverIp, targetVersion: result.value.candidateVersion,
  })
}
</script>

<template>
  <section class="space-y-4">
    <FlowNotice v-if="error" tone="danger" size="sm" live>{{ error }}</FlowNotice>
    <p v-if="loading && !status" class="flex items-center gap-2 text-sm text-muted" role="status" aria-live="polite">
      <ArrowPathIcon class="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      Loading server setup…
    </p>
    <FlowButton v-if="!status && error" @click="refresh">Try again</FlowButton>
    <template v-if="status">
      <StorageSetupPanel v-if="section === 'storage'" ref="storagePanel" :api-fetch="apiFetch" :status="status" :persistence-key="storageKey" :wizard="wizard" :username="currentUsername"
        @refreshed="updated" @restarting="emit('restarting', $event)" @can-continue="emit('can-continue', $event)" />
      <template v-else-if="section === 'staff'">
        <FlowNotice :tone="status.adminGroup?.required ? 'info' : 'warning'" size="sm">
          {{ status.adminGroup?.required ? 'Staff group membership is required for server administration.' : 'Staff group enforcement is off on this server.' }}
          <span v-if="status.adminGroup?.required && !status.adminGroup.exists"> The staff group does not exist yet.</span>
        </FlowNotice>
        <template v-if="accountsLoaded">
          <p class="text-sm text-muted">Choose existing server accounts that can administer 45Flow. This changes staff-group access; it does not create user accounts. You cannot remove yourself or the last staff member.</p>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="min-w-0 basis-48 grow break-words text-sm">Staff users: {{ members.join(', ') || 'None' }}</p>
            <FlowButton size="sm" :disabled="refreshing || pendingUsers.size > 0" @click="refresh(false)">Refresh staff users</FlowButton>
          </div>
          <ul v-if="accounts.length" class="flow-list bg-default max-h-72 overflow-y-auto overscroll-contain">
            <li v-for="account in accounts" :key="account.username" class="flow-list__row">
              <span class="min-w-0 flex-1 break-all">{{ account.username }}</span>
              <FlowButton :variant="account.member ? 'danger' : 'secondary'" size="sm"
                :aria-label="`${account.member ? 'Remove from staff' : 'Add to staff'}: ${account.username}`"
                :disabled="refreshing || (account.member && (account.username === currentUsername || members.length <= 1))"
                :loading="pendingUsers.has(account.username)"
                @click="setMember(account.username, !account.member)">
                <span class="grid items-center justify-items-center">
                  <span class="invisible [grid-area:1/1]" aria-hidden="true">Remove from staff</span>
                  <span class="[grid-area:1/1]" :class="{ invisible: pendingUsers.has(account.username) }">{{ account.member ? 'Remove from staff' : 'Add to staff' }}</span>
                  <ArrowPathIcon v-if="pendingUsers.has(account.username)" class="h-4 w-4 motion-safe:animate-spin [grid-area:1/1]" aria-hidden="true" />
                </span>
              </FlowButton>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">No eligible local accounts found.</p>
        </template>
        <template v-else>
          <p v-if="refreshing" class="flex items-center gap-2 text-sm text-muted" role="status" aria-live="polite">
            <ArrowPathIcon class="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
            Loading staff users…
          </p>
          <FlowButton v-else :disabled="busy" @click="refresh(false)">Try again</FlowButton>
        </template>
      </template>
      <template v-else-if="section === 'uploads'">
        <FlowNotice :tone="status.malwareScan?.scannerAvailable ? 'success' : 'warning'" title="Malware scanner" size="sm">
          {{ status.malwareScan?.scannerAvailable ? 'Scanner is available.' : 'Scanner is not installed or is unavailable.' }}
          <span v-if="status.malwareScan?.required && !status.malwareScan.scannerAvailable"> Uploads are blocked until a scanner is available or scanning is turned off.</span>
          <p v-if="!status.malwareScan?.scannerAvailable && status.malwareScan?.detail" class="mt-2">{{ status.malwareScan.detail }}</p>
        </FlowNotice>
        <FlowNotice v-if="status.malwareScan?.locked" tone="info" size="sm">Scanning policy is locked by the server configuration.</FlowNotice>
        <div class="flex items-center justify-between gap-4">
          <span class="text-sm">Require malware scanning for uploads</span>
          <FlowSwitch v-model="requireScan" label="Require malware scanning for uploads" :disabled="busy || status.malwareScan?.locked" />
        </div>
        <FlowNotice v-if="!requireScan" tone="warning" size="sm">Uploads without scanning may contain malware. Only allow this if you have another way to check files.</FlowNotice>
        <div class="flex flex-wrap gap-2">
          <FlowButton v-if="!status.malwareScan?.scannerAvailable" :disabled="busy" @click="install">{{ busy ? 'Working…' : 'Install scanner' }}</FlowButton>
          <FlowButton :disabled="busy" @click="refresh">Check scanner</FlowButton>
        </div>
        <SettingsSaveBar :dirty="requireScan !== !!status.malwareScan?.required" :busy="busy" :error="error"
          :changes="[{ label: 'Require malware scanning for uploads', from: onOff(status.malwareScan?.required), to: onOff(requireScan) }]">
          <FlowButton :variant="requireScan ? 'success' : 'danger'" :disabled="busy || status.malwareScan?.locked || requireScan === !!status.malwareScan?.required"
            @click="saveUploads">{{ requireScan ? 'Save scanning policy' : 'Allow uploads without scanning' }}</FlowButton>
        </SettingsSaveBar>
      </template>
      <template v-else-if="section === 'watermarks'">
        <p class="text-sm text-muted">Project images come from each project's .45flow/watermarks folder. Optionally add a shared folder inside the storage root. Built-in images remain available.</p>
        <div class="flex items-center justify-between gap-4">
          <span class="text-sm">Enable global watermark folder</span>
          <FlowSwitch v-model="globalEnabled" label="Enable global watermark folder" :disabled="busy" />
        </div>
        <FlowField v-if="globalEnabled" label="Global watermark folder" help="Choose a folder inside the storage root. Only images directly in this folder are listed.">
          <p class="text-sm break-all mb-2">{{ globalDir || 'No folder selected' }}</p>
          <FolderPicker v-model="globalDir" :api-fetch="apiFetch" :base="status.storageRoot?.path" :start-dir="status.storageRoot?.path" :auto-detect-roots="false" hide-project-controls compact />
        </FlowField>
        <p v-if="folderDirty" class="text-xs text-muted">Save the folder to refresh available images. Defaults from a removed folder will be cleared.</p>
        <GlobalWatermarkEditor v-if="status.watermarks && 'defaultWatermarkId' in status.watermarks"
          :key="status.watermarks.globalDir + ':' + status.watermarks.globalEnabled"
          v-model="draft" :allow-text="allowText" :busy="busy" :connection-id="connectionId" />
        <SettingsSaveBar :dirty="watermarksDirty" :busy="busy" :error="error || watermarkError" :changes="watermarkChanges">
          <FlowButton variant="success" :disabled="busy || !!watermarkError || !watermarksDirty || (globalEnabled && !globalDir)" @click="saveWatermarks">Save watermarks</FlowButton>
        </SettingsSaveBar>
      </template>
      <p v-if="section === 'staff'" class="sr-only" role="status" aria-live="polite">{{ saved }}</p>
      <FlowNotice v-else-if="saved" tone="success" size="sm" live>{{ saved }}</FlowNotice>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowPathIcon } from '@heroicons/vue/24/outline'
import { useApi } from '../../composables/useApi'
import { useConnections } from '../../composables/useConnections'
import { useSetupStatus, serverSetupKey, type SetupSection, type SetupStatus } from '../../composables/useSetupStatus'
import StorageSetupPanel from './StorageSetupPanel.vue'
import FolderPicker from '../FolderPicker.vue'
import FlowButton from '../../ui/FlowButton.vue'
import FlowNotice from '../../ui/FlowNotice.vue'
import FlowField from '../../ui/FlowField.vue'
import FlowSwitch from '../../ui/FlowSwitch.vue'
import SettingsSaveBar from '../SettingsSaveBar.vue'
import { fieldChanges, onOff } from '../../utils/settingsChanges'
import GlobalWatermarkEditor from '../GlobalWatermarkEditor.vue'
import { useGlobalWatermark } from '../../composables/useGlobalWatermark'

const props = defineProps<{ section: SetupSection; connectionId?: string; initialStatus?: SetupStatus; wizard?: boolean }>()
const emit = defineEmits<{ refreshed: [status: SetupStatus]; restarting: [value: boolean]; 'can-continue': [value: boolean] }>()
const storagePanel = ref<InstanceType<typeof StorageSetupPanel> | null>(null)
defineExpose({ prepareContinue: () => storagePanel.value?.prepareContinue() ?? Promise.resolve(false) })
const { apiFetch } = useApi(props.connectionId)
const { activeConnection } = useConnections()
const storageKey = computed(() => serverSetupKey(activeConnection.value) + ':storage')
const currentUsername = activeConnection.value?.username
const { status, error, loading, load } = useSetupStatus(apiFetch)
if (props.initialStatus) status.value = props.initialStatus
const accounts = ref<{ username: string; uid: number; member: boolean }[]>([])
const members = ref<string[]>([])
const busy = ref(false)
const refreshing = ref(false)
const accountsLoaded = ref(false)
const pendingUsers = ref(new Set<string>())
const saved = ref('')
const requireScan = ref(true)
const globalEnabled = ref(false)
const globalDir = ref('')
const { draft, allowText, load: loadDefault, error: watermarkError, dirty: defaultDirty, changes: defaultChanges, payload } = useGlobalWatermark()
const watermarksDirty = computed(() => folderDirty.value || defaultDirty.value)
const folderDirty = computed(() => !!status.value && (globalEnabled.value !== !!status.value.watermarks?.globalEnabled
  || globalDir.value !== (status.value.watermarks?.globalDir || '')))
const watermarkChanges = computed(() => [
  ...fieldChanges([!!status.value?.watermarks?.globalEnabled, status.value?.watermarks?.globalDir || ''], [globalEnabled.value, globalDir.value],
    [{ label: 'Global watermark folder', format: onOff }, { label: 'Folder' }]),
  ...(defaultDirty.value ? defaultChanges.value : []),
])
function updated(data: SetupStatus) { status.value = data; emit('refreshed', data) }
async function refresh(includeStatus = !props.initialStatus) {
  refreshing.value = true
  error.value = ''
  try {
    const statusRequest = includeStatus || !status.value ? load() : Promise.resolve(status.value)
    const accountsRequest = props.section === 'staff' ? apiFetch('/api/admin/staff-accounts') : Promise.resolve(null)
    const [data, staff] = await Promise.all([statusRequest, accountsRequest])
    if (!data) {
      error.value = 'This server does not support storage setup. Update Broadcaster to use these settings.'
      return
    }
    requireScan.value = !!data.malwareScan?.required
    globalEnabled.value = !!data.watermarks?.globalEnabled
    globalDir.value = data.watermarks?.globalDir || ''
    loadDefault(data.watermarks || {})
    if (props.section === 'staff') {
      accounts.value = staff.accounts || []
      members.value = staff.members || []
      accountsLoaded.value = true
    }
    emit('refreshed', data)
  } catch (e: any) { error.value = e?.message || 'Could not load server setup.' }
  finally { refreshing.value = false }
}
async function action(work: () => Promise<void>, message: string, reload = true) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  saved.value = ''
  try { await work(); if (reload) await refresh(true); if (!error.value) saved.value = message }
  catch (e: any) { error.value = e?.message || 'Could not save. Try again.' }
  finally { busy.value = false }
}
async function setMember(username: string, member: boolean) {
  if (refreshing.value || pendingUsers.value.has(username)) return
  pendingUsers.value.add(username)
  error.value = ''
  saved.value = ''
  try {
    const data = await apiFetch('/api/admin/staff-accounts', { method: 'POST', body: JSON.stringify({ username, member }), retry: 0 })
    const account = accounts.value.find(item => item.username === username)
    const updatedAccount = data.accounts?.find((item: { username: string }) => item.username === username)
    if (account) account.member = updatedAccount?.member ?? member
    // Merge only this user: other membership changes may still be in flight.
    members.value = members.value.filter(item => item !== username)
    if (account?.member) members.value.push(username)
    if (status.value?.adminGroup) updated({
      ...status.value,
      adminGroup: { ...status.value.adminGroup, exists: data.exists ?? status.value.adminGroup.exists,
        members: members.value, currentUserIsMember: members.value.includes(currentUsername || '') },
    })
    saved.value = `${username} ${account?.member ? 'added to' : 'removed from'} staff.`
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Could not update staff membership. Try again.'
  } finally {
    pendingUsers.value.delete(username)
  }
}
async function install() {
  await action(async () => { await apiFetch('/api/admin/malware-scanner/install', { method: 'POST', retry: 0, timeoutMs: 10 * 60 * 1000 }) }, 'Scanner installation requested. Check scanner status after installation finishes.')
}
async function saveUploads() {
  await action(async () => { await apiFetch('/api/admin/setup/settings', { method: 'POST', body: JSON.stringify({ malwareScanPolicy: requireScan.value ? 'require' : 'skip' }) }) }, 'Scanning policy saved.')
}
async function saveWatermarks() {
  const root = status.value?.storageRoot?.path?.replace(/\/+$/, '') || ''
  const dir = '/' + globalDir.value.replace(/^\/+|\/+$/g, '')
  if (globalEnabled.value && (!root || (dir !== root && !dir.startsWith(root + '/')))) { error.value = 'Choose a watermark folder inside the storage root.'; return }
  if (watermarkError.value) return
  const body = {
    ...(folderDirty.value ? { globalWatermarkEnabled: globalEnabled.value, ...(globalEnabled.value ? { globalWatermarkDir: dir } : {}) } : {}),
    ...(defaultDirty.value ? payload.value : {}),
  }
  await action(async () => { await apiFetch('/api/admin/setup/settings', { method: 'POST', body: JSON.stringify(body) }) }, 'Watermark settings saved.')
}
onMounted(() => refresh(!props.initialStatus))
</script>

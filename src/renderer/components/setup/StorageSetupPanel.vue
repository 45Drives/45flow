<template>
  <section class="space-y-3" aria-label="Storage">
    <p class="text-sm text-muted">Choose the main storage location for 45Flow. Project folders are chosen separately and must be inside this location.</p>
    <FlowNotice v-if="status?.storageRoot?.unavailable" tone="danger" size="sm" title="Storage folder is missing">
      The 45Flow storage folder (<code>{{ status.storageRoot.unavailablePath }}</code>) does not exist or is not mounted, so file features are turned off. Remount the drive or pool and restart 45Flow on the server, or choose a new storage location below.
    </FlowNotice>
    <FlowNotice v-if="!status?.storageRoot?.configured && status?.storageRoot?.pendingPath" tone="warning" size="sm">
      Your previous storage folder (<code>{{ status.storageRoot.pendingPath }}</code>) needs <code>houston45</code> access before it can be activated. Choose {{ wizard ? 'Next' : 'Review storage change' }} to grant access and finish setup.
    </FlowNotice>
    <FlowNotice v-if="needsAccess && !changed && !restarting" tone="warning" size="sm" title="45Flow can't use its storage folder" data-testid="storage-access-needed">
      The <code>houston45</code> service account can't read and write <code class="break-all">{{ status?.storageRoot?.path }}</code>, so uploads and new files will fail.
      Grant access to fix it. Existing file owners are not changed.
      <template #actions><FlowButton variant="primary" size="sm" :disabled="busy || !browserReady" @click="review">Grant access</FlowButton></template>
    </FlowNotice>
    <FlowNotice v-if="error" tone="danger" size="sm" live>{{ error }}</FlowNotice>
    <FlowNotice v-if="restarting" tone="info" live title="Waiting for the server">
      The storage change restarts the server. Keep this window open while it reconnects.
      <template #actions><FlowButton :disabled="busy" @click="checkRestart(false)">Check again</FlowButton></template>
    </FlowNotice>
    <template v-else>
      <FlowField label="Filesystem">
        <template #default="{ id, describedBy }">
          <div class="flex min-w-0 items-center gap-2">
            <select :id="id" :aria-describedby="describedBy" :value="anchor" :disabled="busy || !candidates.length" class="input-textlike w-full min-w-0 px-3 py-2"
              @change="browse(($event.target as HTMLSelectElement).value)">
              <option v-if="!candidates.length" value="">{{ busy ? 'Finding filesystems…' : 'No filesystems available' }}</option>
              <option v-for="candidate in candidates" :key="candidate.path" :value="candidate.path">{{ candidate.path }} · {{ candidate.fstype }}</option>
            </select>
            <FlowButton variant="icon" size="sm" :disabled="busy" aria-label="Refresh filesystems" title="Refresh filesystems" @click="loadCandidates">
              <ArrowPathIcon class="h-4 w-4" :class="{ 'motion-safe:animate-spin': busy }" aria-hidden="true" />
            </FlowButton>
          </div>
        </template>
        <template v-if="selectedCandidate" #help>
          {{ formatSize(selectedCandidate.avail) }} free of {{ formatSize(selectedCandidate.size) }}
          <span v-if="selectedCandidate.zfsDataset"> · Dataset {{ selectedCandidate.zfsDataset }}</span>
        </template>
      </FlowField>
      <p v-if="!busy && !candidates.length" class="text-sm text-muted">Mount a supported filesystem, or use an existing /srv or /mnt folder, then refresh. ZFS is optional.</p>
      <template v-if="anchor">
        <FlowNotice v-if="selectedCandidate?.network" tone="warning" size="sm">Network storage speed and permissions depend on the remote server. 45Flow uses this existing mount.</FlowNotice>
        <FolderPicker :key="browserVersion" v-model="path" :api-fetch="apiFetch" :base="anchor" :start-dir="startPath"
          storage-browse :auto-detect-roots="false" hide-project-controls compact
          :height-class="wizard ? 'h-56' : undefined"
          :inert="busy || undefined" @browse-ready="browserReady = $event" />
        <p v-if="!wizard && changed && status?.storageRoot?.configured" class="text-xs text-muted break-all">Current storage: <code>{{ status.storageRoot.path }}</code></p>
        <p v-if="wizard" class="text-xs text-muted">Choose Next to continue. Changes are reviewed before saving; existing files are not moved.</p>
        <SettingsSaveBar v-else :dirty="browserReady && changed" :busy="busy || restarting" :error="error" :changes="changes">
          <FlowButton variant="primary" :disabled="!canContinue || !changed" @click="review">Review storage change</FlowButton>
        </SettingsSaveBar>
      </template>
    </template>
    <FlowModal v-model="grantingAccess" title="Allow 45Flow to use this folder?" :busy="grantBusy || grantJobRunning" size="lg">
      <div class="space-y-3">
        <FlowNotice v-if="grantError" tone="danger" size="sm" live>{{ grantError }}</FlowNotice>
        <FlowNotice v-if="grantJobRunning" tone="info" size="sm" live title="Updating folder permissions">
          Giving 45Flow permission to use <code class="break-all">{{ path }}</code>…
          <span v-if="grantProcessed > 0 || grantSkipped > 0">
            {{ (grantProcessed + grantSkipped).toLocaleString() }} items checked
            <template v-if="grantProcessed > 0">({{ grantProcessed.toLocaleString() }} updated)</template>.
          </span>
          Large media libraries can take a few minutes. Keep this window open while it finishes.
        </FlowNotice>
        <template v-else>
          <p class="text-sm">
            45Flow does not have permission to open or save files in <code class="break-all">{{ path }}</code> yet.
          </p>
          <FlowNotice tone="info" size="sm" title="What this will do">
            <ul class="list-disc pl-4 space-y-1">
              <li>Grant 45Flow's background service (<code>houston45</code>) read and write access to <code class="break-all">{{ path }}</code> and the files inside it.</li>
              <li>Leave existing file owners, network shares, and other users' permissions unchanged.</li>
              <li>Save a recovery log on the server so an administrator can review or undo these permission changes later.</li>
              <li v-if="accessInfo?.unsearchableParents?.length">
                Allow <code>houston45</code> to traverse parent folder(s) <code class="break-all">{{ accessInfo.unsearchableParents.join(', ') }}</code> without exposing their contents.
              </li>
            </ul>
          </FlowNotice>
          <FlowNotice v-if="accessInfo?.needsEnableAcl && accessInfo.zfs" tone="warning" size="sm" title="Folder permissions are turned off on this storage pool">
            Storage dataset <code>{{ accessInfo.zfs.dataset }}</code> currently has extra folder permissions turned off (<code>acltype=off</code>).
            Turning them on lets 45Flow access your files safely without changing existing file owners or permissions.
            <template v-if="accessInfo.zfs.affectedChildren?.length">
              Sub-datasets using the default setting will also inherit this:
              <code class="break-all">{{ accessInfo.zfs.affectedChildren.join(', ') }}</code>.
            </template>
          </FlowNotice>
          <label v-if="accessInfo?.needsEnableAcl && accessInfo.zfs" class="flex gap-2 items-start text-sm">
            <input v-model="grantZfsConfirmed" type="checkbox" class="styled-checkbox mt-0.5" :disabled="grantBusy" />
            <span>Turn on folder permissions (<code>acltype=posixacl</code>) for storage dataset <code>{{ accessInfo.zfs.dataset }}</code>.</span>
          </label>
          <FlowField :label="username ? `Password for ${username}` : 'Your server sign-in password'"
            :help="username ? `Enter the password you used to sign in as ${username} to confirm this change.` : 'Enter the password you used to sign in to this server to confirm this change.'">
            <template #default="{ id, describedBy }">
              <input :id="id" v-model="grantPassword" :aria-describedby="describedBy" type="password" autocomplete="current-password"
                :disabled="grantBusy" class="input-textlike w-full px-3 py-2" @keydown.enter.prevent="canSubmitGrant && submitGrantAccess()" />
            </template>
          </FlowField>
          <FlowField v-if="accessInfo?.mfaRequired" label="Two-step sign-in code" help="Enter the 6-digit code from your authenticator app.">
            <template #default="{ id, describedBy }">
              <input :id="id" v-model="grantMfaCode" :aria-describedby="describedBy" type="text" inputmode="numeric" autocomplete="one-time-code"
                :disabled="grantBusy" class="input-textlike w-full px-3 py-2" @keydown.enter.prevent="canSubmitGrant && submitGrantAccess()" />
            </template>
          </FlowField>
        </template>
      </div>
      <template #footer>
        <FlowButton variant="dismiss" :disabled="grantBusy || grantJobRunning" @click="grantingAccess = false">Cancel</FlowButton>
        <FlowButton v-if="!grantJobRunning" variant="primary" :disabled="!canSubmitGrant" @click="submitGrantAccess">Grant access &amp; continue</FlowButton>
      </template>
    </FlowModal>
    <FlowModal v-model="confirming" title="Change storage location?" :busy="busy" size="lg">
      <p class="text-sm mb-3">Use <code class="break-all">{{ path }}</code> as the main storage location for 45Flow? The server will restart. Existing files are not moved.</p>
      <template v-for="group in impactGroups" :key="group.label">
        <h4 class="font-semibold text-sm mt-4">{{ group.label }} ({{ group.items.length }})</h4>
        <ul class="text-sm list-disc pl-5 max-h-32 overflow-y-auto">
          <li v-for="(item, index) in group.items" :key="index" class="break-all">{{ impactLabel(item) }}</li>
        </ul>
        <p v-if="!group.items.length" class="text-sm text-muted">None.</p>
      </template>
      <label class="flex gap-2 items-start text-sm mt-4"><input v-model="acknowledged" type="checkbox" class="styled-checkbox mt-0.5" />I understand affected projects and links may become unavailable.</label>
      <template #footer>
        <FlowButton variant="dismiss" :disabled="busy" @click="confirming = false">Cancel</FlowButton>
        <FlowButton variant="primary" :disabled="busy || !acknowledged" @click="apply">Confirm storage location</FlowButton>
      </template>
    </FlowModal>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowPathIcon } from '@heroicons/vue/24/outline'
import { readSetupProgress, saveSetupProgress, type SetupStatus } from '../../composables/useSetupStatus'
import type { useApi } from '../../composables/useApi'
import { BACKGROUND_REQUEST } from '../../background-request'
import FlowButton from '../../ui/FlowButton.vue'
import FlowNotice from '../../ui/FlowNotice.vue'
import FlowModal from '../../ui/FlowModal.vue'
import FlowField from '../../ui/FlowField.vue'
import FolderPicker from '../FolderPicker.vue'
import SettingsSaveBar from '../SettingsSaveBar.vue'
import { fieldChanges } from '../../utils/settingsChanges'

type Candidate = { path: string; fstype: string; source: string; size: number | string; avail: number | string; network?: boolean; zfsDataset?: string }
type AccessInspection = {
  path: string
  accessible: boolean
  fstype?: string
  network?: boolean
  canGrant?: boolean
  needsEnableAcl?: boolean
  reason?: string
  message?: string
  mfaRequired?: boolean
  unsearchableParents?: string[]
  zfs?: { dataset: string; acltype: string; acltypeSource?: string; xattr?: string; affectedChildren?: string[] }
}
const props = defineProps<{ apiFetch: ReturnType<typeof useApi>['apiFetch']; status: SetupStatus | null; persistenceKey?: string; wizard?: boolean; username?: string }>()
const emit = defineEmits<{ refreshed: [status: SetupStatus]; restarting: [value: boolean]; 'can-continue': [value: boolean] }>()
const candidates = ref<Candidate[]>([])
const path = ref('')
const anchor = ref('')
const startPath = ref('')
const browserReady = ref(false)
const browserVersion = ref(0)
const busy = ref(false)
const error = ref('')
const restarting = ref(false)
const confirming = ref(false)
const acknowledged = ref(false)
const grantingAccess = ref(false)
const grantBusy = ref(false)
const grantJobRunning = ref(false)
const grantProcessed = ref(0)
const grantSkipped = ref(0)
const grantError = ref('')
const grantPassword = ref('')
const grantMfaCode = ref('')
const grantZfsConfirmed = ref(false)
const accessInfo = ref<AccessInspection | null>(null)
let grantPollTimer: ReturnType<typeof setTimeout> | undefined
const impact = ref<{ projects: any[]; activeLinks: any[]; transfers: any[] }>({ projects: [], activeLinks: [], transfers: [] })
const impactGroups = computed(() => [
  { label: 'Projects outside the new root', items: impact.value.projects },
  { label: 'Active links', items: impact.value.activeLinks },
  { label: 'Running transfers and processing jobs', items: impact.value.transfers },
])
const selectedCandidate = computed(() => candidates.value.find(item => item.path === anchor.value))
const selectedPath = () => '/' + path.value.replace(/^\/+|\/+$/g, '')
const changed = computed(() => !props.status?.storageRoot?.configured || selectedPath() !== (props.status.storageRoot.path || '').replace(/\/+$/, ''))
const needsAccess = computed(() => !!props.status?.storageRoot?.configured && props.status.storageRoot.writable === false)
const changes = computed(() => fieldChanges([props.status?.storageRoot?.configured ? props.status.storageRoot.path : ''], [selectedPath()], [{ label: 'Storage root' }]))
const canContinue = computed(() => browserReady.value && !!anchor.value && !busy.value && !restarting.value && !confirming.value && !grantingAccess.value)
const canSubmitGrant = computed(() =>
  !grantBusy.value
  && grantPassword.value.length > 0
  && (!accessInfo.value?.needsEnableAcl || grantZfsConfirmed.value)
  && (!accessInfo.value?.mfaRequired || grantMfaCode.value.trim().length > 0),
)
watch(canContinue, value => emit('can-continue', value), { immediate: true })
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
let attempts = 0
function formatSize(value: number | string) {
  const numeric = typeof value === 'string' && value.trim() ? Number(value) : value
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return value || 'unknown'
  return new Intl.NumberFormat(undefined, { style: 'unit', unit: 'gigabyte', maximumFractionDigits: 1 }).format(numeric / 1e9)
}
function impactLabel(item: any) { return typeof item === 'string' ? item : item.name || item.title || item.filename || item.root_dir || item.path || (item.kind ? `${item.kind} · ${item.status}` : item.id) || 'Affected item' }
async function action(work: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try { await work() } catch (e: any) { error.value = e?.message || 'Storage operation failed. Try again.' }
  finally { busy.value = false }
}
async function loadCandidates() {
  await action(async () => {
    const data = await props.apiFetch('/api/admin/storage/candidates')
    candidates.value = (data.candidates || []).sort((a: Candidate, b: Candidate) => Number(!!b.zfsDataset || b.fstype === 'zfs') - Number(!!a.zfsDataset || a.fstype === 'zfs') || a.path.localeCompare(b.path))
    if (candidates.value.some(item => item.path === anchor.value)) return
    const current = props.status?.storageRoot?.configured
      ? (props.status.storageRoot.path || '').replace(/\/+$/, '')
      : (props.status?.storageRoot?.pendingPath || '').replace(/\/+$/, '')
    const match = candidates.value.filter(item => current === item.path || current.startsWith(item.path + '/')).sort((a, b) => b.path.length - a.path.length)[0]
    const candidate = match || candidates.value[0]
    if (candidate) browse(candidate.path, match ? current : candidate.path)
    else { anchor.value = ''; path.value = ''; browserReady.value = false }
  })
}
function browse(root: string, start = root) {
  browserReady.value = false
  browserVersion.value++
  path.value = start
  anchor.value = root
  startPath.value = start
}
async function prepareContinue() {
  if (!canContinue.value) return false
  if (!changed.value && !needsAccess.value) return true
  await review()
  return false
}
defineExpose({ prepareContinue })
async function loadImpactAndConfirm() {
  const data = await props.apiFetch(`/api/admin/storage/impact?path=${encodeURIComponent(path.value)}`)
  impact.value = { projects: data.projects || [], activeLinks: data.activeLinks || [], transfers: [...(data.transfers || data.runningTransfers || []), ...(data.runningJobs || [])] }
  acknowledged.value = false
  confirming.value = true
}
async function refreshStatus() {
  const data: SetupStatus = await props.apiFetch('/api/setup/status')
  if (!disposed) emit('refreshed', data)
}
// Granting access to the folder already in use needs no storage change or restart.
async function continueAfterAccess() {
  if (changed.value) await loadImpactAndConfirm()
  else await refreshStatus()
}
async function inspectStorageAccess(): Promise<AccessInspection | null> {
  try {
    return await props.apiFetch(`/api/admin/storage/access?path=${encodeURIComponent(path.value)}`)
  } catch (e: any) {
    // Older servers do not expose /api/admin/storage/access; fall back to standard review.
    if (e?.status === 404) return null
    throw e
  }
}
async function review() {
  await action(async () => {
    path.value = selectedPath()
    const access = await inspectStorageAccess()
    if (access && access.accessible === false) {
      if (!access.canGrant) {
        error.value = access.message || '45Flow cannot grant access to this folder automatically.'
        return
      }
      accessInfo.value = access
      grantPassword.value = ''
      grantMfaCode.value = ''
      grantZfsConfirmed.value = false
      grantError.value = ''
      grantJobRunning.value = false
      grantProcessed.value = 0
      grantSkipped.value = 0
      grantingAccess.value = true
      return
    }
    await continueAfterAccess()
  })
}
async function pollGrantJob(jobId: string) {
  if (disposed || !grantJobRunning.value) return
  try {
    const data = await props.apiFetch(`/api/admin/storage/access/jobs/${encodeURIComponent(jobId)}`, { headers: BACKGROUND_REQUEST })
    if (disposed || !grantJobRunning.value) return
    grantProcessed.value = Number(data?.processed || 0)
    grantSkipped.value = Number(data?.skipped || 0)
    if (data?.status === 'completed') {
      grantJobRunning.value = false
      grantingAccess.value = false
      await action(continueAfterAccess)
      return
    }
    if (data?.status === 'failed') {
      grantJobRunning.value = false
      grantError.value = data?.error || 'Could not update folder permissions.'
      return
    }
  } catch (e: any) {
    if (disposed) return
    grantJobRunning.value = false
    grantError.value = e?.message || 'Lost contact while updating folder permissions. Try again.'
    return
  }
  grantPollTimer = setTimeout(() => { void pollGrantJob(jobId) }, 1000)
}
async function submitGrantAccess() {
  if (!canSubmitGrant.value) return
  grantBusy.value = true
  grantError.value = ''
  try {
    const result = await props.apiFetch('/api/admin/storage/access', {
      method: 'POST',
      body: JSON.stringify({
        path: path.value,
        enableZfsAcl: Boolean(accessInfo.value?.needsEnableAcl && grantZfsConfirmed.value),
        password: grantPassword.value,
        ...(accessInfo.value?.mfaRequired ? { mfaCode: grantMfaCode.value.trim() } : {}),
      }),
    })
    grantPassword.value = ''
    grantMfaCode.value = ''
    if (result?.status === 'running' && result?.jobId) {
      grantProcessed.value = Number(result.processed || 0)
      grantSkipped.value = Number(result.skipped || 0)
      grantJobRunning.value = true
      grantPollTimer = setTimeout(() => { void pollGrantJob(result.jobId) }, 1000)
      return
    }
    grantingAccess.value = false
    await action(continueAfterAccess)
  } catch (e: any) {
    grantError.value = e?.message || 'Could not grant storage access. Try again.'
  } finally {
    grantBusy.value = false
  }
}
async function apply() {
  await action(async () => {
    await props.apiFetch('/api/admin/storage/root', { method: 'POST', body: JSON.stringify({ path: path.value }) })
    if (props.persistenceKey) saveSetupProgress(props.persistenceKey, { restartPath: path.value })
    if (disposed) return
    confirming.value = false
    restarting.value = true
    emit('restarting', true)
    attempts = 0
    timer = setTimeout(checkRestart, 2500)
  })
}
async function checkRestart(background = true) {
  if (disposed || busy.value) return
  if (!background) { attempts = 0; error.value = '' }
  if (timer) clearTimeout(timer)
  busy.value = true
  try {
    const data: SetupStatus = await props.apiFetch('/api/setup/status', background ? { headers: BACKGROUND_REQUEST } : undefined)
    if (disposed) return
    if (data.storageRoot?.configured && data.storageRoot.path.replace(/\/+$/, '') === path.value.replace(/\/+$/, '')) {
      restarting.value = false
      if (props.persistenceKey) saveSetupProgress(props.persistenceKey, {})
      error.value = ''
      emit('refreshed', data)
      emit('restarting', false)
      return
    }
  } catch { /* The restart temporarily disconnects the session. */ }
  finally { busy.value = false }
  if (++attempts < 60 && !disposed) timer = setTimeout(checkRestart, 2500)
  else error.value = 'The server has not confirmed the storage change. Check the server connection, then choose Check again.'
}
onMounted(() => {
  const pending = props.persistenceKey ? readSetupProgress(props.persistenceKey).restartPath : ''
  if (pending) {
    path.value = pending
    restarting.value = true
    emit('restarting', true)
    void checkRestart()
  } else void loadCandidates()
})
onBeforeUnmount(() => { disposed = true; if (timer) clearTimeout(timer); if (grantPollTimer) clearTimeout(grantPollTimer) })
</script>

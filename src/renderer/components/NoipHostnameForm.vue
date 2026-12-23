<template>
  <div data-testid="noip-hostname-form">
    <FlowNotice v-if="noipLoadError" tone="danger" size="sm" class="mb-2">{{ noipLoadError }}</FlowNotice>
    <FlowNotice v-else-if="noip && !noip.entitled" tone="info" size="sm" data-testid="noip-upgrade">
      This server needs a 45Flow update before it can set up No-IP. Until then, use your own domain, or create and
      update a No-IP hostname on noip.com yourself.
    </FlowNotice>
    <FlowNotice v-else-if="noipAdminOnly" tone="info" size="sm">Ask an admin to set up No-IP for this server.</FlowNotice>
    <template v-else-if="noip">
      <p class="text-xs text-muted mb-2">
        Create a free hostname at <span class="font-mono">noip.com</span> (for example
        <span class="font-mono">yourstudio.ddns.net</span>), then enter it with your No-IP sign-in. 45Flow keeps it
        pointed at this server whenever your internet address changes. Free No-IP hostnames must be confirmed on
        noip.com every 30 days; No-IP emails you a reminder.
      </p>
      <div class="grid gap-2 sm:grid-cols-2">
        <FlowField label="No-IP hostname">
          <template #default="{ id }">
            <input :id="id" v-model.trim="form.hostname" type="text" placeholder="yourstudio.ddns.net" autocomplete="off"
              class="input-textlike border border-default px-2 py-1 rounded text-sm w-full" :disabled="saving || disabled" />
          </template>
        </FlowField>
        <FlowField label="No-IP username or email">
          <template #default="{ id }">
            <input :id="id" v-model.trim="form.username" type="text" autocomplete="off"
              :placeholder="noip.hasCredentials ? 'Saved — type to replace' : ''"
              class="input-textlike border border-default px-2 py-1 rounded text-sm w-full" :disabled="saving || disabled" />
          </template>
        </FlowField>
        <FlowField label="No-IP password">
          <template #default="{ id }">
            <input :id="id" v-model="form.password" type="password" autocomplete="new-password"
              :placeholder="noip.hasCredentials ? 'Saved — type to replace' : ''"
              class="input-textlike border border-default px-2 py-1 rounded text-sm w-full" :disabled="saving || disabled" />
          </template>
        </FlowField>
        <label class="inline-flex items-center gap-2 text-sm self-end pb-1">
          <FlowSwitch v-model="form.enabled" :disabled="saving || disabled" label="Keep the hostname updated" />
          Keep it updated
        </label>
      </div>
      <FlowNotice v-if="noipError" tone="danger" size="sm" live class="mt-2">{{ noipError }}</FlowNotice>
      <div class="flex flex-wrap items-center gap-2 mt-2">
        <FlowButton size="sm" variant="primary" :loading="saving" loading-text="Saving…" :disabled="!canSaveNoip" @click="saveNoip">
          Save No-IP
        </FlowButton>
        <FlowButton v-if="noip.hostname && noip.hasCredentials" size="sm" :loading="updating" loading-text="Updating…"
          :disabled="saving || updating || disabled" @click="updateNow">Update now</FlowButton>
        <FlowButton v-if="noip.hasCredentials" size="sm" variant="ghost" :disabled="saving || disabled" @click="removeNoip">Remove</FlowButton>
      </div>
      <p v-if="noipStatusLine" class="text-xs mt-2" :class="noipStatusTone" role="status" data-testid="noip-status">{{ noipStatusLine }}</p>
    </template>
    <p v-else class="text-xs text-muted" role="status">Checking No-IP…</p>
  </div>
</template>

<script setup lang="ts">
// No-IP hostname form (Free and Pro). Shared by Settings and the first-run wizard.
// Older servers still report entitled: false and answer premium_required; the form explains that.
import { computed, reactive, ref, watch } from 'vue'
import FlowButton from '../ui/FlowButton.vue'
import FlowField from '../ui/FlowField.vue'
import FlowNotice from '../ui/FlowNotice.vue'
import FlowSwitch from '../ui/FlowSwitch.vue'
import { useApi } from '../composables/useApi'
import { noipSkipText, noipStatusView, type NoipStatus } from '../utils/noipStatus'
import { fieldChanges, onOff, type SettingsChange } from '../utils/settingsChanges'

const props = defineProps<{ connectionId?: string; disabled?: boolean }>()
const emit = defineEmits<{
  (e: 'status', status: NoipStatus | null): void
  (e: 'busy', value: boolean): void
  (e: 'dirty', value: boolean): void
  (e: 'changes', value: SettingsChange[]): void
}>()

const { apiFetch } = useApi(props.connectionId)

const noip = ref<NoipStatus | null>(null)
const noipLoadError = ref('')
const noipAdminOnly = ref(false)
const noipError = ref('')
const saving = ref(false)
const updating = ref(false)
const form = reactive({ hostname: '', username: '', password: '', enabled: true })
const savedForm = ref('')
const snapshot = () => JSON.stringify([form.hostname, form.username, form.password, form.enabled])
watch(() => saving.value || updating.value, value => emit('busy', value))
const formDirty = computed(() => savedForm.value !== '' && snapshot() !== savedForm.value)
watch(formDirty, value => emit('dirty', value))
const changes = computed<SettingsChange[]>(() => {
  if (!formDirty.value) return []
  const [hostname, , , enabled] = JSON.parse(savedForm.value)
  return [
    ...fieldChanges([hostname, enabled], [form.hostname, form.enabled],
      [{ label: 'No-IP hostname' }, { label: 'Keep it updated', format: onOff }]),
    ...(form.username || form.password ? [{ label: 'New No-IP sign-in entered', to: form.username || 'Password only' }] : []),
  ]
})
watch(changes, value => emit('changes', value))

const canSaveNoip = computed(() => {
  if (saving.value || props.disabled || !form.hostname || !formDirty.value) return false
  const credsGiven = !!form.username || !!form.password
  if (credsGiven) return !!form.username && !!form.password
  return !!noip.value?.hasCredentials
})

const noipStatusView_ = computed(() => (noip.value ? noipStatusView(noip.value) : null))
const noipStatusLine = computed(() => noipStatusView_.value?.text || '')
const noipStatusTone = computed(() => ({
  success: 'text-flow-success', warning: 'text-flow-warning', danger: 'text-flow-danger', muted: 'text-muted',
}[noipStatusView_.value?.tone || 'muted']))

function setStatus(s: NoipStatus | null) {
  noip.value = s
  emit('status', s)
}

function applyStatus(s: NoipStatus) {
  form.hostname = s.hostname || form.hostname
  form.enabled = s.hostname ? s.enabled : true
  form.username = ''
  form.password = ''
  savedForm.value = snapshot()
  setStatus(s)
}

async function loadNoip() {
  noipLoadError.value = ''
  try {
    applyStatus(await apiFetch('/api/admin/noip'))
  } catch (e: any) {
    if (e?.status === 403) { noipAdminOnly.value = true; setStatus(null); return }
    if (e?.status === 404) { noipLoadError.value = 'This server is too old for No-IP setup. Update 45Flow on the server.'; return }
    noipLoadError.value = e?.message ? `Couldn't check No-IP: ${e.message}` : "Couldn't check No-IP."
  }
}

async function saveNoip() {
  saving.value = true
  noipError.value = ''
  try {
    const body: Record<string, unknown> = { hostname: form.hostname, enabled: form.enabled }
    if (form.username || form.password) Object.assign(body, { username: form.username, password: form.password })
    // The server tries a new sign-in or hostname with No-IP and saves nothing if it fails.
    const saved = await apiFetch('/api/admin/noip', { method: 'PUT', body: JSON.stringify(body), retry: 0, exposeServerMessage: true })
    applyStatus(saved)
    if (!saved?.verified && form.enabled && noip.value?.hasCredentials) await updateNow()
  } catch (e: any) {
    noipError.value = e?.code === 'premium_required' ? 'This server needs a 45Flow update before it can set up No-IP.' : (e?.message || "Couldn't save No-IP.")
  } finally {
    saving.value = false
  }
}

async function updateNow() {
  updating.value = true
  noipError.value = ''
  try {
    const data = await apiFetch('/api/admin/noip/update', { method: 'POST', body: '{}', retry: 0 })
    if (noip.value && data?.state) setStatus({ ...noip.value, state: data.state })
    if (data?.sent === false && data.reason) noipError.value = noipSkipText(data.reason)
  } catch (e: any) {
    noipError.value = e?.message || "Couldn't reach No-IP."
  } finally {
    updating.value = false
  }
}

async function removeNoip() {
  saving.value = true
  noipError.value = ''
  try {
    applyStatus(await apiFetch('/api/admin/noip', { method: 'DELETE', retry: 0 }))
    form.hostname = ''
    savedForm.value = snapshot()
  } catch (e: any) {
    noipError.value = e?.message || "Couldn't remove No-IP."
  } finally {
    saving.value = false
  }
}

void loadNoip()
defineExpose({ reload: () => { void loadNoip() } })
</script>

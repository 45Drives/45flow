<template>
  <section class="space-y-3" aria-label="Sharing diagnostics">
    <h4 class="text-sm font-semibold">Diagnostics &amp; repairs</h4>
    <p v-if="loading" class="text-sm text-muted" role="status">Loading server diagnostics…</p>
    <FlowNotice v-if="error" tone="danger" size="sm" live>{{ error }}</FlowNotice>
    <dl v-if="status" class="flow-group text-sm">
      <div class="flex flex-wrap justify-between gap-2 py-2"><dt>Web routing</dt><dd>{{ routingLabel }}</dd></div>
      <div class="flex flex-wrap justify-between gap-2 py-2"><dt>Firewall</dt><dd>{{ firewallLabel }}</dd></div>
      <div v-if="status.bootstrap?.timestamp" class="flex flex-wrap justify-between gap-2 py-2">
        <dt>Last server setup</dt><dd>{{ new Date(status.bootstrap.timestamp).toLocaleString() }}</dd>
      </div>
    </dl>
    <div class="flex flex-wrap gap-2">
      <FlowButton size="sm" :disabled="busy || disabled" @click="run('check')">Run diagnostics</FlowButton>
      <FlowButton size="sm" :disabled="busy || disabled" @click="run('repair')">Repair internet sharing</FlowButton>
      <FlowButton size="sm" :disabled="busy || disabled" @click="confirm = 'regenerate-self-signed'">Regenerate local certificate</FlowButton>
      <FlowButton v-if="hasTrustedCertificate" variant="danger" size="sm" :disabled="busy || disabled" @click="confirm = 'revert'">
        Remove trusted certificate
      </FlowButton>
    </div>
    <p v-if="busy" class="text-sm text-muted" role="status">Working on server diagnostics…</p>
    <FlowNotice v-if="result" :tone="result.ok ? 'success' : 'warning'" size="sm" live>
      <p>{{ result.message }}</p>
      <ul v-if="result.messages.length" class="mt-2 list-disc pl-4 space-y-1">
        <li v-for="(message, index) in result.messages" :key="index">{{ message }}</li>
      </ul>
    </FlowNotice>
    <details v-if="status" class="text-xs">
      <summary class="cursor-pointer">Technical details</summary>
      <dl class="mt-2 space-y-2 break-all">
        <div><dt class="font-medium">Web server configuration</dt><dd class="font-mono">{{ status.nginx?.configPath || 'Not reported' }}</dd></div>
        <div><dt class="font-medium">Certificate file</dt><dd class="font-mono">{{ certificatePath }}</dd></div>
        <div><dt class="font-medium">App target</dt><dd class="font-mono">{{ status.bootstrap?.app?.target || 'Not reported' }}</dd></div>
        <div><dt class="font-medium">Service</dt><dd class="font-mono">{{ status.bootstrap?.app?.service || 'Not reported' }}</dd></div>
        <div><dt class="font-medium">Firewall tool</dt><dd>{{ status.firewall?.tool || 'Not reported' }}</dd></div>
        <div><dt class="font-medium">Firewall ports</dt><dd>{{ status.bootstrap?.firewall?.ports || 'Not reported' }}</dd></div>
      </dl>
      <ul v-if="status.bootstrap?.nginx?.warnings?.length" class="mt-2 list-disc pl-4">
        <li v-for="(warning, index) in status.bootstrap.nginx.warnings" :key="index">{{ warning }}</li>
      </ul>
    </details>
    <ConfirmDeleteModal :model-value="!!confirm" :title="confirm === 'revert' ? 'Remove the trusted certificate?' : 'Regenerate the local certificate?'"
      :confirm-text="confirm === 'revert' ? 'Remove certificate' : 'Regenerate certificate'" :busy="busy" :danger="true"
      @update:model-value="confirm = null" @confirm="runConfirmed">
      <p v-if="confirm === 'revert'">This switches the server back to a self-signed certificate. New internet links may be blocked, and browsers may show security warnings.</p>
      <p v-else>This replaces the local self-signed certificate. Connected clients may need to verify the server again.</p>
    </ConfirmDeleteModal>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useApi } from '../composables/useApi'
import FlowButton from '../ui/FlowButton.vue'
import FlowNotice from '../ui/FlowNotice.vue'
import ConfirmDeleteModal from './modals/ConfirmDeleteModal.vue'

interface Diagnostics {
  nginx?: { installed: boolean; running: boolean; configValid: boolean; configPath?: string }
  firewall?: { managed: boolean; httpOpen: boolean; httpsOpen: boolean; tool?: string }
  certificate?: { mode: string; domain?: string }
  bootstrap?: { timestamp?: string; app?: { target?: string; service?: string }; firewall?: { ports?: string }; nginx?: { warnings?: string[] } }
}
interface OperationResult {
  ok?: boolean
  message?: string
  issues?: { message: string }[]
  actions?: { message: string }[]
}
type Operation = 'check' | 'repair' | 'regenerate-self-signed' | 'revert'
const props = defineProps<{ connectionId?: string; disabled?: boolean; hasTrustedCertificate?: boolean }>()
const emit = defineEmits<{ busy: [value: boolean]; changed: [] }>()
const { apiFetch } = useApi(props.connectionId)
const status = ref<Diagnostics | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const confirm = ref<Operation | null>(null)
const result = ref<{ ok: boolean; message: string; messages: string[] } | null>(null)
watch(busy, value => emit('busy', value), { flush: 'sync' })
const routingLabel = computed(() => {
  const value = status.value?.nginx
  return !value ? 'Not checked' : !value.installed ? 'Not installed' : !value.running ? 'Not running'
    : value.configValid ? 'Configured' : 'Needs repair'
})
const firewallLabel = computed(() => {
  const value = status.value?.firewall
  return !value ? 'Not checked' : !value.managed ? 'Not managed by 45Flow'
    : value.httpOpen && value.httpsOpen ? 'Web sharing allowed' : 'Needs attention'
})
const certificatePath = computed(() => status.value?.certificate?.mode === 'letsencrypt' && status.value.certificate.domain
  ? `/etc/letsencrypt/live/${status.value.certificate.domain}/fullchain.pem` : '/etc/ssl/selfsigned/houston.crt')

async function load() {
  loading.value = true
  try { status.value = await apiFetch('/api/settings/public-sharing/status', { timeoutMs: 15_000, retry: 0 }) }
  catch (e: unknown) { error.value = e instanceof Error ? e.message : 'Could not load diagnostics. Try running diagnostics again.' }
  finally { loading.value = false }
}
async function run(operation: Operation) {
  if (busy.value || props.disabled) return
  busy.value = true
  error.value = ''
  result.value = null
  try {
    const url = operation === 'revert' ? '/api/settings/letsencrypt/revert' : `/api/settings/public-sharing/${operation}`
    const data: OperationResult = await apiFetch(url, { method: 'POST', timeoutMs: 60_000, retry: 0 })
    result.value = {
      ok: data.ok === true,
      message: data.message || (data.ok ? 'Server operation completed.' : 'The server reported issues. Review the details below.'),
      messages: [...(data.issues || []), ...(data.actions || [])].map(item => item.message),
    }
    confirm.value = null
    await load()
    emit('changed')
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'The server operation failed. Check the connection and try again.'
  } finally { busy.value = false }
}
function runConfirmed() { if (confirm.value) void run(confirm.value) }
void load()
</script>

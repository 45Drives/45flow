<template>
  <section ref="root" class="space-y-4" data-testid="share-setup">
    <FlowNotice :tone="readiness?.ready ? 'success' : savedHost ? 'warning' : 'info'" size="sm"
      :title="readiness?.ready ? 'Internet sharing is ready' : savedHost ? 'Internet sharing needs attention' : 'Local network sharing is available'"
      data-testid="sharing-summary">
      <p v-if="readiness?.ready" class="break-all font-mono text-xs">{{ readiness.base || savedBase }}</p>
      <p v-else-if="savedIsIp" data-testid="raw-ip-warning">
        Share links use the IP address <span class="font-mono">{{ savedHost }}</span>. Internet links need a
        domain name, so choose an option below.
      </p>
      <p v-else-if="savedHost">{{ describeInPanel(readiness?.reason) }}</p>
      <p v-else>Set up an internet address below to share with people outside your network.</p>
      <template #actions>
        <FlowButton size="sm" :disabled="busy || checking" :loading="checking" @click="checkConnection">Check connection</FlowButton>
      </template>
    </FlowNotice>
    <p v-if="wizard" class="text-sm text-muted">
      How should people outside your office open share links? You can skip this and set it up later in
      Settings → Internet sharing.
    </p>
    <FlowNotice v-if="disabled" tone="info" size="sm">Save or discard your advanced changes before continuing setup.</FlowNotice>

    <details class="sharing-step" :open="openStep === 'address'" data-step="address">
      <summary @click.prevent="toggleStep('address')">
        <span>1. Choose your address</span>
        <span class="sharing-step-reading">{{ hostname || modeReading }}</span>
        <ChevronDownIcon class="sharing-step-caret" aria-hidden="true" />
      </summary>
    <div class="sharing-step-body">
    <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How people reach share links">
      <label v-for="opt in OPTIONS" :key="opt.id" :class="optionClass(opt.id)" :data-testid="`share-option-${opt.id}`">
        <input type="radio" :name="`share-setup-mode-${instanceId}`" :value="opt.id" :checked="mode === opt.id" :disabled="busy"
          class="mt-1" @change="choose(opt.id)" />
        <span class="min-w-0">
          <span class="flex items-center gap-2 text-sm font-semibold">
            {{ opt.title }}
          </span>
          <span class="block text-xs text-muted">{{ opt.blurb }}</span>
        </span>
      </label>
    </div>

    <!-- Office network only -->
    <FlowNotice v-if="mode === 'lan'" tone="info" size="sm" data-testid="share-lan">
      Local Network links work for people on your network or VPN. Nothing else to set up.
      <template v-if="wizard"> Click Next.</template>
      <template v-if="savedHost && !savedIsIp">
        Internet links keep using <span class="font-mono">{{ savedHost }}</span>.
      </template>
    </FlowNotice>

    <div v-if="mode === 'domain' || mode === 'noip'" class="space-y-3" data-testid="share-direct">
      <FlowField v-if="mode === 'domain'" label="Your domain name" :error="inputProblem(domainInput)"
        help="A name you own, such as share.yourcompany.com. You add it where you bought the domain.">
        <template #default="{ id, describedBy }">
          <input :id="id" v-model.trim="domainInput" type="text" placeholder="share.yourcompany.com" autocomplete="off"
            spellcheck="false" :aria-describedby="describedBy" :disabled="busy"
            class="input-textlike w-full max-w-md rounded border border-default px-3 py-2 text-sm" data-testid="domain-input" />
        </template>
      </FlowField>

      <NoipHostnameForm v-show="mode === 'noip'" :connection-id="connectionId" :disabled="busy"
        @status="onNoipStatus" @busy="noipBusy = $event" @dirty="noipDirty = $event" @changes="noipChanges = $event" />
    </div>
    <FlowField v-if="mode === 'gateway'" label="Gateway domain name" :error="inputProblem(gatewayInput)"
      help="The name recipients will see, such as share.yourcompany.com.">
      <template #default="{ id, describedBy }">
        <input :id="id" v-model.trim="gatewayInput" type="text" placeholder="share.yourcompany.com" autocomplete="off"
          spellcheck="false" :aria-describedby="describedBy" :disabled="busy"
          class="input-textlike w-full max-w-md rounded border border-default px-3 py-2 text-sm" data-testid="gateway-input" />
      </template>
    </FlowField>
    <FlowButton v-if="mode !== 'lan'" size="sm" :disabled="!hostname || busy || noipDirty" @click="openStep = 'connection'">
      Continue to connection
    </FlowButton>
    </div>
    </details>

    <details v-if="mode !== 'lan'" class="sharing-step" :open="openStep === 'connection'" data-step="connection">
      <summary @click.prevent="toggleStep('connection')">
        <span>2. Check the connection</span>
        <span class="sharing-step-reading">{{ connectionReading }}</span>
        <ChevronDownIcon class="sharing-step-caret" aria-hidden="true" />
      </summary>
      <div class="sharing-step-body">
      <p v-if="!hostname" class="text-sm text-muted">Choose an address in step 1 first.</p>
      <template v-else-if="mode === 'domain' || mode === 'noip'">
        <div class="space-y-2 text-sm" data-testid="direct-instructions">
          <p v-if="mode === 'domain'">
            <b>1. Point the name at this server.</b> At your domain provider, add this record:
          </p>
          <div v-if="mode === 'domain'" class="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span class="rounded border border-default px-2 py-1">A</span>
            <span class="rounded border border-default px-2 py-1">{{ hostname }}</span>
            <span class="rounded border border-default px-2 py-1">{{ publicIp || "this server's public IP" }}</span>
            <FlowButton v-if="publicIp" size="xs" variant="ghost" @click="copy(publicIp, 'ip')">
              {{ copied === 'ip' ? 'Copied' : 'Copy IP' }}
            </FlowButton>
          </div>
          <p>
            <b>{{ mode === 'domain' ? '2.' : '1.' }} Open your router.</b> Forward TCP ports <b>80</b> and
            <b>{{ httpsPort }}</b> to <span class="font-mono">{{ localIp || 'this server' }}</span>. Port 80 is only used
            to get the free certificate.
          </p>
        </div>

        <CheckList :checks="connectionChecks" :checking="checking" :unavailable="preflightUnavailable" />
        <div class="flex flex-wrap gap-2">
          <FlowButton :disabled="busy || checking" :loading="activity === 'probe'" loading-text="Checking…"
            data-testid="check-again" @click="runPreflight(true)">
            Check again
          </FlowButton>
          <FlowButton :disabled="busy || !hostname" @click="openStep = 'https'">Continue to HTTPS</FlowButton>
        </div>
      </template>

    <!-- Gateway / reverse proxy -->
    <div v-if="mode === 'gateway'" class="space-y-3" data-testid="share-gateway">
      <p class="text-sm text-muted">
        Recipients connect to a small server you rent (a VPS). It passes share traffic to this server through an
        encrypted tunnel, so your office IP never appears and your router needs no open ports. It takes some Linux
        work; the steps below give you every command, ready to copy.
      </p>

      <details class="rounded-lg border border-default p-3 text-sm" data-testid="gateway-steps">
        <summary class="cursor-pointer font-medium">Show the setup steps and commands</summary>
        <p class="mt-2 text-xs text-muted">
          Run each command as root. The full walkthrough, including the tunnel and firewall settings, is in the
          <a :href="GATEWAY_GUIDE_URL" target="_blank" rel="noopener noreferrer" class="underline"
            data-testid="gateway-guide-link">share gateway guide<span class="sr-only"> (opens in a new tab)</span></a>.
        </p>
        <ol class="mt-2 list-decimal space-y-3 pl-5">
          <li>Rent a small Linux VPS with a public IP and install nginx, certbot and WireGuard on it. Only use a VPS you
            control, because it decrypts share traffic.</li>
          <li>At your domain provider, point <span class="font-mono">{{ gatewayHostLabel }}</span> (A record) at the
            <b>VPS's</b> IP address, not your office.</li>
          <li>Connect the VPS and this server with WireGuard, using the tunnel addresses in the guide. This server dials
            out, so open only UDP 51820 on the VPS. Then lock the tunnel down to HTTPS as the guide shows.</li>
          <li>On the <b>VPS</b>, get a free certificate for the gateway name:
            <CopyBlock :text="gatewayCertCommand" :copied="copied === 'gw-cert'" data-testid="gateway-cert-command"
              @copy="copy(gatewayCertCommand, 'gw-cert')" />
          </li>
          <li>On <b>this server</b>, create the gateway's nginx config and copy it, with this server's public
            certificate (never its private key), to the VPS:
            <CopyBlock :text="gatewayRenderCommand" :copied="copied === 'gw-render'" data-testid="gateway-render-command"
              @copy="copy(gatewayRenderCommand, 'gw-render')" />
          </li>
          <li>On the <b>VPS</b>, check and load the config:
            <CopyBlock :text="gatewayReloadCommand" :copied="copied === 'gw-reload'"
              @copy="copy(gatewayReloadCommand, 'gw-reload')" />
          </li>
          <li>On <b>this server</b>, record the gateway so activity shows each recipient's real address:
            <CopyBlock :text="dropInCommand" :copied="copied === 'dropin'" @copy="copy(dropInCommand, 'dropin')" />
          </li>
          <li>If your router forwards port 443 to this server, remove that forward.</li>
        </ol>
        <p class="mt-2 text-xs text-muted">
          Don't get a certificate on this server for this name. The certificate lives on the VPS.
        </p>
      </details>

      <CheckList :checks="checks" :checking="checking" :unavailable="preflightUnavailable" />

      <div class="flex flex-wrap gap-2">
        <FlowButton :disabled="!gatewayHost || busy" :loading="activity === 'probe'" loading-text="Checking…"
          data-testid="check-gateway" @click="runPreflight(true)">
          Check gateway
        </FlowButton>
        <FlowButton variant="primary" :disabled="!canUseGateway" :loading="activity === 'finish'" loading-text="Saving…"
          data-testid="finish-gateway" @click="finishGateway">
          Use this gateway
        </FlowButton>
      </div>
    </div>
        </div>
      </details>

      <details v-if="mode === 'domain' || mode === 'noip'" class="sharing-step" :open="openStep === 'https'" data-step="https">
        <summary @click.prevent="toggleStep('https')">
          <span>3. Secure and enable sharing</span>
          <span class="sharing-step-reading">{{ httpsReading }}</span>
          <ChevronDownIcon class="sharing-step-caret" aria-hidden="true" />
        </summary>
        <div class="sharing-step-body">
          <p v-if="!hostname" class="text-sm text-muted">Choose an address in step 1 first.</p>
          <template v-else>
            <p class="text-sm text-muted">
              {{ certAlreadyTrusted ? 'A trusted certificate is already installed for this address.' : "45Flow gets a free Let's Encrypt certificate, then saves this address for internet links." }}
            </p>
            <dl v-if="certificate?.certDomain === hostname && certificate?.certExpiry" class="text-sm space-y-1">
              <div class="flex flex-wrap justify-between gap-2"><dt>Certificate expires</dt><dd>{{ formatExpiry(certificate.certExpiry) }}</dd></div>
              <div class="flex flex-wrap justify-between gap-2"><dt>Automatic renewal</dt><dd>{{ certificate.renewalTimerActive ? 'Active' : 'Not active' }}</dd></div>
            </dl>
            <FlowField v-if="!certAlreadyTrusted" label="Contact email" help="Let's Encrypt sends certificate expiry notices here.">
              <template #default="{ id, describedBy }">
                <input :id="id" v-model.trim="email" type="email" autocomplete="email" placeholder="you@yourcompany.com"
                  :aria-describedby="describedBy" :disabled="busy"
                  class="input-textlike w-full max-w-md rounded border border-default px-3 py-2 text-sm" data-testid="email-input" />
              </template>
            </FlowField>
            <CheckList :checks="checks.filter(c => c.id === 'certificate')" :checking="checking" :unavailable="false" />
            <FlowButton variant="primary" :disabled="!canFinishDirect" :loading="activity === 'finish'"
              loading-text="Setting up…" data-testid="finish-direct" @click="finishDirect">Finish setup</FlowButton>
            <p v-if="!canFinishDirect && !busy && finishHint" class="text-xs text-muted" data-testid="finish-hint">{{ finishHint }}</p>
          </template>
        </div>
      </details>

    <p v-if="progress" class="flex items-center gap-2 text-sm text-muted" role="status" aria-live="polite">
      <ArrowPathIcon class="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      {{ progress }}
    </p>
    <FlowNotice v-if="error" tone="danger" size="sm" live data-testid="share-error">{{ error }}</FlowNotice>
    <FlowNotice v-if="done" tone="success" size="sm" live data-testid="share-done">{{ done }}</FlowNotice>
    <FlowNotice v-if="notReady" tone="warning" size="sm" live data-testid="share-not-ready">{{ notReady }}</FlowNotice>
    <details class="sharing-step" :open="openStep === 'advanced'" data-step="advanced">
      <summary @click.prevent="toggleStep('advanced')">
        <span>Advanced</span>
        <span class="sharing-step-reading">Local network, ports &amp; repairs</span>
        <ChevronDownIcon class="sharing-step-caret" aria-hidden="true" />
      </summary>
      <div class="sharing-step-body">
        <slot name="advanced" />
        <SharingDiagnostics v-if="openStep === 'advanced'" :connection-id="connectionId" :disabled="busy"
          :has-trusted-certificate="certificate?.certMode === 'letsencrypt'"
          @busy="diagnosticsBusy = $event" @changed="refreshAfterRepair" />
      </div>
    </details>
    <UnsavedChangesDialog :prompt="leavePrompt" @answer="answerLeave" />
  </section>
</template>

<script setup lang="ts">
// First-run "Sharing settings": a guided choice between LAN-only sharing,
// the admin's own domain, a No-IP hostname, or a share-only gateway.
// The server runs the checks (preflight), gets the certificate and stays
// authoritative on readiness; this panel turns the steps into plain words.
import { computed, defineComponent, h, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ArrowPathIcon, ChevronDownIcon } from '@heroicons/vue/24/outline'
import { useApi } from '../../composables/useApi'
import type { SetupStatus } from '../../composables/useSetupStatus'
import { useExternalAddressReadiness, describeExternalAddressNotReady, type ExternalAddressReadiness } from '../../composables/useExternalAddressReadiness'
import { useSettingsChanges, useSettingsForms } from '../../composables/useSettingsForms'
import { useDiscardPrompt } from '../../composables/useDiscardPrompt'
import type { SettingsChange } from '../../utils/settingsChanges'
import type { NoipStatus } from '../../utils/noipStatus'
import FlowButton from '../../ui/FlowButton.vue'
import FlowChip from '../../ui/FlowChip.vue'
import FlowField from '../../ui/FlowField.vue'
import FlowNotice from '../../ui/FlowNotice.vue'
import NoipHostnameForm from '../NoipHostnameForm.vue'
import SharingDiagnostics from '../SharingDiagnostics.vue'
import UnsavedChangesDialog from '../modals/UnsavedChangesDialog.vue'

type Mode = 'lan' | 'domain' | 'noip' | 'gateway'
type CheckState = 'ok' | 'fail' | 'warn' | 'unknown' | 'pending'
type Check = { id: string; state: CheckState; label: string; message: string }
type Preflight = { ready: boolean; publicIp?: string | null; localIp?: string | null; checks: Check[] }

const OPTIONS: { id: Mode; title: string; blurb: string }[] = [
  { id: 'lan', title: 'Only on my network', blurb: 'Simplest. Links work inside your office only.' },
  { id: 'domain', title: 'My own domain', blurb: 'Use a name you own, such as share.yourcompany.com.' },
  { id: 'noip', title: 'Free hostname (No-IP)', blurb: 'No domain? Get a free name such as yourstudio.ddns.net.' },
  { id: 'gateway', title: 'Hide my office IP', blurb: 'Advanced. Route links through a gateway server you rent.' },
]

const CHIP: Record<CheckState, { tone: 'success' | 'danger' | 'warning' | 'muted' | 'info'; text: string }> = {
  ok: { tone: 'success', text: 'Done' },
  fail: { tone: 'danger', text: 'Needs action' },
  warn: { tone: 'warning', text: 'Check' },
  unknown: { tone: 'muted', text: 'Not checked' },
  pending: { tone: 'info', text: 'Next' },
}

const CheckList = defineComponent({
  props: { checks: { type: Array as () => Check[], required: true }, checking: Boolean, unavailable: Boolean },
  setup(p) {
    return () => {
      if (p.unavailable) {
        return h('p', { class: 'text-xs text-muted' }, "This server can't run setup checks. Update 45Flow on the server, or continue anyway.")
      }
      if (!p.checks.length) {
        return p.checking ? h('p', { class: 'text-xs text-muted', role: 'status' }, 'Checking…') : null
      }
      return h('ul', { class: 'flow-group text-sm', 'aria-live': 'polite', 'data-testid': 'share-checks' }, p.checks.map((c) =>
        h('li', { key: c.id, class: 'py-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 items-start', 'data-check': c.id, 'data-state': c.state }, [
          h('div', { class: 'min-w-0' }, [
            h('p', { class: 'font-medium text-default' }, c.label),
            h('p', { class: 'text-xs text-muted mt-0.5' }, c.message),
          ]),
          h(FlowChip, { size: 'sm', tone: CHIP[c.state]?.tone || 'muted', dot: true }, () => CHIP[c.state]?.text || c.state),
        ])))
    }
  },
})

const CopyBlock = defineComponent({
  props: { text: { type: String, required: true }, copied: Boolean },
  emits: ['copy'],
  setup(p, { emit }) {
    return () => h('div', { class: 'mt-1 flex items-start gap-2' }, [
      h('pre', { class: 'min-w-0 flex-1 overflow-x-auto rounded border border-default p-2 font-mono text-xs' }, p.text),
      h(FlowButton, { size: 'xs', variant: 'ghost', onClick: () => emit('copy') }, () => (p.copied ? 'Copied' : 'Copy')),
    ])
  },
})

const props = defineProps<{ status: SetupStatus; connectionId?: string; wizard?: boolean; disabled?: boolean; initialStep?: string }>()
const emit = defineEmits<{ refreshed: [status: SetupStatus]; busy: [value: boolean] }>()
const { apiFetch } = useApi(props.connectionId)
const { checkExternalAddressReady } = useExternalAddressReadiness()
const instanceId = useId()
type Step = 'address' | 'connection' | 'https' | 'advanced'

const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/
const POLL_MS = 8000

function hostOf(base?: string | null) {
  if (!base) return ''
  try { return new URL(base.includes('://') ? base : `https://${base}`).hostname.toLowerCase() } catch { return '' }
}
function cleanHost(value: string) {
  const v = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '')
  return HOST_RE.test(v) ? v : ''
}

const savedBase = ref(props.status.shareAddress?.externalBase || '')
const savedHost = computed(() => hostOf(savedBase.value))
const savedIsIp = computed(() => IPV4_RE.test(savedHost.value) || savedHost.value.includes(':') || savedHost.value.startsWith('['))
const httpsPort = computed(() => props.status.shareAddress?.httpsPort || 443)
const readiness = ref<ExternalAddressReadiness | null>(null)

const mode = ref<Mode>(props.initialStep === 'https' ? 'domain'
  : savedHost.value && !savedIsIp.value ? 'domain' : 'lan')
const modeReading = computed(() => OPTIONS.find(option => option.id === mode.value)?.title || 'Choose an address')
const openStep = ref<Step | null>(props.initialStep === 'https' ? 'https'
  : mode.value === 'domain' ? 'connection' : 'address')
const manualStep = ref(!!props.initialStep)
function toggleStep(step: Step) {
  manualStep.value = true
  openStep.value = openStep.value === step ? null : step
}
const userChose = ref(false)
const root = ref<HTMLElement | null>(null)
const domainInput = ref(savedHost.value && !savedIsIp.value ? savedHost.value : '')
const gatewayInput = ref('')
const noipHost = ref('')
const email = ref('')
type CertificateStatus = { certMode: string; certDomain?: string; certEmail?: string; certExpiry?: string; renewalTimerActive?: boolean }
const certificate = ref<CertificateStatus | null>(null)
const noipBusy = ref(false)
const noipDirty = ref(false)
const noipChanges = ref<SettingsChange[]>([])
const diagnosticsBusy = ref(false)

const checks = ref<Check[]>([])
const publicIp = ref<string | null>(null)
const localIp = ref<string | null>(null)
const preflightReady = ref(false)
const preflightUnavailable = ref(false)
const checking = ref(false)
const activity = ref<'probe' | 'finish' | null>(null)
const progress = ref('')
const error = ref('')
const done = ref('')
const notReady = ref('')
const copied = ref('')
const working = computed(() => activity.value === 'finish' || noipBusy.value || diagnosticsBusy.value)
const busy = computed(() => working.value || !!props.disabled)
const settingsForms = useSettingsForms()
// No-IP saves its own settings and the panel reopens in No-IP mode, so only its unsaved form edits count.
const draftDirty = computed(() => mode.value === 'noip' ? noipDirty.value
  : mode.value !== 'lan' && !!hostname.value && hostname.value !== savedHost.value)
const draftChanges = computed<SettingsChange[]>(() => !draftDirty.value ? []
  : mode.value === 'noip' ? noipChanges.value
  : [{ label: 'Internet address (setup not finished)', from: savedHost.value || 'Not set', to: hostname.value }])
useSettingsChanges(() => draftChanges.value)
const { prompt: leavePrompt, ask: askLeave, answer: answerLeave } = useDiscardPrompt()
const guard = () => working.value ? 'busy' as const : draftDirty.value ? 'dirty' as const : null
settingsForms?.guards.add(guard)
watch(working, value => emit('busy', value), { immediate: true })
onBeforeUnmount(() => { settingsForms?.guards.delete(guard); emit('busy', false) })

// Plain-language reason a typed value can't be used, shown under the field.
function inputProblem(value: string) {
  const v = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '')
  if (!v || cleanHost(value)) return ''
  if (IPV4_RE.test(v) || v.includes(':')) return 'Enter a domain name, such as share.yourcompany.com, not an IP address.'
  if (!v.includes('.')) return 'Enter the full domain name, such as share.yourcompany.com.'
  return 'This doesn\'t look like a domain name. Use letters, numbers, dots and hyphens, such as share.yourcompany.com.'
}

const gatewayHost = computed(() => cleanHost(gatewayInput.value))
const hostname = computed(() => {
  if (mode.value === 'domain') return cleanHost(domainInput.value)
  if (mode.value === 'noip') return cleanHost(noipHost.value)
  if (mode.value === 'gateway') return gatewayHost.value
  return ''
})
const preflightMode = computed(() => (mode.value === 'gateway' ? 'gateway' : 'direct'))
const checkState = (id: string) => checks.value.find((c) => c.id === id)?.state
const emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value))
const certAlreadyTrusted = computed(() => checkState('certificate') === 'ok')
const connectionChecks = computed(() => checks.value.filter(c => c.id !== 'certificate'))
const connectionReading = computed(() => checking.value ? 'Checking…' : !hostname.value ? 'Choose an address first'
  : preflightReady.value ? 'Checks passed' : checks.value.length ? 'Needs attention' : 'Not checked')
const httpsReading = computed(() => readiness.value?.ready && hostname.value === savedHost.value ? 'Ready'
  : certAlreadyTrusted.value ? 'Certificate installed' : 'Setup needed')
function formatExpiry(value: string) { return new Date(value).toLocaleDateString() }

const canFinishDirect = computed(() => !busy.value && !checking.value && !noipDirty.value && !!hostname.value
  && (certAlreadyTrusted.value || emailOk.value)
  && (preflightUnavailable.value || checkState('dns') === 'ok'))
const finishHint = computed(() => {
  if (!preflightUnavailable.value && checkState('dns') !== 'ok') return 'Finish setup unlocks once your domain points to this server.'
  if (!certAlreadyTrusted.value && !emailOk.value) return 'Enter a contact email to finish.'
  return ''
})
const canUseGateway = computed(() => !busy.value && !!gatewayHost.value && (preflightUnavailable.value || preflightReady.value))

const GATEWAY_GUIDE_URL = 'https://github.com/45Drives/45flow/blob/main/docs/45Flow_User_Guide.md#share-gateway-hide-your-office-ip'
const GATEWAY_SITE_CA = '/etc/nginx/45flow-site.pem'
const gatewayHostLabel = computed(() => gatewayHost.value || 'share.yourcompany.com')
const gatewayCertCommand = computed(() => [
  `certbot certonly --standalone -d ${gatewayHostLabel.value} \\`,
  '  --pre-hook "systemctl stop nginx" --post-hook "systemctl start nginx"',
].join('\n'))
const gatewayRenderCommand = computed(() => [
  'cd /root',
  `GATEWAY_DOMAIN=${gatewayHostLabel.value} GATEWAY_CERT_MODE=letsencrypt \\`,
  `GATEWAY_UPSTREAM_HOST=198.18.0.2 GATEWAY_UPSTREAM_PORT=${httpsPort.value} \\`,
  `GATEWAY_UPSTREAM_TLS_NAME="$(hostname)" GATEWAY_UPSTREAM_CA=${GATEWAY_SITE_CA} \\`,
  '/usr/bin/node /opt/45drives/houston-broadcaster/dist/render-gateway-nginx.js --write 45flow-share-gateway.conf',
  `scp 45flow-share-gateway.conf root@${gatewayHostLabel.value}:/etc/nginx/conf.d/`,
  `scp /etc/ssl/selfsigned/houston.crt root@${gatewayHostLabel.value}:${GATEWAY_SITE_CA}`,
].join('\n'))
const gatewayReloadCommand = 'nginx -t && systemctl reload nginx'

const dropInCommand = [
  'mkdir -p /etc/systemd/system/houston-broadcaster.service.d',
  "printf '[Service]\\nEnvironment=SHARE_GATEWAY_PEERS=198.18.0.1\\n' > /etc/systemd/system/houston-broadcaster.service.d/50-share-gateway.conf",
  'systemctl daemon-reload && systemctl restart houston-broadcaster',
].join('\n')

function optionClass(id: Mode) {
  return ['flex items-start gap-2 rounded-md border p-2 cursor-pointer',
    mode.value === id ? 'border-primary' : 'border-default'].join(' ')
}

function resetResults() {
  checks.value = []
  preflightReady.value = false
  error.value = ''
  done.value = ''
  notReady.value = ''
}

function choose(next: Mode) {
  userChose.value = true
  if (mode.value === next) return
  mode.value = next
  resetResults()
}

function onNoipStatus(s: NoipStatus | null) {
  noipHost.value = s?.hostname || ''
  if (!userChose.value && s?.hostname && s.hasCredentials && (!savedHost.value || savedIsIp.value || savedHost.value === s.hostname.toLowerCase())) mode.value = 'noip'
}

async function copy(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = key
    setTimeout(() => { if (copied.value === key) copied.value = '' }, 2000)
  } catch {
    error.value = "Couldn't copy. Select the text and copy it instead."
  }
}

let seq = 0
async function runPreflight(probe = false) {
  const host = hostname.value
  if (!host || mode.value === 'lan') return
  const mine = ++seq
  checking.value = true
  if (probe) activity.value = 'probe'
  if (probe) error.value = ''
  try {
    const result: Preflight = await apiFetch('/api/admin/public-address/preflight', {
      method: 'POST',
      body: JSON.stringify({ hostname: host, mode: preflightMode.value, probe }),
      timeoutMs: probe ? 45_000 : 15_000,
      retry: 0,
    })
    if (mine !== seq || host !== hostname.value) return
    checks.value = result.checks || []
    preflightReady.value = !!result.ready
    publicIp.value = result.publicIp || publicIp.value
    localIp.value = result.localIp || localIp.value
    preflightUnavailable.value = false
  } catch (e: any) {
    if (mine !== seq) return
    if (e?.status === 404) { preflightUnavailable.value = true; checks.value = []; return }
    error.value = e?.message || "Couldn't run the checks. Try again."
  } finally {
    if (mine === seq) {
      checking.value = false
      if (activity.value === 'probe') activity.value = null
    }
  }
}

// Re-check the domain shortly after typing, then keep polling until DNS
// resolves so the checklist turns green on its own after the A record lands.
let debounce: ReturnType<typeof setTimeout> | null = null
let poll: ReturnType<typeof setInterval> | null = null
function stopPoll() { if (poll) { clearInterval(poll); poll = null } }
function syncPoll() {
  const wanted = (mode.value === 'domain' || mode.value === 'noip') && !!hostname.value
    && !preflightUnavailable.value && checkState('dns') !== 'ok' && !done.value
  if (wanted && !poll) poll = setInterval(() => { if (!checking.value && !busy.value) void runPreflight(false) }, POLL_MS)
  if (!wanted) stopPoll()
}
watch([hostname, mode], ([host]) => {
  seq++
  checking.value = false
  if (activity.value === 'probe') activity.value = null
  if (debounce) clearTimeout(debounce)
  checks.value = []
  preflightReady.value = false
  if (!host || mode.value === 'lan') { syncPoll(); return }
  if (mode.value === 'gateway') return
  debounce = setTimeout(() => { void runPreflight(false) }, 600)
}, { immediate: true })
watch([checks, mode, hostname, preflightUnavailable, done], syncPoll)
onBeforeUnmount(() => { stopPoll(); if (debounce) clearTimeout(debounce) })

watch(() => props.status.shareAddress, value => {
  savedBase.value = value?.externalBase || ''
  void refreshReadiness()
})
watch(openStep, () => {
  void nextTick(() => root.value?.querySelector<HTMLElement>('details[open] > summary')?.scrollIntoView?.({ block: 'nearest' }))
})

async function refreshReadiness() {
  readiness.value = await checkExternalAddressReady()
  if (readiness.value.ready && savedHost.value && !manualStep.value) openStep.value = 'connection'
}

async function checkConnection() {
  if (busy.value || checking.value) return
  await refreshReadiness()
  if (hostname.value) await runPreflight(true)
  if (!readiness.value?.ready || hostname.value !== savedHost.value) {
    manualStep.value = true
    openStep.value = !hostname.value ? 'address' : !preflightReady.value ? 'connection' : 'https'
  }
}

async function refreshAfterRepair() {
  await Promise.all([loadCertificateDefaults(), refreshReadiness(), runPreflight(false)])
}

async function prepareContinue() {
  if (working.value) return false
  return !draftDirty.value || askLeave({
    title: 'Leave without finishing?',
    message: 'Your sharing setup is not saved yet.',
    confirmText: 'Leave this step',
    changes: draftChanges.value,
  })
}
defineExpose({ prepareContinue })

function externalBaseFor(host: string, port: number) {
  return port === 443 ? `https://${host}` : `https://${host}:${port}`
}

async function saveAndVerify(base: string) {
  progress.value = 'Saving the internet address…'
  // Safe to repeat. A certificate install reloads the web server, which can drop the next request.
  await apiFetch('/api/admin/setup/settings', { method: 'POST', body: JSON.stringify({ externalBase: base }), retry: 2, retryDelayMs: 1500 })
  savedBase.value = base
  emit('refreshed', { ...props.status, shareAddress: { externalBase: base, httpsPort: httpsPort.value } })
  progress.value = 'Checking that internet links work…'
  await refreshReadiness()
  if (readiness.value?.ready) {
    done.value = `Done. Internet share links will use ${base}.`
    openStep.value = null
  } else {
    notReady.value = describeInPanel(readiness.value?.reason)
  }
}

// The shared readiness messages send people to Settings → Internet sharing,
// which is this panel, so it uses wording that points at the steps instead.
const IN_PANEL_MESSAGES: Record<string, string> = {
  missing_hostname: 'No internet address is set yet. Choose one in step 1.',
  raw_ip_address_not_allowed: 'Internet links need a domain name, not an IP address. Choose one in step 1.',
  insecure_scheme_not_allowed: 'Your internet address must use https://. Save it again in step 1.',
  certificate_not_trusted: "The HTTPS certificate isn't trusted yet. Finish step 3 to install one.",
  readiness_check_failed: "45Flow couldn't check your internet address. Try Check connection again.",
}

function describeInPanel(reason?: string) {
  return (reason && IN_PANEL_MESSAGES[reason]) || describeExternalAddressNotReady(reason)
}

async function finish(work: () => Promise<void>) {
  if (busy.value) return
  activity.value = 'finish'
  error.value = ''
  done.value = ''
  notReady.value = ''
  try {
    await work()
  } catch (e: any) {
    error.value = e?.message || "Setup couldn't finish. Check the server connection and try again."
  } finally {
    activity.value = null
    progress.value = ''
  }
}

async function finishDirect() {
  const host = hostname.value
  if (!canFinishDirect.value) return
  await finish(async () => {
    if (!certAlreadyTrusted.value) {
      progress.value = 'Getting a free trusted certificate. This can take a minute…'
      await apiFetch('/api/settings/letsencrypt/setup', {
        method: 'POST',
        body: JSON.stringify({ domain: host, email: email.value }),
        timeoutMs: 180_000,
        retry: 0,
        exposeServerMessage: true,
      })
    }
    await saveAndVerify(externalBaseFor(host, httpsPort.value))
    await loadCertificateDefaults()
    void runPreflight(false)
  })
}

async function finishGateway() {
  const host = gatewayHost.value
  if (!canUseGateway.value) return
  await finish(() => saveAndVerify(externalBaseFor(host, 443)))
}

async function loadCertificateDefaults() {
  try {
    const s = await apiFetch('/api/settings/letsencrypt/status', { timeoutMs: 15_000, retry: 0 })
    certificate.value = s
    if (!email.value && s?.certEmail) email.value = s.certEmail
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : "Couldn't load certificate details. Check the connection and try again."
  }
}
void loadCertificateDefaults()
void refreshReadiness()

async function detectNoip() {
  try { onNoipStatus(await apiFetch('/api/admin/noip', { retry: 0 })) } catch {}
}
void detectNoip()
</script>

<style scoped>
.sharing-step {
  border-bottom: 1px solid var(--flow-line);
}
.sharing-step > summary {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.875rem 0;
  cursor: pointer;
  list-style: none;
  font-size: 0.875rem;
  font-weight: 600;
}
.sharing-step > summary::-webkit-details-marker { display: none; }
.sharing-step > summary:hover { background: var(--flow-surface-hover); }
.sharing-step-reading {
  margin-left: auto;
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: right;
  font-size: 0.75rem;
  font-weight: 400;
}
.sharing-step-caret {
  flex: none;
  width: 1rem;
  height: 1rem;
}
.sharing-step[open] > summary .sharing-step-caret { transform: rotate(180deg); }
.sharing-step-body { padding: 0.25rem 0 1.25rem; }
.sharing-step-body > * + * { margin-top: 0.875rem; }
</style>

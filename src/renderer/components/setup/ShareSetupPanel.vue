<template>
  <section ref="root" class="space-y-4" data-testid="share-setup">
    <p class="text-sm text-muted">
      How should people outside your office open share links? You can skip this and set it up later in
      Settings → Share addresses.
    </p>

    <FlowNotice v-if="savedIsIp" tone="warning" size="sm" data-testid="raw-ip-warning">
      Share links currently use the IP address <span class="font-mono">{{ savedHost }}</span>. Internet links need a
      domain name, so choose an option below to fix this.
    </FlowNotice>

    <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How people reach share links">
      <label v-for="opt in OPTIONS" :key="opt.id" :class="optionClass(opt.id)" :data-testid="`share-option-${opt.id}`">
        <input type="radio" name="share-setup-mode" :value="opt.id" :checked="mode === opt.id" :disabled="busy"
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
      Share links will work for people on your office network. Nothing else to set up. Click Next.
      <template v-if="savedHost && !savedIsIp">
        Internet links keep using <span class="font-mono">{{ savedHost }}</span>.
      </template>
    </FlowNotice>

    <!-- Own domain / No-IP: this server answers directly -->
    <div v-if="mode === 'domain' || mode === 'noip'" class="space-y-3" data-testid="share-direct">
      <FlowField v-if="mode === 'domain'" label="Your domain name" :error="inputProblem(domainInput)"
        help="A name you own, such as share.yourcompany.com. You add it where you bought the domain.">
        <template #default="{ id, describedBy }">
          <input :id="id" v-model.trim="domainInput" type="text" placeholder="share.yourcompany.com" autocomplete="off"
            spellcheck="false" :aria-describedby="describedBy" :disabled="busy"
            class="input-textlike w-full max-w-md rounded border border-default px-3 py-2 text-sm" data-testid="domain-input" />
        </template>
      </FlowField>

      <NoipHostnameForm v-show="mode === 'noip'" :connection-id="connectionId" @status="onNoipStatus" />

      <template v-if="hostname">
        <div class="rounded-lg border border-default p-3 space-y-2 text-sm" data-testid="direct-instructions">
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

        <CheckList :checks="checks" :checking="checking" :unavailable="preflightUnavailable" />

        <FlowField label="Contact email" help="Let's Encrypt sends certificate expiry notices here.">
          <template #default="{ id, describedBy }">
            <input :id="id" v-model.trim="email" type="email" autocomplete="email" placeholder="you@yourcompany.com"
              :aria-describedby="describedBy" :disabled="busy"
              class="input-textlike w-full max-w-md rounded border border-default px-3 py-2 text-sm" data-testid="email-input" />
          </template>
        </FlowField>

        <div class="flex flex-wrap gap-2">
          <FlowButton variant="primary" :disabled="!canFinishDirect" :loading="activity === 'finish'"
            loading-text="Setting up…" data-testid="finish-direct" @click="finishDirect">
            Finish setup
          </FlowButton>
          <FlowButton :disabled="busy || checking" :loading="activity === 'probe'" loading-text="Checking…"
            data-testid="check-again" @click="runPreflight(true)">
            Check again
          </FlowButton>
        </div>
        <p v-if="!canFinishDirect && !busy && finishHint" class="text-xs text-muted" data-testid="finish-hint">{{ finishHint }}</p>
      </template>
    </div>

    <!-- Gateway / reverse proxy -->
    <div v-if="mode === 'gateway'" class="space-y-3" data-testid="share-gateway">
      <p class="text-sm text-muted">
        Recipients connect to a small server you rent (a VPS). It passes share traffic to this server through an
        encrypted tunnel, so your office IP never appears and your router needs no open ports. It takes some Linux
        work; the steps below give you every command, ready to copy.
      </p>

      <FlowField label="Gateway domain name" :error="inputProblem(gatewayInput)" help="The name recipients will see, such as share.yourcompany.com.">
        <template #default="{ id, describedBy }">
          <input :id="id" v-model.trim="gatewayInput" type="text" placeholder="share.yourcompany.com" autocomplete="off"
            spellcheck="false" :aria-describedby="describedBy" :disabled="busy"
            class="input-textlike w-full max-w-md rounded border border-default px-3 py-2 text-sm" data-testid="gateway-input" />
        </template>
      </FlowField>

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

    <p v-if="progress" class="flex items-center gap-2 text-sm text-muted" role="status" aria-live="polite">
      <ArrowPathIcon class="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      {{ progress }}
    </p>
    <FlowNotice v-if="error" tone="danger" size="sm" live data-testid="share-error">{{ error }}</FlowNotice>
    <FlowNotice v-if="done" tone="success" size="sm" live data-testid="share-done">{{ done }}</FlowNotice>
    <FlowNotice v-if="notReady" tone="warning" size="sm" live data-testid="share-not-ready">{{ notReady }}</FlowNotice>
  </section>
</template>

<script setup lang="ts">
// First-run "Sharing settings": a guided choice between LAN-only sharing,
// the admin's own domain, a No-IP hostname, or a share-only gateway.
// The server runs the checks (preflight), gets the certificate and stays
// authoritative on readiness; this panel turns the steps into plain words.
import { computed, defineComponent, h, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowPathIcon } from '@heroicons/vue/24/outline'
import { useApi } from '../../composables/useApi'
import type { SetupStatus } from '../../composables/useSetupStatus'
import { useExternalAddressReadiness, describeExternalAddressNotReady } from '../../composables/useExternalAddressReadiness'
import type { NoipStatus } from '../../utils/noipStatus'
import FlowButton from '../../ui/FlowButton.vue'
import FlowChip from '../../ui/FlowChip.vue'
import FlowField from '../../ui/FlowField.vue'
import FlowNotice from '../../ui/FlowNotice.vue'
import NoipHostnameForm from '../NoipHostnameForm.vue'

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

const props = defineProps<{ status: SetupStatus; connectionId?: string }>()
const emit = defineEmits<{ refreshed: [status: SetupStatus] }>()
const { apiFetch } = useApi(props.connectionId)
const { checkExternalAddressReady } = useExternalAddressReadiness()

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

const savedHost = hostOf(props.status.shareAddress?.externalBase)
const savedIsIp = IPV4_RE.test(savedHost) || savedHost.includes(':') || savedHost.startsWith('[')
const httpsPort = props.status.shareAddress?.httpsPort || 443

const mode = ref<Mode>(savedHost && !savedIsIp ? 'domain' : 'lan')
const userChose = ref(false)
const root = ref<HTMLElement | null>(null)
const domainInput = ref(savedHost && !savedIsIp ? savedHost : '')
const gatewayInput = ref('')
const noipHost = ref('')
const email = ref('')
const certTrustedFor = ref('')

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
const busy = computed(() => activity.value === 'finish')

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
const certAlreadyTrusted = computed(() => checkState('certificate') === 'ok' || (!!hostname.value && certTrustedFor.value === hostname.value))

const canFinishDirect = computed(() => !busy.value && !!hostname.value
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
  `GATEWAY_UPSTREAM_HOST=198.18.0.2 GATEWAY_UPSTREAM_PORT=${httpsPort} \\`,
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
  revealDetails(next)
}

// The chosen mode's fields open below the options, often under the fold of the wizard's scroll area.
function revealDetails(next: Mode) {
  const id = next === 'lan' ? 'share-lan' : next === 'gateway' ? 'share-gateway' : 'share-direct'
  void nextTick(() => {
    const el = root.value?.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el?.scrollIntoView?.({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
  })
}

function onNoipStatus(s: NoipStatus | null) {
  noipHost.value = s?.hostname || ''
  if (!userChose.value && s?.hostname && s.hasCredentials && (!savedHost || savedIsIp || savedHost === s.hostname.toLowerCase())) mode.value = 'noip'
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
    if (probe || e?.status === 400) error.value = e?.message || "Couldn't run the checks. Try again."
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
  if (debounce) clearTimeout(debounce)
  checks.value = []
  preflightReady.value = false
  if (!host || mode.value === 'lan') { syncPoll(); return }
  if (mode.value === 'gateway') return
  debounce = setTimeout(() => { void runPreflight(false) }, 600)
}, { immediate: true })
watch([checks, mode, hostname, preflightUnavailable, done], syncPoll)
onBeforeUnmount(() => { stopPoll(); if (debounce) clearTimeout(debounce) })

function externalBaseFor(host: string, port: number) {
  return port === 443 ? `https://${host}` : `https://${host}:${port}`
}

async function saveAndVerify(base: string) {
  progress.value = 'Saving the internet address…'
  await apiFetch('/api/admin/setup/settings', { method: 'POST', body: JSON.stringify({ externalBase: base }), retry: 0 })
  emit('refreshed', { ...props.status, shareAddress: { externalBase: base, httpsPort } })
  progress.value = 'Checking that internet links work…'
  const readiness = await checkExternalAddressReady()
  if (readiness.ready) {
    done.value = `Done. Internet share links will use ${base}.`
  } else {
    notReady.value = describeExternalAddressNotReady(readiness.reason)
  }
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
  if (!host) return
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
      certTrustedFor.value = host
    }
    await saveAndVerify(externalBaseFor(host, httpsPort))
    void runPreflight(false)
  })
}

async function finishGateway() {
  const host = gatewayHost.value
  if (!host) return
  await finish(() => saveAndVerify(externalBaseFor(host, 443)))
}

async function loadCertificateDefaults() {
  try {
    const s = await apiFetch('/api/settings/letsencrypt/status', { timeoutMs: 15_000, retry: 0 })
    if (!email.value && s?.certEmail) email.value = s.certEmail
    if (s?.certMode === 'letsencrypt' && s?.valid && s?.certDomain) certTrustedFor.value = String(s.certDomain).toLowerCase()
  } catch {}
}
void loadCertificateDefaults()

async function detectNoip() {
  try { onNoipStatus(await apiFetch('/api/admin/noip', { retry: 0 })) } catch {}
}
void detectNoip()
</script>

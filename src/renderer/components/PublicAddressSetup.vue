<template>
  <section aria-label="Set up a public address" class="mb-6" data-testid="public-address-setup">
    <p class="flow-subhead flow-subhead--first">Set up a public address</p>
    <p class="text-xs text-accent mb-3">
      Clients outside your network need a hostname with a trusted HTTPS certificate. 45Flow never puts this server's IP address in
      internet links.
    </p>

    <ol class="flow-group">
      <!-- Step 1: a hostname -->
      <li class="py-3">
        <p class="text-sm font-medium text-default">1. Get a hostname</p>
        <div class="settings-segmented mt-2" role="radiogroup" aria-label="Where the hostname comes from">
          <button type="button" role="radio" :aria-checked="source === 'domain'" :class="{ 'is-on': source === 'domain' }"
            @click="source = 'domain'">My own domain</button>
          <button type="button" role="radio" :aria-checked="source === 'noip'" :class="{ 'is-on': source === 'noip' }"
            @click="source = 'noip'">No-IP</button>
        </div>

        <div v-if="source === 'domain'" class="text-xs text-muted mt-2 space-y-1">
          <p>At your domain provider, add an <b>A record</b> for a name such as <span class="font-mono">share.yourstudio.com</span>
            pointing at this server's public IP<template v-if="publicIp"> (<span class="font-mono">{{ publicIp }}</span>)</template>.</p>
          <p>Forward TCP ports 80 and 443 on your router to this server, then continue with step 2. Port 80 is only used to get the certificate.</p>
          <FlowField label="Hostname" class="mt-2">
            <template #default="{ id }">
              <input :id="id" v-model.trim="domainHost" type="text" placeholder="share.yourstudio.com" autocomplete="off"
                class="input-textlike border border-default px-2 py-1 rounded text-sm w-64" />
            </template>
          </FlowField>
        </div>

        <div v-show="source === 'noip'" class="mt-2">
          <NoipHostnameForm ref="noipForm" :connection-id="connectionId" @status="onNoipStatus" />
        </div>
      </li>

      <!-- Step 2: use it for links -->
      <li class="py-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 items-center">
        <div class="min-w-0">
          <p class="text-sm font-medium text-default">2. Use it for share links</p>
          <p class="text-xs text-muted mt-0.5">
            <template v-if="!hostname">Finish step 1 first.</template>
            <template v-else-if="usingHostname">Internet links use <span class="font-mono">{{ hostname }}</span>.</template>
            <template v-else>Sets the internet address below to <span class="font-mono">https://{{ hostname }}</span>. Click Save afterwards.</template>
          </p>
        </div>
        <FlowChip v-if="usingHostname" size="sm" tone="success" dot>Done</FlowChip>
        <FlowButton v-else size="sm" :disabled="!hostname" @click="emit('use-hostname', hostname)">Use {{ hostname || 'hostname' }}</FlowButton>
      </li>

      <!-- Step 3: certificate -->
      <li class="py-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 items-center">
        <div class="min-w-0">
          <p class="text-sm font-medium text-default">3. Get a trusted certificate</p>
          <p class="text-xs text-muted mt-0.5">{{ readinessLine }}</p>
        </div>
        <FlowChip v-if="readiness?.ready" size="sm" tone="success" dot>Ready</FlowChip>
        <FlowButton v-else size="sm" @click="emit('open-section', 'certificate')">HTTPS certificate</FlowButton>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
// C1: guided public-address setup — a hostname (own domain or No-IP),
// used for share links, with a trusted certificate. No-IP is free; only
// older servers still refuse it, and the No-IP form explains that.
import { computed, ref, watch } from 'vue'
import FlowButton from '../ui/FlowButton.vue'
import FlowChip from '../ui/FlowChip.vue'
import FlowField from '../ui/FlowField.vue'
import NoipHostnameForm from './NoipHostnameForm.vue'
import { useExternalAddressReadiness, describeExternalAddressNotReady, type ExternalAddressReadiness } from '../composables/useExternalAddressReadiness'
import type { NoipStatus } from '../utils/noipStatus'

const props = defineProps<{
  connectionId: string
  /** The internet address currently entered below (may be unsaved). */
  externalBase: string
  externalAuto: boolean
  publicIp?: string | null
}>()

const emit = defineEmits<{
  (e: 'use-hostname', hostname: string): void
  (e: 'open-section', section: 'certificate'): void
}>()

const { checkExternalAddressReady } = useExternalAddressReadiness()

const source = ref<'domain' | 'noip'>('domain')
const domainHost = ref('')
const noip = ref<NoipStatus | null>(null)
const noipForm = ref<InstanceType<typeof NoipHostnameForm> | null>(null)
const readiness = ref<ExternalAddressReadiness | null>(null)

const hostname = computed(() => {
  const h = (source.value === 'noip' ? noip.value?.hostname || '' : domainHost.value).trim().toLowerCase()
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) ? h : ''
})

const usingHostname = computed(() => {
  if (!hostname.value || props.externalAuto) return false
  try { return new URL(props.externalBase.includes('://') ? props.externalBase : `https://${props.externalBase}`).hostname === hostname.value } catch { return false }
})

const readinessLine = computed(() => {
  if (!readiness.value) return 'Checking…'
  if (readiness.value.ready) return 'Internet links can be created and copied.'
  return describeExternalAddressNotReady(readiness.value.reason)
})

function onNoipStatus(s: NoipStatus | null) {
  noip.value = s
  if (s?.hostname) source.value = 'noip'
}

async function loadReadiness() {
  readiness.value = await checkExternalAddressReady()
}

watch(() => [props.externalBase, props.externalAuto], () => { void loadReadiness() })
void loadReadiness()
defineExpose({ reload: () => { noipForm.value?.reload(); void loadReadiness() } })
</script>

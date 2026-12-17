<template>
  <section class="space-y-3" data-testid="link-recipient-copies">
    <div class="flex items-center justify-between gap-2">
      <p class="flow-subhead">Personal watermarked copies</p>
      <FlowSwitch v-if="loaded" :model-value="enabled" label="Personal watermarked copies" :disabled="saving"
        @update:model-value="(v) => (enabled = v)" />
    </div>
    <FlowNotice v-if="loadError" tone="warning" size="sm">{{ loadError }}</FlowNotice>
    <template v-else-if="loaded">
      <p v-if="!enabled && !savedEnabled" class="text-xs text-muted">
        Choose an image or text for personal copies. Use {recipient}, {email} or {company} to personalize text.
      </p>
      <template v-if="enabled">
        <p class="text-xs text-muted">
          Each invited person gets their own copy with their details filled in, and only ever sees that copy.
          <span v-if="summary"> {{ summary }}</span>
        </p>
        <ul v-if="rows.length" class="divide-y divide-default border border-default rounded-lg">
          <li v-for="r in rows" :key="r.userId" class="flex items-center gap-3 px-3 py-2">
            <div class="min-w-0 flex-1">
              <p class="text-sm truncate">{{ r.name || r.email }}</p>
              <p v-if="r.email" class="text-xs text-muted truncate">{{ r.email }}</p>
            </div>
            <span class="text-xs" :class="stateClass(r)" :title="failureDetail(r)">{{ stateLabel(r) }}</span>
            <button v-if="r.status.state === 'failed'" type="button" class="btn btn-secondary btn-xs"
              :disabled="retryingUserId !== null" @click="retry(r.userId)">
              {{ retryingUserId === r.userId ? 'Retrying…' : 'Retry' }}
            </button>
          </li>
        </ul>
        <button type="button" class="text-xs underline text-muted" @click="showEditor = !showEditor">
          {{ showEditor ? 'Hide watermark editor' : 'Edit watermark' }}
        </button>
        <WatermarkCustomizer v-if="showEditor" v-model="imageSettings" allow-text text-context="personal"
          v-model:image-enabled="imageEnabled" v-model:text-layer="text"
          :watermark-preview-url="previewUrl" :preview-sample="previewSample">
          <template #image-source>
            <select v-model="imageFile" class="input-textlike w-full" aria-label="Personal watermark image">
              <option value="">Select an image…</option>
              <option v-for="item in images" :key="item.path" :value="item.path">{{ item.name }}</option>
            </select>
            <FlowNotice v-if="imageError" tone="warning" size="sm">{{ imageError }}</FlowNotice>
          </template>
        </WatermarkCustomizer>
      </template>
      <p v-else-if="savedEnabled" class="text-xs text-flow-warning">Saving turns personal copies off and deletes them.</p>
      <FlowNotice v-if="saveError" tone="danger" size="sm">{{ saveError }}</FlowNotice>
      <FlowNotice v-if="retryError" tone="danger" size="sm">{{ retryError }}</FlowNotice>
      <div v-if="dirty" class="flex justify-end gap-2">
        <button type="button" class="btn btn-dismiss btn-sm" :disabled="saving" @click="applyResponse(lastResponse)">Discard</button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="saving" @click="save">
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import FlowNotice from '../ui/FlowNotice.vue'
import FlowSwitch from '../ui/FlowSwitch.vue'
import WatermarkCustomizer from './WatermarkCustomizer.vue'
import { loadProjectWatermarks, type ProjectWatermark } from '../composables/projectWatermarks'
import { BACKGROUND_REQUEST } from '../background-request'
import {
  createDefaultTextLayer,
  createDefaultWatermarkSettings,
  type RecipientCopyRow,
  type RecipientWatermarkOverride,
  type RecipientWatermarksResponse,
  type TextWatermarkLayer,
} from '../types/watermark'
import { buildRecipientPolicy, buildSpec, recipientPolicyProblem } from '../utils/watermarkRequest'

const emit = defineEmits<{ saved: [] }>()
const props = defineProps<{
  linkId: number
  linkTitle?: string
  projectId?: number | null
  previewImage?: (path: string) => Promise<string | null>
  apiFetch: (url: string, opts?: any) => Promise<any>
}>()

const POLL_MS = 5000
const loaded = ref(false)
const loadError = ref('')
const saveError = ref('')
const retryError = ref('')
const retryingUserId = ref<number | null>(null)
const saving = ref(false)
const lastResponse = ref<RecipientWatermarksResponse | null>(null)
const rows = ref<RecipientCopyRow[]>([])
const enabled = ref(false)
const savedEnabled = ref(false)
const text = ref<TextWatermarkLayer | null>(createDefaultTextLayer())
const imageEnabled = ref(false)
const imageFile = ref('')
const imageSettings = ref(createDefaultWatermarkSettings())
const images = ref<ProjectWatermark[]>([])
const imageError = ref('')
const previewUrl = ref<string | null>(null)
const showEditor = ref(false)
const baseline = ref('')
let keptOverrides: RecipientWatermarkOverride[] = []

watch([showEditor, imageEnabled, () => props.projectId], async ([open, active, projectId]) => {
  if (!open || !active) return
  imageError.value = ''
  try {
    images.value = (await loadProjectWatermarks(props.apiFetch, projectId)).items
  } catch {
    imageError.value = 'Could not load watermark images. Reopen the editor to retry.'
  }
})
watch([showEditor, imageFile], async ([open, file]) => {
  previewUrl.value = null
  if (!open || !file || !props.previewImage) return
  const url = await props.previewImage(file)
  if (file === imageFile.value) previewUrl.value = url
})

const previewSample = computed(() => ({
  link: props.linkTitle || '',
  recipient: rows.value[0]?.name || '',
  email: rows.value[0]?.email || '',
}))
const draftPolicy = computed(() => buildRecipientPolicy(
  buildSpec({ imageEnabled: imageEnabled.value, imageFile: imageFile.value, imageSettings: imageSettings.value, textLayer: text.value }),
  keptOverrides,
  enabled.value,
))
const dirty = computed(() => loaded.value && JSON.stringify(draftPolicy.value) !== baseline.value)

const summary = computed(() => {
  const withCopies = rows.value.filter((r) => r.status.total > 0)
  if (!withCopies.length) return ''
  const ready = withCopies.filter((r) => r.status.state === 'ready').length
  return `${ready} of ${withCopies.length} ready.`
})

function stateLabel(r: RecipientCopyRow) {
  if (r.mode === 'none') return 'No watermark'
  if (r.status.state === 'ready') return 'Ready'
  if (r.status.state === 'failed') return 'Failed'
  if (r.status.state === 'processing') return `Preparing ${r.status.done}/${r.status.total}`
  return ''
}
function stateClass(r: RecipientCopyRow) {
  if (r.status.state === 'ready') return 'text-flow-success'
  if (r.status.state === 'failed') return 'text-flow-danger'
  return 'text-muted'
}
function failureDetail(r: RecipientCopyRow) {
  return r.files.flatMap((f) => Object.values(f.jobs).map((j) => j?.error).filter(Boolean)).join('\n')
}

function applyResponse(data: RecipientWatermarksResponse | null) {
  if (!data) return
  lastResponse.value = data
  rows.value = data.recipients || []
  enabled.value = !!data.enabled
  savedEnabled.value = !!data.enabled
  const image = data.defaultSpec?.image
  imageEnabled.value = !!image
  imageFile.value = image?.file || ''
  imageSettings.value = image?.settings ? JSON.parse(JSON.stringify(image.settings)) : createDefaultWatermarkSettings()
  text.value = data.defaultSpec?.text ? JSON.parse(JSON.stringify(data.defaultSpec.text)) : image ? null : createDefaultTextLayer()
  keptOverrides = rows.value
    .filter((r) => r.mode !== 'default')
    .map((r) => ({ userId: r.userId, mode: r.mode, ...(r.mode === 'custom' && r.spec ? { spec: r.spec } : {}) }))
  saveError.value = ''
  baseline.value = JSON.stringify(draftPolicy.value)
}

let pollTimer: ReturnType<typeof setTimeout> | null = null
function schedulePoll() {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
  if (rows.value.some((r) => r.status.state === 'processing')) pollTimer = setTimeout(() => void load(true), POLL_MS)
}

async function load(background = false) {
  try {
    const data = await props.apiFetch(`/api/links/${props.linkId}/recipient-watermarks`,
      background ? { headers: BACKGROUND_REQUEST } : { exposeServerMessage: true })
    if (background && dirty.value) rows.value = data?.recipients || rows.value
    else applyResponse(data)
    loadError.value = ''
    loaded.value = true
  } catch (e: any) {
    if (!background) {
      loadError.value = e?.status === 404
        ? 'This server does not support personal copies yet. Update the Broadcaster.'
        : e?.status === 403
          ? 'Personal copies need a 45Flow Pro license.'
          : `Couldn't load personal copies: ${e?.message || 'unknown error'}`
    }
  } finally {
    schedulePoll()
  }
}

async function save() {
  saveError.value = recipientPolicyProblem(draftPolicy.value) || ''
  if (saveError.value) return
  saving.value = true
  try {
    const data = await props.apiFetch(`/api/links/${props.linkId}/recipient-watermarks`, {
      method: 'PUT',
      body: JSON.stringify(draftPolicy.value),
      retry: 0,
      exposeServerMessage: true,
    })
    applyResponse(data)
    emit('saved')
    schedulePoll()
  } catch (e: any) {
    saveError.value = e?.message || 'Could not save personal copies.'
  } finally {
    saving.value = false
  }
}

async function retry(userId: number) {
  retryingUserId.value = userId
  retryError.value = ''
  try {
    await props.apiFetch(`/api/links/${props.linkId}/recipient-watermarks/${userId}/retry`, {
      method: 'POST',
      retry: 0,
      exposeServerMessage: true,
    })
    await load()
  } catch (e: any) {
    retryError.value = e?.message || 'Could not retry personal copies.'
  } finally {
    retryingUserId.value = null
  }
}

watch(() => props.linkId, () => {
  loaded.value = false
  void load()
}, { immediate: true })
onBeforeUnmount(() => { if (pollTimer) clearTimeout(pollTimer) })
</script>

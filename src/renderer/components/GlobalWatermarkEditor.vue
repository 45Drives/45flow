<template>
  <fieldset class="space-y-3 py-3 min-w-0" :disabled="busy">
    <div class="flex items-center justify-between gap-4">
      <span class="text-sm">Watermark videos in new links</span>
      <FlowSwitch v-model="draft.enabled" label="Watermark videos" :disabled="busy" />
    </div>
    <template v-if="draft.enabled">
      <component :is="isPremiumActive ? WatermarkCustomizer : CommunityPreview"
        v-model="draft.settings" v-model:image-enabled="draft.imageEnabled" v-model:text-layer="draft.text"
        :allow-text="isPremiumActive && allowText" :watermark-preview-url="preview">
        <template #image-source>
          <div class="flex gap-2">
            <select v-model="selection" aria-label="Select existing watermark"
              class="input-textlike border rounded px-2 py-1 text-xs min-w-0 flex-1">
              <option value="">Select a watermark image…</option>
              <option v-if="draft.imageId && !selected" :value="draft.imageId" disabled>{{ draft.imageId }} (unavailable)</option>
              <optgroup label="Global images" v-if="globalImages.length">
                <option v-for="item in globalImages" :key="item.path" :value="item.path">{{ item.name }}</option>
              </optgroup>
              <optgroup label="45Flow defaults">
                <option v-for="item in defaults" :key="item.path" :value="item.id">{{ item.name }}</option>
              </optgroup>
            </select>
            <button type="button" class="btn btn-secondary text-xs" @click="refresh">Refresh</button>
          </div>
          <p v-if="error" role="alert" class="text-xs text-flow-warning">{{ error }}</p>
        </template>
      </component>
    </template>
  </fieldset>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, ref, watch } from 'vue'
import { useLicenseStatus } from '../composables/useLicenseStatus'
import { useApi } from '../composables/useApi'
import { canonicalWatermarkSelection, loadProjectWatermarks, type ProjectWatermark } from '../composables/projectWatermarks'
import type { GlobalWatermarkDraft } from '../utils/globalWatermark'
import type { Default45FlowWatermark } from '../types/watermark'
import FlowSwitch from '../ui/FlowSwitch.vue'
import WatermarkCustomizer from './WatermarkCustomizer.vue'
import WatermarkPreview from './WatermarkPreview.vue'

const draft = defineModel<GlobalWatermarkDraft>({ required: true })
const props = defineProps<{ busy: boolean; allowText: boolean; connectionId?: string }>()
const { isPremiumActive } = useLicenseStatus()
const { apiFetch } = useApi(props.connectionId)
const defaults = ref<Default45FlowWatermark[]>([])
const globalImages = ref<ProjectWatermark[]>([])
const preview = ref('')
const error = ref('')
const CommunityPreview = defineComponent({
  inheritAttrs: false,
  setup(_, { slots }) {
    return () => [slots['image-source']?.(), h(WatermarkPreview, { previewUrl: preview.value, label: 'Watermark (bottom-right)' })]
  },
})
const selected = computed(() => {
  const path = canonicalWatermarkSelection(draft.value.imageId, defaults.value)
  return [...defaults.value, ...globalImages.value].find(item => item.path === path)
})
const selection = computed({
  get: () => defaults.value.find(item => item.path === selected.value?.path)?.id ?? draft.value.imageId,
  set: (value: string) => { draft.value.imageId = value },
})
async function refresh() {
  error.value = ''
  try {
    const library = await loadProjectWatermarks(apiFetch)
    defaults.value = library.defaults
    globalImages.value = library.items.filter(item => item.source === 'global')
  } catch { error.value = 'Could not load watermark images.' }
}
watch(() => draft.value.enabled, enabled => { if (enabled) void refresh() }, { immediate: true })
watch(selected, async (item, _, cleanup) => {
  preview.value = ''
  if (!item) return
  let stale = false
  let url = ''
  cleanup(() => { stale = true; if (url) URL.revokeObjectURL(url) })
  try {
    const blob = await apiFetch(`/api/files/watermark-preview?path=${encodeURIComponent(item.path)}`, { parse: 'blob' })
    if (!stale) {
      url = URL.createObjectURL(blob)
      preview.value = url
      error.value = ''
    }
  } catch { if (!stale) error.value = 'Could not preview this image.' }
})
</script>

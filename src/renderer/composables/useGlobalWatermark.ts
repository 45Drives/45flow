import { computed, ref, watch } from 'vue'
import { useLicenseStatus } from './useLicenseStatus'
import {
  globalWatermarkError, globalWatermarkPayload, readGlobalWatermark, type GlobalWatermarkFields,
} from '../utils/globalWatermark'

export function useGlobalWatermark() {
  const { isPremiumActive } = useLicenseStatus()
  const draft = ref(readGlobalWatermark({}, false))
  const saved = ref<GlobalWatermarkFields>({})
  const allowText = computed(() => isPremiumActive.value && 'defaultWatermarkText' in saved.value)
  function load(fields: GlobalWatermarkFields) {
    saved.value = fields
    draft.value = readGlobalWatermark(fields, isPremiumActive.value)
  }
  watch(isPremiumActive, () => load(saved.value))
  const error = computed(() => globalWatermarkError(draft.value, isPremiumActive.value))
  const payload = computed(() => globalWatermarkPayload(draft.value, isPremiumActive.value))
  const dirty = computed(() => {
    const original = readGlobalWatermark(saved.value, isPremiumActive.value)
    return !!error.value || JSON.stringify(payload.value) !== JSON.stringify(globalWatermarkPayload(original, isPremiumActive.value))
  })
  return { draft, load, allowText, error, payload, dirty }
}

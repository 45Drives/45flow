import { computed, ref, watch } from 'vue'
import { onOff, showValue, type SettingsChange } from '../utils/settingsChanges'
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
  const changes = computed<SettingsChange[]>(() => {
    if (!dirty.value) return []
    const premium = isPremiumActive.value
    const before = readGlobalWatermark(saved.value, premium)
    const was = globalWatermarkPayload(before, premium)
    const now = payload.value
    const out: SettingsChange[] = []
    if (before.enabled !== draft.value.enabled) out.push({ label: 'Default watermark', from: onOff(before.enabled), to: onOff(draft.value.enabled) })
    else {
      if ((was.defaultWatermarkText?.template ?? null) !== (now.defaultWatermarkText?.template ?? null)) {
        out.push({ label: 'Default watermark text', from: showValue(was.defaultWatermarkText?.template), to: showValue(now.defaultWatermarkText?.template) })
      } else if (JSON.stringify(was.defaultWatermarkText ?? null) !== JSON.stringify(now.defaultWatermarkText ?? null)) {
        out.push({ label: 'Default watermark text style', to: 'Edited' })
      }
      if ((was.defaultWatermarkId ?? null) !== (now.defaultWatermarkId ?? null)) {
        out.push({ label: 'Default watermark image', from: showValue(was.defaultWatermarkId), to: showValue(now.defaultWatermarkId) })
      } else if (JSON.stringify(was.defaultWatermarkSettings ?? null) !== JSON.stringify(now.defaultWatermarkSettings ?? null)) {
        out.push({ label: 'Default watermark position and size', to: 'Edited' })
      }
    }
    if (error.value) out.push({ label: 'Default watermark needs attention', to: error.value })
    return out
  })
  return { draft, load, allowText, error, payload, dirty, changes }
}

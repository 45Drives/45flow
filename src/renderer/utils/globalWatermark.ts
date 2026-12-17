import {
  createDefaultWatermarkSettings, isUsableTextLayer, normalizeTextLayer,
  type TextWatermarkLayer, type WatermarkSettings,
} from '../types/watermark'

export interface GlobalWatermarkFields {
  defaultWatermarkId?: string | null
  defaultWatermarkSettings?: WatermarkSettings | null
  defaultWatermarkText?: TextWatermarkLayer | null
}

export function readGlobalWatermark(data: GlobalWatermarkFields | null | undefined, premium: boolean) {
  const imageId = typeof data?.defaultWatermarkId === 'string' ? data.defaultWatermarkId.trim() : ''
  const layer = data?.defaultWatermarkText
  const text = premium && !imageId && layer?.settings?.position && typeof layer.template === 'string' && isUsableTextLayer(layer)
    ? normalizeTextLayer(layer) : null
  const settings = createDefaultWatermarkSettings()
  const custom = premium && imageId && data?.defaultWatermarkSettings
  return {
    enabled: !!(imageId || text),
    imageEnabled: !text,
    imageId,
    settings: custom ? { ...settings, ...custom, position: { ...settings.position, ...custom.position } } : settings,
    text,
  }
}

export type GlobalWatermarkDraft = ReturnType<typeof readGlobalWatermark>

export function globalWatermarkError(draft: GlobalWatermarkDraft, premium: boolean) {
  if (!draft.enabled) return ''
  if (premium && draft.text) return isUsableTextLayer(draft.text) ? '' : 'Enter watermark text.'
  if (premium && !draft.imageEnabled) return 'Choose an image or text watermark, or turn watermarking off.'
  return draft.imageId ? '' : 'Select a watermark image.'
}

export function globalWatermarkPayload(draft: GlobalWatermarkDraft, premium: boolean): GlobalWatermarkFields {
  const text = premium && draft.enabled && isUsableTextLayer(draft.text) ? normalizeTextLayer(draft.text) : null
  const id = draft.enabled && draft.imageEnabled && !text ? draft.imageId || null : null
  return {
    defaultWatermarkId: id,
    ...(premium ? { defaultWatermarkSettings: id ? draft.settings : null, defaultWatermarkText: text } : {}),
  }
}

import { normalizeTextLayer, resolveTemplatePreview, type TextWatermarkLayer, type WatermarkSettings } from '../types/watermark'

export interface LocalUploadWatermark {
  enabled: boolean
  error: string
  text?: TextWatermarkLayer
  settings?: WatermarkSettings
}

/** Snapshot one layer for the entire batch, including queued desktop transcodes. */
export function localUploadWatermark(input: {
  enabled: boolean
  premium: boolean
  text: TextWatermarkLayer | null
  imageEnabled: boolean
  hasImage: boolean
  settings: WatermarkSettings
}): LocalUploadWatermark {
  const { enabled, premium } = input
  if (!enabled) return { enabled, error: '' }
  if (premium && input.text) {
    const text = normalizeTextLayer(input.text)
    if (!resolveTemplatePreview(text.template).trim()) {
      return { enabled, error: 'Enter watermark text or use {date}. Link and recipient details are unavailable here.' }
    }
    if (text.settings.position.x < 0 || text.settings.position.y < 0) {
      return { enabled, error: 'Move the text watermark inside the preview before uploading.' }
    }
    return { enabled, text, error: '' }
  }
  if (premium && !input.imageEnabled) return { enabled, error: 'Choose an image or text watermark, or turn the watermark off.' }
  if (!input.hasImage) return { enabled, error: 'Choose a watermark image, or turn the watermark off.' }
  return { enabled, error: '', settings: premium ? JSON.parse(JSON.stringify(input.settings)) : undefined }
}

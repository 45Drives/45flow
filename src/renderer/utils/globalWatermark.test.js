import { describe, expect, it } from 'vitest'
import { createDefaultTextLayer, createDefaultWatermarkSettings } from '../types/watermark'
import { globalWatermarkPayload, readGlobalWatermark } from './globalWatermark'

describe('global watermark defaults', () => {
  const settings = { ...createDefaultWatermarkSettings(), rotation: 25 }
  const image = { defaultWatermarkId: '/global/logo.png', defaultWatermarkSettings: settings }
  const text = { defaultWatermarkText: createDefaultTextLayer() }
  it('keeps Pro image geometry and clears the inactive layer on a mode switch', () => {
    const draft = readGlobalWatermark(image, true)
    expect(globalWatermarkPayload(draft, true)).toEqual({ ...image, defaultWatermarkText: null })
    draft.text = text.defaultWatermarkText
    expect(globalWatermarkPayload(draft, true)).toEqual({ ...text, defaultWatermarkId: null, defaultWatermarkSettings: null })
  })
  it('drops stale Pro settings on Community reads and writes', () => {
    const draft = readGlobalWatermark({ ...image, ...text }, false)
    expect(draft.settings).toEqual(createDefaultWatermarkSettings())
    expect(draft.settings.position.anchor).toBe('bottom-right')
    expect(draft.text).toBeNull()
    expect(globalWatermarkPayload(draft, false)).toEqual({ defaultWatermarkId: image.defaultWatermarkId })
    expect(readGlobalWatermark(text, false).enabled).toBe(false)
  })
  it('keeps templates unresolved and ignores malformed saved text', () => {
    expect(readGlobalWatermark(text, true)).toMatchObject({ enabled: true, imageEnabled: false, text: text.defaultWatermarkText })
    expect(readGlobalWatermark({ defaultWatermarkText: { template: 'broken' } }, true).enabled).toBe(false)
  })
})

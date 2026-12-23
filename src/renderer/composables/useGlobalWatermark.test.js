import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createDefaultTextLayer } from '../types/watermark'

vi.mock('./useLicenseStatus', () => ({ useLicenseStatus: () => ({ isPremiumActive: ref(true) }) }))
const { useGlobalWatermark } = await import('./useGlobalWatermark')

describe('useGlobalWatermark changes', () => {
  it('names the edited part of the default watermark', () => {
    const wm = useGlobalWatermark()
    wm.load({ defaultWatermarkText: { ...createDefaultTextLayer(), template: 'Draft {date}' } })
    expect(wm.changes.value).toEqual([])
    wm.draft.value.text = { ...wm.draft.value.text, template: 'Final {date}' }
    expect(wm.changes.value).toEqual([{ label: 'Default watermark text', from: 'Draft {date}', to: 'Final {date}' }])
    wm.draft.value.enabled = false
    expect(wm.changes.value).toEqual([{ label: 'Default watermark', from: 'On', to: 'Off' }])
  })
})

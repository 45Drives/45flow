import { ref } from 'vue'
import type { SettingsChange } from '../utils/settingsChanges'

export type DiscardPrompt = { title: string; message: string; confirmText: string; changes: SettingsChange[] }

/** Promise-based state for UnsavedChangesDialog; `ask` resolves true when the user discards. */
export function useDiscardPrompt() {
  const prompt = ref<DiscardPrompt | null>(null)
  let settle: ((discard: boolean) => void) | null = null

  function ask(next: DiscardPrompt) {
    settle?.(false)
    prompt.value = next
    return new Promise<boolean>(resolve => { settle = resolve })
  }

  function answer(discard: boolean) {
    const resolve = settle
    settle = null
    prompt.value = null
    resolve?.(discard)
  }

  return { prompt, ask, answer }
}

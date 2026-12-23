import { ref } from 'vue'

export type ConfirmChoice = 'confirm' | 'alt' | 'cancel'

export type ConfirmPrompt = {
  title: string
  message: string
  details?: string[]
  note?: string
  confirmText: string
  cancelText?: string
  /** Optional middle choice, e.g. "Keep existing". */
  altText?: string
  danger?: boolean
}

/** Promise-based state for ConfirmPromptDialog, replacing window.confirm. */
export function useConfirmPrompt() {
  const prompt = ref<ConfirmPrompt | null>(null)
  let settle: ((choice: ConfirmChoice) => void) | null = null

  function choose(next: ConfirmPrompt) {
    settle?.('cancel')
    prompt.value = next
    return new Promise<ConfirmChoice>(resolve => { settle = resolve })
  }

  async function ask(next: ConfirmPrompt) {
    return (await choose(next)) === 'confirm'
  }

  function answer(choice: ConfirmChoice) {
    const resolve = settle
    settle = null
    prompt.value = null
    resolve?.(choice)
  }

  return { prompt, ask, choose, answer }
}

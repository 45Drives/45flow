import { computed, ref, shallowRef } from 'vue'

export type ClientUpdateState = 'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'downloaded' | 'installing' | 'manual' | 'error'

const enabled = ref(false)
const busy = ref(false)
const state = ref<ClientUpdateState>('idle')
const latestVersion = ref('')
const progressPercent = ref(0)
const errorMessage = ref('')
const dismissed = ref(false)
const detailsMode = ref(false)
const check = shallowRef<(() => Promise<void>) | null>(null)

export function useClientUpdates() {
  return {
    enabled, busy, state, latestVersion, progressPercent, errorMessage, dismissed, detailsMode, check,
    isVisible: computed(() => enabled.value && !dismissed.value && state.value !== 'idle'),
    showDetails: () => { detailsMode.value = true; dismissed.value = false },
  }
}

import { onMounted, onBeforeUnmount, watch } from 'vue'
import { useTourManager, type TourStep } from './useTourManager'
import { useOnboarding, type OnboardingFlag } from './useOnboarding'
import { useTourPreferences } from './useTourPreferences'
import { openModalCount } from '../ui/useModalStack'

export interface ContextTourOptions {
  /** Wait until no FlowModal dialogs are open before requesting (recommended for page-level views). */
  waitForModals?: boolean
}

/** Request only while the owning screen/panel is available, even if queued. */
export function useContextTour(
  id: string,
  flag: OnboardingFlag,
  available: () => boolean,
  steps: () => TourStep[],
  options: ContextTourOptions = {},
) {
  const { requestTour, cancelTour } = useTourManager()
  const { onboarding, markDone } = useOnboarding()
  const { toursDisabled } = useTourPreferences()
  let requested = false

  function cancel() {
    if (requested) cancelTour?.(id)
    requested = false
  }

  const isReady = () => available() && (!options.waitForModals || openModalCount() === 0)

  onMounted(() => {
    watch(
      [isReady, () => onboarding.value?.[flag], () => toursDisabled.value],
      ([open, done, disabled]) => {
        if (!open || disabled) {
          cancel()
        } else if (!done) {
          const ok = requestTour(id, steps(), () => {
            requested = false
            markDone(flag)
          })
          if (ok) requested = true
        }
      },
      { immediate: true, flush: 'post' },
    )
  })
  onBeforeUnmount(cancel)
}

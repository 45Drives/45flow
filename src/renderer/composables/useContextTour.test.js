import { createApp, nextTick, ref } from 'vue'
import { expect, it } from 'vitest'
import { useContextTour } from './useContextTour'
import { useTourManager } from './useTourManager'
import { useOnboarding } from './useOnboarding'
import { useModalStack } from '../ui/useModalStack'

it('drops queued tours when their panel closes, retries on reopen, and cancels on unmount', async () => {
  const { activeTour, cancelTour, requestTour } = useTourManager()
  const { onboarding } = useOnboarding()
  const steps = [{ target: '#test', message: 'Test' }]
  const open = ref(true)
  const app = createApp({
    setup() {
      useContextTour('settings', 'settingsTourDone', () => open.value, () => steps)
      return () => null
    },
  })
  requestTour('other', steps, () => {})
  app.mount(document.createElement('div'))
  try {
    open.value = false
    await nextTick()
    cancelTour('other')
    expect(activeTour.value).toBeNull()

    open.value = true
    await nextTick()
    expect(activeTour.value?.id).toBe('settings')
  } finally {
    app.unmount()
    cancelTour('other')
  }
  expect(activeTour.value).toBeNull()
  expect(onboarding.value.settingsTourDone).toBe(false)
})

it('waits for modals to close when waitForModals is set and replays after resetFlag', async () => {
  const { activeTour, finishTour } = useTourManager()
  const { markDone, resetFlag } = useOnboarding()
  const modalOpen = ref(true)
  const steps = [{ target: '#page', message: 'Page' }]

  markDone('projectsTourDone')

  const app = createApp({
    setup() {
      useModalStack(modalOpen, () => {})
      useContextTour('projects', 'projectsTourDone', () => true, () => steps, { waitForModals: true })
      return () => null
    },
  })
  app.mount(document.createElement('div'))
  try {
    resetFlag('projectsTourDone')
    await nextTick()
    // Modal is still open, so page tour must stay deferred
    expect(activeTour.value).toBeNull()

    modalOpen.value = false
    await nextTick()
    expect(activeTour.value?.id).toBe('projects')

    await finishTour()
    expect(activeTour.value).toBeNull()
  } finally {
    modalOpen.value = false
    app.unmount()
  }
})

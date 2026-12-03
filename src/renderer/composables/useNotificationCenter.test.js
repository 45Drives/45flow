import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

vi.mock('@45drives/houston-common-ui', async () => {
  const { ref } = await import('vue')
  return { notificationList: ref([]) }
})

it('retains the original actions after a toast is removed', async () => {
  const { notificationList } = await import('@45drives/houston-common-ui')
  const { initNotificationCenter, useNotificationCenter } = await import('./useNotificationCenter')
  initNotificationCenter()
  const callback = vi.fn()
  const action = { key: Symbol(), label: 'Review upgrade', callback, processing: false }
  notificationList.value = [{ key: Symbol(), title: 'Update available', body: 'Server update', level: 'warning',
    actions: [action], remove: vi.fn() }]
  await nextTick()
  notificationList.value = []
  await nextTick()
  const { history } = useNotificationCenter()
  expect(history.value).toHaveLength(1)
  history.value[0].actions[0].callback()
  expect(callback).toHaveBeenCalledOnce()
})

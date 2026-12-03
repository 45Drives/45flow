import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import NotificationBell from './NotificationBell.vue'

const center = vi.hoisted(() => ({ state: null, serverName: '' }))
vi.mock('../composables/useNotificationCenter', async () => {
  const { ref, computed } = await import('vue')
  const history = ref([{ id: Symbol('n'), title: 'Upload done', body: 'x', level: 'success', timestamp: Date.now(), read: false }])
  const bellOpen = ref(false)
  center.state = {
    history,
    bellOpen,
    unreadCount: computed(() => history.value.filter(h => !h.read).length),
    toggleBell: () => {
      bellOpen.value = !bellOpen.value
      if (bellOpen.value) history.value.forEach(h => { h.read = true })
    },
    clearHistory: () => { history.value = [] },
  }
  return { useNotificationCenter: () => center.state }
})
vi.mock('../composables/useFeedbackNotifications', async () => {
  const { ref } = await import('vue')
  return { useFeedbackNotifications: () => ({
    serverName: ref(center.serverName || ''), items: ref([]), unreadCount: ref(0), events: ref({}),
    error: ref(''), unsupported: ref(false), loading: ref(false), saving: ref(false),
    clear: vi.fn(), refresh: vi.fn(), markRead: vi.fn(), setEvents: vi.fn(),
  }) }
})

let app
let host
afterEach(() => {
  app?.unmount()
  host?.remove()
  center.serverName = ''
})

describe('NotificationBell', () => {
  it('closes the dropdown when unmounted so it stays closed after signing back in', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(NotificationBell)
    app.mount(host)
    center.state.bellOpen.value = true
    await nextTick()

    app.unmount()
    app = null
    expect(center.state.bellOpen.value).toBe(false)
  })

  it('stays open when the clicked element is re-rendered away before the click reaches document', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(NotificationBell)
    app.mount(host)

    const badge = host.querySelector('button span')
    expect(badge?.textContent?.trim()).toBe('1')

    // Browsers flush Vue's re-render (badge v-if goes false) between the button handler and the
    // document listener; jsdom does not, so detach the badge at that point manually and restore it
    // afterwards (this listener is added after the component's) so Vue's own patch still applies.
    const button = badge.parentNode
    host.firstElementChild.addEventListener('click', () => badge.remove(), { once: true })
    document.addEventListener('click', () => button.appendChild(badge), { once: true })
    badge.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(center.state.bellOpen.value).toBe(true)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(center.state.bellOpen.value).toBe(false)
  })

  it('keeps feedback preferences out of the dropdown and links to Settings instead', async () => {
    center.serverName = 'f8x1-rnd.local'
    const onOpenSettings = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(NotificationBell, { onOpenSettings })
    app.mount(host)
    center.state.bellOpen.value = true
    await nextTick()

    expect(host.querySelector('input[type="checkbox"]')).toBeNull()
    expect(host.textContent).not.toContain('In-app feedback preferences')
    host.querySelector('[data-testid="feedback-settings"]').click()
    expect(onOpenSettings).toHaveBeenCalledWith('app')
    expect(center.state.bellOpen.value).toBe(false)
  })

  it('reopens an update from its history action after the toast has gone', async () => {
    let finish
    const review = vi.fn(() => new Promise(resolve => { finish = resolve }))
    center.state.history.value = [{ id: Symbol(), title: 'Server update available', body: 'Review upgrade safety',
      timestamp: Date.now(), level: 'warning', read: true,
      actions: [{ key: Symbol(), label: 'Review upgrade', callback: review, processing: false }] }]
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(NotificationBell)
    app.mount(host)
    center.state.bellOpen.value = true
    await nextTick()
    const action = [...host.querySelectorAll('button')].find(button => button.textContent.trim() === 'Review upgrade')
    action.click()
    await nextTick()
    expect(review).toHaveBeenCalledOnce()
    expect(center.state.bellOpen.value).toBe(false)
    finish()
    await nextTick()
  })

  it('shows a failed history action and allows retrying', async () => {
    const callback = vi.fn().mockRejectedValue(new Error('Reconnect to this server'))
    center.state.history.value = [{ id: Symbol(), title: 'Server update', body: 'Update',
      timestamp: Date.now(), level: 'warning', read: true,
      actions: [{ key: Symbol(), label: 'Review upgrade', callback, processing: false }] }]
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(NotificationBell)
    app.mount(host)
    center.state.bellOpen.value = true
    await nextTick()
    const action = [...host.querySelectorAll('button')].find(button => button.textContent.trim() === 'Review upgrade')
    action.click()
    for (let i = 0; i < 5; i++) await nextTick()
    expect(host.textContent).toContain('Reconnect to this server')
    expect(center.state.bellOpen.value).toBe(true)
    expect(action.disabled).toBe(false)
  })
})

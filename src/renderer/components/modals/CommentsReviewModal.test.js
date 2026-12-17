import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import CommentsReviewModal from './CommentsReviewModal.vue'

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), notify: vi.fn() }))
vi.mock('../../composables/useApi', () => ({ useApi: () => ({ apiFetch: mocks.apiFetch }) }))
vi.mock('../../composables/useTimeFormat', () => ({ useTimeFormat: () => ({ hour12: { value: false } }) }))
vi.mock('@45drives/houston-common-ui', () => ({
  pushNotification: mocks.notify,
  Notification: class { constructor(title, message) { Object.assign(this, { title, message }) } },
}))
vi.mock('./AnnotationViewerModal.vue', () => ({ default: {} }))

let app, host
async function flush() { for (let i = 0; i < 12; i++) await nextTick() }
afterEach(() => {
  app?.unmount()
  host?.remove()
  mocks.apiFetch.mockReset()
  mocks.notify.mockReset()
})

it('saves a typed category and assigns it through the staff review route', async () => {
  const categories = []
  const comment = { id: 8, file_id: 1, body: 'Check mix', file_name: 'review.mp4', resolved: false }
  mocks.apiFetch.mockImplementation(async (url, init) => {
    if (url.endsWith('/categories/12') && init?.method === 'PUT') {
      Object.assign(categories[0], JSON.parse(init.body))
      return { ok: true, category: categories[0] }
    }
    if (url.endsWith('/categories')) {
      if (init?.method === 'POST') {
        const category = { id: 12, ...JSON.parse(init.body) }
        categories.push(category)
        return { ok: true, category }
      }
      return { ok: true, categories: [...categories] }
    }
    if (init?.method === 'PATCH') return { ok: true, comment: { ...comment, ...JSON.parse(init.body) } }
    return { ok: true, comments: [comment], stats: { total: 1, resolved: 0, unresolved: 1 } }
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(CommentsReviewModal, { modelValue: true, link: { id: 19, token: 'category-test' } })
  app.mount(host)
  await flush()
  const click = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text).click()
  click('Manage…')
  await flush()
  const name = document.querySelector('[placeholder="Category name"]')
  name.value = 'Sound'
  name.dispatchEvent(new Event('input'))
  click('Save Categories')
  await flush()
  const select = document.querySelector('.crm-category select')
  expect(select.textContent).toContain('Sound')
  select.value = '12'
  select.dispatchEvent(new Event('change'))
  await flush()
  expect(mocks.apiFetch).toHaveBeenCalledWith('/api/links/19/comments/8', {
    method: 'PATCH', body: JSON.stringify({ category_id: 12 }),
  })
  expect(select.value).toBe('12')
  click('Manage…')
  await flush()
  const rename = document.querySelector('[aria-label="Rename category 1"]')
  rename.value = '  '
  rename.dispatchEvent(new Event('input'))
  await flush()
  expect(document.querySelector('[role="alert"]').textContent).toContain('Enter a name')
  rename.value = '  Mix  '
  rename.dispatchEvent(new Event('input'))
  await flush()
  click('Save Categories')
  await flush()
  expect(mocks.apiFetch).toHaveBeenCalledWith('/api/token/category-test/categories/12', {
    method: 'PUT', body: JSON.stringify({ name: 'Mix' }),
  })
  expect(select.selectedOptions[0].textContent).toContain('Mix')
  expect(select.value).toBe('12')
  document.querySelector('.styled-checkbox').click()
  await flush()
  const bulk = document.querySelector('[aria-label="Set category for selected comments"]')
  bulk.value = 'null'
  bulk.dispatchEvent(new Event('change'))
  await flush()
  expect(mocks.apiFetch).toHaveBeenCalledWith('/api/links/19/comments/8', {
    method: 'PATCH', body: JSON.stringify({ category_id: null }),
  })
  expect(select.value).toBe('')
})

it('shows the server resolution timestamp and clears it on reopening', async () => {
  const comment = {
    id: 7, file_id: 1, parent_id: null, author_id: 2, user_name: 'Reviewer',
    body: 'Adjust the audio', file_name: 'review.mp4', created_at: '2026-11-13 10:00:00',
    start_seconds: 0, resolved: false, resolved_at: null, resolved_by: null,
  }
  const stamp = '2026-11-13 12:34:00'
  mocks.apiFetch.mockImplementation(async (_url, init) => {
    if (init?.method === 'PATCH') {
      const { resolved } = JSON.parse(init.body)
      return { ok: true, comment: { ...comment, resolved, resolved_at: resolved ? stamp : null } }
    }
    return { ok: true, comments: [comment], stats: { total: 1, resolved: 0, unresolved: 1 } }
  })

  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(CommentsReviewModal, { modelValue: true, link: { id: 1, token: 'review-token' } })
  app.mount(host)
  await flush()
  const button = () => [...document.querySelectorAll('button')].find(b => ['Resolve', 'Reopen'].includes(b.textContent.trim()))
  button().click()
  await flush()
  const formatted = new Date('2026-11-13T12:34:00Z').toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  })
  expect(document.querySelector('.crm-body').parentElement.textContent).toContain(`Resolved at ${formatted}`)
  expect(button().textContent.trim()).toBe('Reopen')
  button().click()
  await flush()
  expect(document.querySelector('.crm-body').parentElement.textContent).not.toContain('Resolved at')
  expect(button().textContent.trim()).toBe('Resolve')
})

it('consumes public-link resolution events while open and stops on close', async () => {
  const comment = {
    id: 7, file_id: 1, parent_id: null, body: 'Adjust the audio',
    file_name: 'review.mp4', created_at: '2026-11-13 10:00:00',
    resolved: false, resolved_at: null, resolved_by: null,
  }
  let saved = { ...comment }
  let stream, signal, finishSnapshot
  let delaySnapshot = false
  mocks.apiFetch.mockImplementation(async (url, init) => {
    if (url.endsWith('/events')) {
      signal = init.signal
      return { body: new ReadableStream({ start(controller) { stream = controller } }) }
    }
    const snapshot = { ok: true, comments: [{ ...saved }], stats: {
      total: 1, resolved: Number(saved.resolved), unresolved: Number(!saved.resolved),
    } }
    if (delaySnapshot) return new Promise(resolve => { finishSnapshot = () => resolve(snapshot) })
    return snapshot
  })
  const state = reactive({ modelValue: true, link: { id: 1, token: 'review-token' } })
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(CommentsReviewModal, state) })
  app.mount(host)
  await flush()
  expect(stream).toBeDefined()
  const send = patch => {
    stream.enqueue(new TextEncoder().encode(`event: comment.updated\ndata: ${JSON.stringify({
      file_id: '1', comment: patch,
    })}\n\n`))
  }
  saved = { ...saved, resolved: true, resolved_at: '2026-11-13 12:34:00' }
  // The actual token SSE shape; partial updates must preserve app-only file metadata.
  send({ id: 7, resolved: true, resolved_at: saved.resolved_at, resolved_by: null })
  await flush()
  expect(document.querySelector('.crm-body').parentElement.textContent).toContain('Resolved at')
  expect(document.body.textContent).toContain('review.mp4')
  // Duplicate/echo events must not count the same resolution twice.
  send({ id: 7, resolved: true, resolved_at: saved.resolved_at, resolved_by: null })
  await flush()
  expect([...document.querySelectorAll('dt')].find(el => el.textContent === 'Resolved').nextElementSibling.textContent).toBe('1')
  delaySnapshot = true
  ;[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Refresh').click()
  await flush()
  saved = { ...saved, resolved: false, resolved_at: null }
  send({ id: 7, resolved: false, resolved_at: null, resolved_by: null })
  await flush()
  finishSnapshot()
  await flush()
  expect(document.querySelector('.crm-body').parentElement.textContent).not.toContain('Resolved at')
  expect([...document.querySelectorAll('dt')].find(el => el.textContent === 'Resolved').nextElementSibling.textContent).toBe('0')
  state.modelValue = false
  await flush()
  expect(signal.aborted).toBe(true)
})

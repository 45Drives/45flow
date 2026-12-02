import { afterEach, expect, it, vi } from 'vitest'
import { subscribeCommentEvents } from './commentEvents'

let stop
afterEach(() => { stop?.(); vi.useRealTimers() })
async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve() }

it('decodes split SSE frames, ignores unrelated events and reconnects with snapshot reconciliation', async () => {
  vi.useFakeTimers()
  let stream
  const apiFetch = vi.fn(async () => ({
    body: new ReadableStream({ start(controller) { stream = controller } }),
  }))
  const updated = vi.fn(), connected = vi.fn()
  stop = subscribeCommentEvents(apiFetch, 'restricted/token', updated, connected)
  await flush()
  const encode = text => new TextEncoder().encode(text)
  stream.enqueue(encode('event: ping\r\ndata: "ok"\r\n\r\nevent: comment.up'))
  stream.enqueue(encode('dated\r\ndata: {"comment":{"id":7,"resolved":false,\r\n'))
  stream.enqueue(encode('data: "resolved_at":null}}\r\n\r\n'))
  await flush()
  expect(updated).toHaveBeenCalledExactlyOnceWith({ id: 7, resolved: false, resolved_at: null })
  expect(apiFetch.mock.calls[0][0]).toBe('/api/token/restricted%2Ftoken/events')
  stream.close()
  await flush()
  await vi.advanceTimersByTimeAsync(2000)
  expect(connected).toHaveBeenCalledTimes(2)
  stop()
  expect(apiFetch.mock.calls[1][1].signal.aborted).toBe(true)
  await vi.advanceTimersByTimeAsync(10000)
  expect(apiFetch).toHaveBeenCalledTimes(2)
})

it.each([401, 403, 404])('does not retry a rejected stream (%s)', async status => {
  vi.useFakeTimers()
  const apiFetch = vi.fn().mockRejectedValue({ status })
  stop = subscribeCommentEvents(apiFetch, 'private', vi.fn(), vi.fn())
  await flush()
  await vi.advanceTimersByTimeAsync(10000)
  expect(apiFetch).toHaveBeenCalledOnce()
  stop()
})

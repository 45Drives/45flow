type ApiFetch = (path: string, init?: any) => Promise<any>

/** Fetch-based SSE keeps the same bearer/cookie authentication as the normal API client. */
export function subscribeCommentEvents(
  apiFetch: ApiFetch,
  token: string,
  onUpdated: (comment: any) => void,
  onConnected: () => void,
) {
  const controller = new AbortController()
  let retry: ReturnType<typeof setTimeout> | undefined
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined

  async function connect() {
    try {
      const response = await apiFetch(`/api/token/${encodeURIComponent(token)}/events`, {
        parse: 'stream', signal: controller.signal, credentials: 'include', retry: 0,
      })
      if (controller.signal.aborted) {
        await response.body?.cancel()
        return
      }
      if (!response.body) throw new Error('Comment event stream unavailable')
      const activeReader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader()
      reader = activeReader
      onConnected()
      const decoder = new TextDecoder()
      let buffer = ''
      let event = ''
      let data: string[] = []
      while (!controller.signal.aborted) {
        const chunk = await activeReader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        let newline: number
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).replace(/\r$/, '')
          buffer = buffer.slice(newline + 1)
          if (!line) {
            if (event === 'comment.updated') {
              try {
                const payload = JSON.parse(data.join('\n'))
                if (payload.comment) onUpdated(payload.comment)
              } catch { /* Ignore malformed events; the next connection reconciles the snapshot. */ }
            }
            event = ''
            data = []
          } else if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
        }
      }
    } catch (error: any) {
      if ([401, 403, 404].includes(error?.status)) return
    } finally {
      reader?.releaseLock()
      reader = undefined
    }
    if (!controller.signal.aborted) retry = setTimeout(connect, 2000)
  }

  void connect()
  return () => {
    controller.abort()
    clearTimeout(retry)
    void reader?.cancel().catch(() => {})
  }
}

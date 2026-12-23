export interface ParsedSseEvent {
  event: string
  data: string
}

/**
 * Consume an authenticated `text/event-stream` Response body.
 * Handles CRLF/LF framing, multi-line data fields, and `: keep-alive` comments.
 */
export async function consumeSseStream(
  response: Response,
  onEvent: (event: ParsedSseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) {
    throw new Error('Streaming response body is unavailable')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n')
    let eventName = 'message'
    const dataLines: string[] = []

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue
      const colonIdx = line.indexOf(':')
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx)
      let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1)
      if (value.startsWith(' ')) value = value.slice(1)

      if (field === 'event') {
        eventName = value
      } else if (field === 'data') {
        dataLines.push(value)
      }
    }

    if (dataLines.length > 0) {
      onEvent({ event: eventName, data: dataLines.join('\n') })
    }
  }

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined)
        return
      }
      const { value, done } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n').replace(/\r/g, '\n')

      let boundaryIdx = buffer.indexOf('\n\n')
      while (boundaryIdx !== -1) {
        const block = buffer.slice(0, boundaryIdx)
        buffer = buffer.slice(boundaryIdx + 2)
        if (block.trim().length > 0) {
          processBlock(block)
        }
        boundaryIdx = buffer.indexOf('\n\n')
      }
    }

    const trailing = (buffer + decoder.decode()).replace(/\r\n/g, '\n').trim()
    if (trailing.length > 0) {
      processBlock(trailing)
    }
  } finally {
    reader.releaseLock()
  }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, api, openAuthenticatedStream } from '../lib/api'
import { TERMINAL_STATUSES } from '../lib/format'
import { consumeSseStream } from '../lib/sse'
import type {
  OrderResponse,
  OrderStreamDoneEvent,
  OrderStreamErrorEvent,
} from '../types/api'

export type StreamConnectionState = 'idle' | 'connecting' | 'live' | 'terminal' | 'error'

interface UseOrderStreamResult {
  order: OrderResponse | null
  connectionState: StreamConnectionState
  streamError: string | null
  canReconnect: boolean
  reconnect: () => void
  applyOrder: (updated: OrderResponse) => void
}

export function useOrderStream(orderId: string | undefined): UseOrderStreamResult {
  const queryClient = useQueryClient()
  const [order, setOrder] = useState<OrderResponse | null>(null)
  const [connectionState, setConnectionState] = useState<StreamConnectionState>('idle')
  const [streamError, setStreamError] = useState<string | null>(null)
  const [canReconnect, setCanReconnect] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retryCountRef = useRef(0)
  const lastOrderIdRef = useRef<string | undefined>(undefined)
  const lastProgressKeyRef = useRef<string | null>(null)

  const applyOrder = useCallback(
    (updated: OrderResponse) => {
      setOrder(updated)
      queryClient.setQueryData(['order', updated.order_id], updated)
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      if (updated.status === 'DELIVERED') {
        void queryClient.invalidateQueries({ queryKey: ['preferences'] })
      }
    },
    [queryClient],
  )

  const reconnect = useCallback(() => {
    retryCountRef.current = 0
    setStreamError(null)
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    if (lastOrderIdRef.current !== orderId) {
      lastOrderIdRef.current = orderId
      retryCountRef.current = 0
      lastProgressKeyRef.current = null
      setOrder(null)
    }
    if (!orderId) return
    const controller = new AbortController()
    let reconnectTimer: number | undefined
    let reachedTerminal = false
    let receivedStreamError = false

    const run = async () => {
      setConnectionState('connecting')
      setStreamError(null)
      setCanReconnect(false)

      try {
        // Hydrate immediately over REST so errors like 404 render sharply, then stream SSE
        const response = await openAuthenticatedStream(
          `/api/orders/${encodeURIComponent(orderId)}/events`,
          { method: 'GET', signal: controller.signal },
        )
        if (controller.signal.aborted) return
        setConnectionState('live')

        await consumeSseStream(
          response,
          ({ event, data }) => {
            if (controller.signal.aborted) return
            try {
              const parsed = JSON.parse(data) as Record<string, unknown>
              if (event === 'order_updated' && parsed.order) {
                const updated = parsed.order as OrderResponse
                const progressKey = `${updated.order_id}:${updated.status}:${updated.timeline.length}`
                if (lastProgressKeyRef.current !== null && lastProgressKeyRef.current !== progressKey) {
                  retryCountRef.current = 0
                }
                lastProgressKeyRef.current = progressKey
                applyOrder(updated)
                if (TERMINAL_STATUSES.has(updated.status)) {
                  reachedTerminal = true
                  setConnectionState('terminal')
                }
              } else if (event === 'done') {
                const donePayload = parsed as unknown as OrderStreamDoneEvent
                if (donePayload.status) {
                  reachedTerminal = true
                  setConnectionState('terminal')
                }
              } else if (event === 'error') {
                const errPayload = parsed as unknown as OrderStreamErrorEvent
                receivedStreamError = true
                setStreamError(errPayload.message || 'Live updates paused.')
                setCanReconnect(Boolean(errPayload.retryable))
                setConnectionState('error')
              }
            } catch {
              // Ignore malformed frames
            }
          },
          controller.signal,
        )

        if (!controller.signal.aborted && !reachedTerminal && !receivedStreamError) {
          // Unexpected EOF before terminal state: fetch current status once and allow reconnect
          try {
            const latest = await api.getOrder(orderId)
            if (controller.signal.aborted) return
            applyOrder(latest)
            if (TERMINAL_STATUSES.has(latest.status)) {
              setConnectionState('terminal')
              return
            }
          } catch {
            // Fall through to error UI
          }
          setStreamError('Live tracking stream disconnected.')
          setCanReconnect(true)
          setConnectionState('error')
        }
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          setStreamError(err.message)
          setCanReconnect(false)
          setConnectionState('error')
          return
        }
        // Bounded automatic reconnect (up to 2 attempts) for transient errors
        if (retryCountRef.current < 2) {
          retryCountRef.current += 1
          setConnectionState('connecting')
          reconnectTimer = window.setTimeout(() => {
            setAttempt((n) => n + 1)
          }, 2000 * retryCountRef.current)
          return
        }
        setStreamError(
          err instanceof Error ? err.message : 'Unable to maintain live order updates.',
        )
        setCanReconnect(true)
        setConnectionState('error')
      }
    }

    void run()

    return () => {
      controller.abort()
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer)
    }
  }, [orderId, attempt, applyOrder])

  return {
    order,
    connectionState,
    streamError,
    canReconnect,
    reconnect,
    applyOrder,
  }
}

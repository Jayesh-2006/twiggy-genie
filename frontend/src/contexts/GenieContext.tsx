import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from './AuthContext'
import { CART_QUERY_KEY, newerCart } from '../hooks/useCart'
import { ApiError, api, formatApiError, openAuthenticatedStream } from '../lib/api'
import { getActiveProposalTurnId, isProposalMessage, resolveApprovalTurnId } from '../lib/approval'
import { createTurnId, describeToolError, humanizeToolName } from '../lib/format'
import { consumeSseStream } from '../lib/sse'
import {
  listSavedConversations,
  readActiveConversationId,
  readGenieDraft,
  removeSavedConversation,
  upsertSavedConversation,
  writeActiveConversationId,
  writeGenieDraft,
  type SavedConversationMeta,
} from '../lib/storage'
import type {
  CartResponse,
  ChatCartUpdatedEvent,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatOrderUpdatedEvent,
  ChatTextDeltaEvent,
  ChatToolResultEvent,
  ChatToolStartEvent,
  ChatTurnStartedEvent,
  CheckoutPreview,
  ConversationMessage,
  OrderResponse,
} from '../types/api'

export interface LiveToolStep {
  callId: string
  name: string
  label: string
  status: 'running' | 'ok' | 'blocked' | 'error'
  code?: string | null
  errorMessage?: string
  summary?: string
}

export interface ChatDisplayMessage extends ConversationMessage {
  liveTools?: LiveToolStep[]
  isStreaming?: boolean
}

export interface GenieStreamError {
  message: string
  checkCart?: boolean
  code?: string
}

interface SendMessageOptions {
  approvalTurnId?: string | null
}

interface GenieContextValue {
  conversations: SavedConversationMeta[]
  conversationId: string | null
  messages: ChatDisplayMessage[]
  pendingPreview: CheckoutPreview | null
  approvalTurnId: string | null
  draftInput: string
  setDraftInput: (value: string) => void
  isLoadingHistory: boolean
  isStreaming: boolean
  isRecovering: boolean
  liveTools: LiveToolStep[]
  streamError: GenieStreamError | null
  sendMessage: (rawMessage: string, options?: SendMessageOptions) => Promise<void>
  loadConversation: (
    targetId: string,
    options?: { silent?: boolean; preserveError?: boolean; awaitRelated?: boolean },
  ) => Promise<void>
  startNewConversation: () => void
  deleteSavedConversation: (targetId: string) => void
  recoverCurrentConversation: (targetId: string) => Promise<void>
  clearPendingPreview: () => void
  disconnectStream: () => void
}

const GenieContext = createContext<GenieContextValue | null>(null)

export function GenieProvider({ children }: { children: ReactNode }) {
  const { profile, isAuthenticated } = useAuth()
  const userId = isAuthenticated ? profile?.user_id : undefined
  const queryClient = useQueryClient()

  const [conversations, setConversations] = useState<SavedConversationMeta[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatDisplayMessage[]>([])
  const [pendingPreview, setPendingPreview] = useState<CheckoutPreview | null>(null)
  const [approvalTurnId, setApprovalTurnId] = useState<string | null>(null)
  const [draftInput, setDraftInputState] = useState('')
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [isRecovering, setIsRecovering] = useState(false)
  const [liveTools, setLiveTools] = useState<LiveToolStep[]>([])
  const [streamError, setStreamError] = useState<GenieStreamError | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const activeUserRef = useRef<string | undefined>(undefined)
  const sessionEpochRef = useRef(0)
  const loadedUserRef = useRef<string | undefined>(undefined)

  // Always read latest conversation/preview/streaming inside callbacks without stale closures
  const conversationIdRef = useRef<string | null>(null)
  conversationIdRef.current = conversationId
  const pendingPreviewRef = useRef<CheckoutPreview | null>(null)
  pendingPreviewRef.current = pendingPreview
  const approvalTurnIdRef = useRef<string | null>(null)
  approvalTurnIdRef.current = approvalTurnId
  const isStreamingRef = useRef(false)
  isStreamingRef.current = isStreaming
  const isLoadingHistoryRef = useRef(false)

  const setDraftInput = useCallback((value: string) => {
    setDraftInputState(value)
    if (activeUserRef.current) {
      writeGenieDraft(activeUserRef.current, value)
    }
  }, [])

  const saveConversationMeta = useCallback((ownerId: string, id: string, titleHint: string) => {
    const existing = listSavedConversations(ownerId).find((c) => c.id === id)
    const cleaned = titleHint.trim().replace(/\s+/g, ' ')
    const title =
      existing?.title ??
      (cleaned.length > 52 ? `${cleaned.slice(0, 52)}…` : cleaned || 'New conversation')
    const updated = upsertSavedConversation(ownerId, {
      id,
      title,
      updatedAt: new Date().toISOString(),
    })
    if (activeUserRef.current === ownerId) {
      setConversations(updated)
    }
  }, [])

  const loadConversation = useCallback(
    async (
      targetId: string,
      options?: { silent?: boolean; preserveError?: boolean; awaitRelated?: boolean },
    ) => {
      const ownerId = activeUserRef.current
      if (!ownerId) return
      if (isStreamingRef.current && !options?.silent) return
      const epoch = options?.silent ? sessionEpochRef.current : ++sessionEpochRef.current
      if (!options?.silent) {
        isLoadingHistoryRef.current = true
        setIsLoadingHistory(true)
      }
      if (!options?.preserveError) setStreamError(null)
      try {
        const data = await api.getConversation(targetId)
        if (activeUserRef.current !== ownerId || sessionEpochRef.current !== epoch) return
        conversationIdRef.current = data.conversation_id
        pendingPreviewRef.current = data.pending_preview
        setConversationId(data.conversation_id)
        writeActiveConversationId(ownerId, data.conversation_id)
        setMessages(data.messages)
        setPendingPreview(data.pending_preview)
        const nextApprovalTurnId = getActiveProposalTurnId(data.messages)
        approvalTurnIdRef.current = nextApprovalTurnId
        setApprovalTurnId(nextApprovalTurnId)
        const firstUserMsg = data.messages.find((m) => m.role === 'user')?.text ?? 'Conversation'
        saveConversationMeta(ownerId, data.conversation_id, firstUserMsg)
        if (options?.awaitRelated) {
          await Promise.allSettled([
            queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: ['orders'] }),
          ])
        } else {
          void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
          void queryClient.invalidateQueries({ queryKey: ['orders'] })
        }
      } catch (err) {
        if (activeUserRef.current !== ownerId || sessionEpochRef.current !== epoch) return
        if (err instanceof ApiError && err.status === 404) {
          setConversations(removeSavedConversation(ownerId, targetId))
          if (conversationIdRef.current === targetId) {
            conversationIdRef.current = null
            pendingPreviewRef.current = null
            approvalTurnIdRef.current = null
            setConversationId(null)
            writeActiveConversationId(ownerId, null)
            setMessages([])
            setPendingPreview(null)
            setApprovalTurnId(null)
          }
        }
        setStreamError({
          message: formatApiError(err),
          code: err instanceof ApiError ? err.code : undefined,
        })
      } finally {
        if (!options?.silent && activeUserRef.current === ownerId && sessionEpochRef.current === epoch) {
          isLoadingHistoryRef.current = false
          setIsLoadingHistory(false)
        }
      }
    },
    [queryClient, saveConversationMeta],
  )

  // Synchronize provider state with authenticated user identity (and restore after full refresh).
  // Route navigation never unmounts GenieProvider, so active conversations and streams survive navigation.
  useEffect(() => {
    if (loadedUserRef.current === userId) return
    loadedUserRef.current = userId
    activeUserRef.current = userId
    sessionEpochRef.current += 1

    abortRef.current?.abort()
    abortRef.current = null
    isLoadingHistoryRef.current = false
    conversationIdRef.current = null
    pendingPreviewRef.current = null
    approvalTurnIdRef.current = null
    setIsStreaming(false)
    setIsRecovering(false)
    setIsLoadingHistory(false)
    setLiveTools([])
    setStreamError(null)
    setMessages([])
    setPendingPreview(null)
    setApprovalTurnId(null)
    setConversationId(null)

    if (!userId) {
      setConversations([])
      setDraftInputState('')
      return
    }

    setConversations(listSavedConversations(userId))
    setDraftInputState(readGenieDraft(userId))

    const savedActiveId = readActiveConversationId(userId)
    if (savedActiveId) {
      void loadConversation(savedActiveId, { silent: false })
    }
  }, [userId, loadConversation])

  // Abort open streams only when the entire app unmounts
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const startNewConversation = useCallback(() => {
    sessionEpochRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    isLoadingHistoryRef.current = false
    conversationIdRef.current = null
    pendingPreviewRef.current = null
    approvalTurnIdRef.current = null
    setConversationId(null)
    setMessages([])
    setPendingPreview(null)
    setApprovalTurnId(null)
    setLiveTools([])
    setStreamError(null)
    setIsStreaming(false)
    setIsRecovering(false)
    setIsLoadingHistory(false)
    setDraftInputState('')
    if (activeUserRef.current) {
      writeActiveConversationId(activeUserRef.current, null)
      writeGenieDraft(activeUserRef.current, '')
    }
  }, [])

  const deleteSavedConversation = useCallback(
    (targetId: string) => {
      const ownerId = activeUserRef.current
      if (!ownerId) return
      setConversations(removeSavedConversation(ownerId, targetId))
      if (conversationIdRef.current === targetId) {
        startNewConversation()
      }
    },
    [startNewConversation],
  )

  const recoverCurrentConversation = useCallback(
    async (targetId: string) => {
      const ownerId = activeUserRef.current
      if (!ownerId) return
      const epoch = sessionEpochRef.current
      setIsRecovering(true)
      try {
        // Never replay a turn automatically; inspect persisted conversation state instead.
        await new Promise((resolve) => window.setTimeout(resolve, 600))
        if (activeUserRef.current !== ownerId || sessionEpochRef.current !== epoch) return
        await loadConversation(targetId, { silent: true })
        await queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
        await queryClient.invalidateQueries({ queryKey: ['orders'] })
      } finally {
        if (activeUserRef.current === ownerId && sessionEpochRef.current === epoch) {
          setIsRecovering(false)
        }
      }
    },
    [loadConversation, queryClient],
  )

  const sendMessage = useCallback(
    async (rawMessage: string, options?: SendMessageOptions) => {
      const ownerId = activeUserRef.current
      const trimmed = rawMessage.trim()
      if (!ownerId || !trimmed || isStreamingRef.current || isLoadingHistoryRef.current) return

      const epoch = sessionEpochRef.current
      const turnId = createTurnId()
      const nowIso = new Date().toISOString()
      const assistantPlaceholderId = `stream-${turnId}`
      const previousPendingPreview = pendingPreviewRef.current
      const previousApprovalTurnId = approvalTurnIdRef.current
      const requestedConversationId = conversationIdRef.current
      const approvalRef = resolveApprovalTurnId({
        conversationId: requestedConversationId,
        message: trimmed,
        activeProposalTurnId: previousApprovalTurnId,
        explicitApprovalTurnId: options?.approvalTurnId,
      })

      const isCurrentTurn = () =>
        activeUserRef.current === ownerId && sessionEpochRef.current === epoch

      setStreamError(null)
      setLiveTools([])
      // Backend consumes any pending preview or proposal as soon as the new turn is claimed.
      pendingPreviewRef.current = null
      approvalTurnIdRef.current = null
      setPendingPreview(null)
      setApprovalTurnId(null)
      setIsStreaming(true)

      const userMsg: ChatDisplayMessage = {
        id: turnId,
        role: 'user',
        created_at: nowIso,
        text: trimmed,
        turn_id: turnId,
        tool_calls: [],
      }

      const assistantPlaceholder: ChatDisplayMessage = {
        id: assistantPlaceholderId,
        role: 'assistant',
        created_at: nowIso,
        text: '',
        turn_id: turnId,
        tool_calls: [],
        liveTools: [],
        isStreaming: true,
      }

      setMessages((prev) => [...prev, userMsg, assistantPlaceholder])

      const controller = new AbortController()
      abortRef.current = controller

      let resolvedConversationId = requestedConversationId
      let receivedDone = false
      let receivedError = false
      let streamedText = ''
      let streamedPreview: CheckoutPreview | null = null
      let streamedOrder: OrderResponse | null = null
      const toolSteps: LiveToolStep[] = []

      const syncAssistant = () => {
        if (!isCurrentTurn()) return
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantPlaceholderId
              ? {
                  ...m,
                  text: streamedText,
                  preview: streamedPreview,
                  order: streamedOrder,
                  liveTools: [...toolSteps],
                  tool_calls: toolSteps.map((step) => ({
                    name: step.name,
                    ok: step.status === 'ok',
                    code: step.code ?? null,
                  })),
                }
              : m,
          ),
        )
      }

      try {
        const requestBody: {
          turn_id: string
          conversation_id?: string
          message: string
          approval_turn_id?: string
        } = {
          turn_id: turnId,
          conversation_id: requestedConversationId ?? undefined,
          message: trimmed,
        }
        if (approvalRef) {
          requestBody.approval_turn_id = approvalRef
        }
        const response = await openAuthenticatedStream('/api/chat', {
          method: 'POST',
          body: requestBody,
          signal: controller.signal,
        })

        await consumeSseStream(
          response,
          ({ event, data }) => {
            if (controller.signal.aborted || !isCurrentTurn()) return
            let parsed: Record<string, unknown>
            try {
              parsed = JSON.parse(data) as Record<string, unknown>
            } catch {
              return
            }

            switch (event) {
              case 'turn_started': {
                const payload = parsed as unknown as ChatTurnStartedEvent
                resolvedConversationId = payload.conversation_id
                setConversationId(payload.conversation_id)
                writeActiveConversationId(ownerId, payload.conversation_id)
                saveConversationMeta(ownerId, payload.conversation_id, trimmed)
                break
              }
              case 'tool_start': {
                const payload = parsed as unknown as ChatToolStartEvent
                const step: LiveToolStep = {
                  callId: payload.call_id,
                  name: payload.name,
                  label: humanizeToolName(payload.name),
                  status: 'running',
                }
                toolSteps.push(step)
                setLiveTools([...toolSteps])
                syncAssistant()
                break
              }
              case 'tool_result': {
                const payload = parsed as unknown as ChatToolResultEvent
                const idx = toolSteps.findIndex((s) => s.callId === payload.call_id)
                const friendlyErr = payload.ok ? null : describeToolError(payload.code)
                const updatedStep: LiveToolStep = {
                  callId: payload.call_id,
                  name: payload.name,
                  label: humanizeToolName(payload.name),
                  status: payload.ok
                    ? 'ok'
                    : friendlyErr?.status === 'blocked'
                      ? 'blocked'
                      : 'error',
                  code: payload.code ?? null,
                  errorMessage: friendlyErr?.message,
                  summary: payload.summary,
                }
                if (idx >= 0) {
                  toolSteps[idx] = updatedStep
                } else {
                  toolSteps.push(updatedStep)
                }
                setLiveTools([...toolSteps])
                syncAssistant()
                break
              }
              case 'cart_updated': {
                const payload = parsed as unknown as ChatCartUpdatedEvent
                if (payload.cart) {
                  queryClient.setQueryData<CartResponse>(CART_QUERY_KEY, previous => newerCart(previous, payload.cart!))
                } else if (payload.refresh_required) {
                  void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
                }
                break
              }
              case 'preview': {
                streamedPreview = parsed as unknown as CheckoutPreview
                setPendingPreview(streamedPreview)
                syncAssistant()
                break
              }
              case 'order_updated': {
                const payload = parsed as unknown as ChatOrderUpdatedEvent
                streamedOrder = payload.order
                setPendingPreview(null)
                queryClient.setQueryData(['order', payload.order.order_id], payload.order)
                void queryClient.invalidateQueries({ queryKey: ['orders'] })
                void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
                syncAssistant()
                break
              }
              case 'text_delta': {
                const payload = parsed as unknown as ChatTextDeltaEvent
                streamedText += payload.delta ?? ''
                syncAssistant()
                break
              }
              case 'done': {
                const payload = parsed as unknown as ChatDoneEvent
                receivedDone = true
                resolvedConversationId = payload.conversation_id
                setConversationId(payload.conversation_id)
                writeActiveConversationId(ownerId, payload.conversation_id)
                const completedToolCalls = toolSteps.map((step) => ({
                  name: step.name,
                  ok: step.status === 'ok',
                  code: step.code ?? null,
                }))
                const nextApprovalTurnId = isProposalMessage({
                  role: 'assistant',
                  preview: streamedPreview,
                  tool_calls: completedToolCalls,
                  text: streamedText,
                })
                  ? payload.turn_id
                  : null
                approvalTurnIdRef.current = nextApprovalTurnId
                setApprovalTurnId(nextApprovalTurnId)
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantPlaceholderId
                      ? {
                          ...m,
                          turn_id: payload.turn_id,
                          tool_calls: completedToolCalls,
                          isStreaming: false,
                          liveTools: [...toolSteps],
                        }
                      : m,
                  ),
                )
                break
              }
              case 'error': {
                const payload = parsed as unknown as ChatErrorEvent
                receivedError = true
                if (payload.conversation_id) {
                  resolvedConversationId = payload.conversation_id
                  setConversationId(payload.conversation_id)
                  writeActiveConversationId(ownerId, payload.conversation_id)
                  saveConversationMeta(ownerId, payload.conversation_id, trimmed)
                }
                setStreamError({
                  message: payload.message || 'Genie could not finish this reply.',
                  checkCart: Boolean(payload.check_cart),
                  code: payload.code,
                })
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantPlaceholderId
                      ? {
                          ...m,
                          text:
                            streamedText ||
                            payload.message ||
                            'Genie could not complete this reply.',
                          error_code: payload.code,
                          isStreaming: false,
                          liveTools: [...toolSteps],
                        }
                      : m,
                  ),
                )
                void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
                void queryClient.invalidateQueries({ queryKey: ['orders'] })
                break
              }
            }
          },
          controller.signal,
        )

        if (!isCurrentTurn()) return

        if (controller.signal.aborted) {
          if (resolvedConversationId) {
            void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
          }
          return
        }

        if (!receivedDone && !receivedError) {
          // Disconnected stream after turn claim: recover saved conversation rather than replaying
          setStreamError({
            message:
              'Connection dropped while Genie was replying. Checking your saved conversation and cart…',
            checkCart: true,
            code: 'STREAM_DISCONNECTED',
          })
          if (resolvedConversationId) {
            await recoverCurrentConversation(resolvedConversationId)
          }
        }
      } catch (err) {
        if (controller.signal.aborted || !isCurrentTurn()) return

        if (err instanceof ApiError) {
          setMessages((prev) =>
            prev.filter((m) => m.id !== userMsg.id && m.id !== assistantPlaceholderId),
          )
          if (err.status === 409 && err.code === 'STALE_APPROVAL') {
            pendingPreviewRef.current = null
            approvalTurnIdRef.current = null
            setPendingPreview(null)
            setApprovalTurnId(null)
            setStreamError({
              message: formatApiError(err),
              code: err.code,
              checkCart: true,
            })
            if (requestedConversationId) {
              setIsRecovering(true)
              try {
                await loadConversation(requestedConversationId, {
                  silent: true,
                  preserveError: true,
                  awaitRelated: true,
                })
              } finally {
                if (isCurrentTurn()) {
                  setIsRecovering(false)
                }
              }
            }
          } else {
            if (err.status === 409 || err.status === 422) {
              if (err.code === 'TURN_IN_PROGRESS' && requestedConversationId) {
                await recoverCurrentConversation(requestedConversationId)
              } else {
                pendingPreviewRef.current = previousPendingPreview
                approvalTurnIdRef.current = previousApprovalTurnId
                setPendingPreview(previousPendingPreview)
                setApprovalTurnId(previousApprovalTurnId)
              }
            }
            setStreamError({
              message: formatApiError(err),
              code: err.code,
              checkCart: err.code === 'TURN_ALREADY_SUBMITTED' || err.code === 'TURN_INTERRUPTED',
            })
          }
        } else {
          setStreamError({
            message:
              'The connection was interrupted. Please check your conversation and cart before sending another message.',
            checkCart: true,
            code: 'STREAM_INTERRUPTED',
          })
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantPlaceholderId
                ? {
                    ...m,
                    text: streamedText || 'Connection interrupted before Genie finished.',
                    isStreaming: false,
                    error_code: 'STREAM_INTERRUPTED',
                  }
                : m,
            ),
          )
          if (resolvedConversationId) {
            await recoverCurrentConversation(resolvedConversationId)
          }
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
        }
        if (isCurrentTurn()) {
          setIsStreaming(false)
          setLiveTools([])
        }
      }
    },
    [loadConversation, queryClient, recoverCurrentConversation, saveConversationMeta],
  )

  const clearPendingPreview = useCallback(() => {
    setPendingPreview(null)
  }, [])

  const disconnectStream = useCallback(() => {
    if (!abortRef.current) return
    abortRef.current.abort()
    abortRef.current = null
    setIsStreaming(false)
    setLiveTools([])
    setMessages(prev => prev.map(m => m.isStreaming ? { ...m, isStreaming: false, text: m.text || "Stopped waiting for updates." } : m))
    void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
    if (conversationIdRef.current) {
      setStreamError({
        message:
          'Stopped waiting for live updates. Genie may still finish in the background — click Refresh to check saved messages and your cart.',
        checkCart: true,
        code: 'LISTENING_STOPPED',
      })
    }
  }, [queryClient])

  // Expose logout helper safety via AuthContext clearing session storage
  const value = useMemo<GenieContextValue>(
    () => ({
      conversations,
      conversationId,
      messages,
      pendingPreview,
      approvalTurnId,
      draftInput,
      setDraftInput,
      isLoadingHistory,
      isStreaming,
      isRecovering,
      liveTools,
      streamError,
      sendMessage,
      loadConversation,
      startNewConversation,
      deleteSavedConversation,
      recoverCurrentConversation,
      clearPendingPreview,
      disconnectStream,
    }),
    [
      conversations,
      conversationId,
      messages,
      pendingPreview,
      approvalTurnId,
      draftInput,
      setDraftInput,
      isLoadingHistory,
      isStreaming,
      isRecovering,
      liveTools,
      streamError,
      sendMessage,
      loadConversation,
      startNewConversation,
      deleteSavedConversation,
      recoverCurrentConversation,
      clearPendingPreview,
      disconnectStream,
    ],
  )

  return <GenieContext.Provider value={value}>{children}</GenieContext.Provider>
}

export function useGenie(): GenieContextValue {
  const ctx = useContext(GenieContext)
  if (!ctx) throw new Error('useGenie must be used within GenieProvider')
  return ctx
}

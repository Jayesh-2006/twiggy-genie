import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowDown,
  ChevronRight,
  Clock,
  History,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  ReceiptText,
  RefreshCw,
  Send,
  ShoppingBag,
  Sparkles,
  Square,
  Trash2,
  UtensilsCrossed,
  Volume2,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useGenie } from '../contexts/GenieContext'
import { useToast } from '../contexts/ToastContext'
import { useCart } from '../hooks/useCart'
import { useGenieVoice } from '../hooks/useGenieVoice'
import { formatAllergen, formatDiet, formatPaise, formatRelativeTime } from '../lib/format'
import { CartPanel } from '../components/cart/CartPanel'
import { MessageBubble } from '../components/genie/MessageBubble'
import { Button } from '../components/ui/Button'
import { ChatHistorySkeleton, ErrorBanner } from '../components/ui/Feedback'

const STARTER_PROMPTS = [
  {
    title: 'Dinner under ₹400',
    prompt: 'Recommend dinner options in my city under ₹400',
    Icon: UtensilsCrossed,
  },
  {
    title: 'Quick meals under 30 min',
    prompt: 'Show me high-rated quick meals under 30 minutes',
    Icon: Clock,
  },
  {
    title: 'Check my cart',
    prompt: 'Check what is in my cart right now',
    Icon: ShoppingBag,
  },
  {
    title: 'Recent orders',
    prompt: 'Show my recent order history',
    Icon: ReceiptText,
  },
]

export function GeniePage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const { data: cart } = useCart()
  const location = useLocation()
  const navigate = useNavigate()
  const {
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
    streamError,
    sendMessage,
    loadConversation,
    startNewConversation,
    deleteSavedConversation,
    recoverCurrentConversation,
    disconnectStream,
  } = useGenie()

  const voice = useGenieVoice(
    draftInput,
    setDraftInput,
    conversationId,
    isStreaming || isRecovering || isLoadingHistory,
  )
  const latestReply = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === 'assistant' && !message.isStreaming && !message.error_code && message.text,
    )

  const [historyOpen, setHistoryOpen] = useState(false)
  const [mobileCartOpen, setMobileCartOpen] = useState(false)
  const [lookupId, setLookupId] = useState('')
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null)
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const [cartPulse, setCartPulse] = useState(false)

  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const isNearBottomRef = useRef(true)
  const prevMessageCountRef = useRef(0)
  const prevConversationIdRef = useRef<string | null>(conversationId)
  const prevCartVersionRef = useRef<number | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0
  const firstName = profile?.name?.trim().split(/\s+/)[0]
  const activeConversation = conversations.find((c) => c.id === conversationId)

  // Clear per-message playing indicator whenever speech playback ends
  useEffect(() => {
    if (!voice.speaking) {
      setPlayingMessageId(null)
    }
  }, [voice.speaking])

  // Subtle transient highlight when the shared cart updates while chatting
  useEffect(() => {
    if (!cart) return
    if (prevCartVersionRef.current !== null && cart.version !== prevCartVersionRef.current) {
      setCartPulse(true)
      const timer = window.setTimeout(() => setCartPulse(false), 1800)
      prevCartVersionRef.current = cart.version
      return () => window.clearTimeout(timer)
    }
    prevCartVersionRef.current = cart.version
  }, [cart?.version])

  // Auto-grow composer textarea smoothly up to 144px
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 144)
    el.style.height = `${nextHeight}px`
  }, [draftInput])

  // Launch prompt passed from Explore page search bar (clears route state so navigation never re-sends it)
  useEffect(() => {
    const initialPrompt = (location.state as { initialPrompt?: string } | null)?.initialPrompt
    if (!initialPrompt) return
    navigate('/genie', { replace: true, state: null })
    if (isStreaming || isLoadingHistory) {
      setDraftInput(initialPrompt)
      showToast(
        isStreaming
          ? 'Genie is finishing your previous reply — your message is ready below.'
          : 'Loading your previous chat — your message is ready below.',
        'info',
      )
    } else {
      void sendMessage(initialPrompt)
    }
  }, [location.state, navigate, isStreaming, isLoadingHistory, sendMessage, setDraftInput, showToast])

  const scrollToBottom = (behavior: ScrollBehavior = 'auto') => {
    const el = scrollContainerRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
    isNearBottomRef.current = true
    setShowJumpToLatest(false)
  }

  const handleScroll = () => {
    const el = scrollContainerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distanceFromBottom < 120
    isNearBottomRef.current = nearBottom
    setShowJumpToLatest(!nearBottom && messages.length > 0)
  }

  // Smart auto-scroll: snap immediately on conversation switch, smooth on new user turns,
  // instant follow during streaming deltas — and never yank users who scrolled up to read.
  useEffect(() => {
    const switchedConversation = prevConversationIdRef.current !== conversationId
    const addedNewMessage = messages.length > prevMessageCountRef.current

    if (switchedConversation) {
      prevConversationIdRef.current = conversationId
      prevMessageCountRef.current = messages.length
      if (messages.length > 0) {
        requestAnimationFrame(() => scrollToBottom('auto'))
      } else {
        setShowJumpToLatest(false)
      }
      return
    }

    if (messages.length === 0) {
      prevMessageCountRef.current = 0
      setShowJumpToLatest(false)
      return
    }

    if (isNearBottomRef.current) {
      scrollToBottom(addedNewMessage && !isStreaming ? 'smooth' : 'auto')
    } else if (addedNewMessage) {
      const last = messages[messages.length - 1]
      if (last?.role === 'user') {
        scrollToBottom('smooth')
      } else {
        setShowJumpToLatest(true)
      }
    }

    prevMessageCountRef.current = messages.length
  }, [messages, conversationId, isStreaming])

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault()
    const trimmed = draftInput.trim()
    if (!trimmed || isStreaming || isLoadingHistory || voice.listening) return
    setDraftInput('')
    isNearBottomRef.current = true
    void sendMessage(trimmed)
    textareaRef.current?.focus()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const handleResumeById = (e: FormEvent) => {
    e.preventDefault()
    const cleaned = lookupId.trim()
    if (!cleaned) return
    setLookupId('')
    setHistoryOpen(false)
    void loadConversation(cleaned)
  }

  const handleTogglePlayReply = (messageId: string, text: string) => {
    if (voice.speaking && playingMessageId === messageId) {
      voice.stopPlayback()
      setPlayingMessageId(null)
      return
    }
    setPlayingMessageId(messageId)
    voice.play(text)
  }

  // Only the latest assistant message carrying a preview can host the active pending approval buttons
  const lastPreviewMessage = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && Boolean(m.preview))
  const activePreviewTurnId =
    lastPreviewMessage && approvalTurnId === lastPreviewMessage.turn_id
      ? lastPreviewMessage.turn_id
      : null

  const currentProfileVersion = cart
    ? Math.max(cart.profile_version, profile?.version ?? 0)
    : null

  const isPendingPreviewStale = Boolean(
    pendingPreview &&
      cart &&
      currentProfileVersion !== null &&
      (pendingPreview.summary.version !== cart.version ||
        pendingPreview.summary.profile_version !== currentProfileVersion),
  )

  const voiceBusy = isStreaming || isRecovering || isLoadingHistory

  return (
    <div className="mx-auto flex h-full max-w-7xl flex-col overflow-hidden lg:flex-row">
      {/* Collapsible conversation sidebar / mobile drawer */}
      {historyOpen && (
        <aside className="fixed inset-0 z-50 flex bg-[#1f1a17]/40 backdrop-blur-[1px] lg:static lg:z-auto lg:w-68 lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none">
          <div className="flex h-full w-80 max-w-[85vw] flex-col border-r border-[#e8e0d3] bg-white lg:w-68">
            <div className="flex min-h-[60px] items-center justify-between border-b border-[#efe9df] px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold text-[#1f1a17]">Chats</h2>
                {conversations.length > 0 && (
                  <span className="rounded-full bg-[#f2ece2] px-1.5 py-0.5 text-[10px] font-semibold text-[#5a5048] tabular-nums">
                    {conversations.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close conversation history"
                className="rounded-lg p-1.5 text-[#6b6057] transition hover:bg-[#f2ece2] hover:text-[#1f1a17]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3">
              <Button
                variant="dark"
                size="sm"
                className="w-full"
                disabled={isStreaming}
                icon={<MessageSquarePlus className="h-4 w-4" />}
                onClick={() => {
                  startNewConversation()
                  setHistoryOpen(false)
                }}
              >
                New chat
              </Button>
            </div>

            <div className="soft-scroll flex-1 space-y-1 overflow-y-auto px-2.5 pb-3">
              {conversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                  <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#f5efe6] text-[#867b72]">
                    <MessageSquare className="h-4 w-4" />
                  </div>
                  <p className="text-xs font-medium text-[#1f1a17]">No recent chats yet</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#867b72]">
                    Chats you start on this device will show up here.
                  </p>
                </div>
              ) : (
                conversations.map((conv) => {
                  const isActive = conv.id === conversationId
                  return (
                    <div
                      key={conv.id}
                      className={`group relative flex items-start justify-between gap-1.5 rounded-xl border-l-2 px-3 py-2.5 transition ${
                        isActive
                          ? 'border-[#e85d26] bg-[#fff1e9]/85 text-[#1f1a17]'
                          : 'border-transparent text-[#5a5048] hover:bg-[#f5efe6]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryOpen(false)
                          void loadConversation(conv.id)
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`truncate text-xs ${
                            isActive ? 'font-semibold text-[#1f1a17]' : 'font-medium text-[#2c2520]'
                          }`}
                        >
                          {conv.title}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#867b72] tabular-nums">
                          {formatRelativeTime(conv.updatedAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSavedConversation(conv.id)}
                        aria-label={`Remove ${conv.title} from list`}
                        className="rounded-md p-1 text-[#9a8e82] opacity-60 transition hover:bg-[#fef0ee] hover:text-[#b42318] focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })
              )}
            </div>

            <details className="group border-t border-[#efe9df] px-3 py-2.5">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-medium text-[#6b6057] transition hover:text-[#1f1a17] [&::-webkit-details-marker]:hidden">
                <span>Open saved chat by code</span>
                <ChevronRight className="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-90" />
              </summary>
              <form onSubmit={handleResumeById} className="mt-2 space-y-1.5">
                <label htmlFor="resume-conv-id" className="sr-only">
                  Saved chat code
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="resume-conv-id"
                    type="text"
                    value={lookupId}
                    onChange={(e) => setLookupId(e.target.value)}
                    placeholder="Paste chat code"
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs focus:border-[#e85d26] focus:bg-white focus:outline-none"
                  />
                  <Button type="submit" size="sm" variant="secondary">
                    Open
                  </Button>
                </div>
              </form>
            </details>
          </div>
          <div className="flex-1 lg:hidden" onClick={() => setHistoryOpen(false)} aria-hidden="true" />
        </aside>
      )}

      {/* Main chat pane */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#faf7f2] lg:border-r lg:border-[#e8e0d3]">
        {/* Chat header */}
        <div className="flex min-h-[60px] items-center justify-between gap-2 border-b border-[#e8e0d3] bg-white px-3.5 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              aria-label="Toggle conversations"
              aria-expanded={historyOpen}
              className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                historyOpen
                  ? 'border-[#1f1a17] bg-[#1f1a17] text-white'
                  : 'border-[#dfd6c8] bg-white text-[#5a5048] hover:bg-[#f2ece2] hover:text-[#1f1a17]'
              }`}
            >
              <History className="h-4 w-4" />
              {!historyOpen && conversations.length > 0 && (
                <span
                  className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#e85d26] px-1 text-[9px] font-bold text-white tabular-nums"
                  aria-hidden="true"
                >
                  {conversations.length > 9 ? '9+' : conversations.length}
                </span>
              )}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 shrink-0 text-[#e85d26]" />
                <h1 className="font-display truncate text-sm font-bold text-[#1f1a17] sm:text-[15px]">
                  {activeConversation ? activeConversation.title : 'Genie'}
                </h1>
              </div>
              <p className="truncate text-[11px] text-[#6b6057]">
                {isStreaming
                  ? 'Working on your reply…'
                  : isRecovering
                    ? 'Syncing chat and cart…'
                    : conversationId
                      ? 'Synced with your cart'
                      : 'Your personal food-ordering assistant'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {conversationId && (
              <Button
                variant="ghost"
                size="sm"
                loading={isRecovering}
                disabled={isStreaming}
                onClick={() => void recoverCurrentConversation(conversationId)}
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                title="Refresh chat and cart"
                aria-label="Sync chat and cart"
              >
                <span className="hidden sm:inline">Sync</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={isStreaming}
              onClick={startNewConversation}
              icon={<MessageSquarePlus className="h-3.5 w-3.5" />}
              aria-label="Start new chat"
            >
              <span className="hidden sm:inline">New chat</span>
            </Button>
            {/* Mobile live cart trigger */}
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              aria-label={`Open live cart, ${itemCount} items`}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#e85d26] px-2.5 text-xs font-semibold text-white transition hover:bg-[#cf4c19] lg:hidden ${
                cartPulse ? 'animate-cart-bump ring-2 ring-[#f7c7b1]' : ''
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span className="tabular-nums">
                {itemCount > 0 && cart ? `${itemCount} · ${formatPaise(cart.total_paise)}` : 'Cart'}
              </span>
            </button>
          </div>
        </div>

        {/* Message stream */}
        <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="soft-scroll flex-1 overflow-y-auto px-3.5 py-5 sm:px-6"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {isLoadingHistory ? (
              <ChatHistorySkeleton />
            ) : messages.length === 0 ? (
              <div className="animate-fade-in-up flex flex-col items-center justify-center py-6 text-center sm:py-12">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1f1a17] text-[#ffd9a0] shadow-xs">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17] sm:text-[26px]">
                  {firstName ? `Hi ${firstName}, what sounds good?` : 'What sounds good today?'}
                </h2>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#6b6057]">
                  Ask Genie to find dishes, edit your cart, or place an order — every suggestion
                  follows your saved preferences.
                </p>

                {profile && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                    <span className="rounded-full border border-[#e5dccf] bg-white px-2.5 py-1 font-medium text-[#5a5048]">
                      {profile.city}
                    </span>
                    <span className="rounded-full border border-[#bde0cb] bg-[#e9f5ee] px-2.5 py-1 font-medium text-[#17643e]">
                      {formatDiet(profile.diet)}
                    </span>
                    {profile.allergens.map((allergen) => (
                      <span
                        key={allergen}
                        className="rounded-full border border-[#e5dccf] bg-white px-2.5 py-1 font-medium text-[#5a5048]"
                      >
                        No {formatAllergen(allergen)}
                      </span>
                    ))}
                    {profile.default_budget_paise != null && (
                      <span className="rounded-full border border-[#f7c7b1] bg-[#fff1e9] px-2.5 py-1 font-medium text-[#c24616] tabular-nums">
                        Budget ≤ {formatPaise(profile.default_budget_paise)}
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-7 grid w-full max-w-xl gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map(({ title, prompt, Icon }) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isStreaming || isLoadingHistory}
                      onClick={() => void sendMessage(prompt)}
                      className="group flex items-start gap-3 rounded-2xl border border-[#e5dccf] bg-white p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-[#e85d26] hover:bg-[#fffaf6] disabled:opacity-50"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#faf7f2] text-[#e85d26] transition-colors group-hover:bg-[#fff1e9]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-[#1f1a17]">{title}</span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-[#6b6057]">
                          {prompt}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  activePendingPreview={pendingPreview}
                  isLastAssistantPreview={
                    msg.id === lastPreviewMessage?.id && approvalTurnId === msg.turn_id
                  }
                  isPreviewStale={isPendingPreviewStale}
                  actionsDisabled={voiceBusy}
                  canSpeak={voice.canSpeak && !voice.listening}
                  isPlaying={voice.speaking && playingMessageId === msg.id}
                  onToggleSpeak={handleTogglePlayReply}
                  onApprovePreview={() =>
                    void sendMessage('yes', { approvalTurnId: msg.turn_id })
                  }
                  onDeclinePreview={() =>
                    void sendMessage('no', { approvalTurnId: msg.turn_id })
                  }
                />
              ))
            )}

            {streamError && (
              <ErrorBanner
                tone={streamError.code === 'LISTENING_STOPPED' ? 'warning' : 'error'}
                title={streamError.checkCart ? 'Check your chat & cart' : 'Genie notice'}
                message={streamError.message}
                action={
                  conversationId ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={isRecovering}
                      onClick={() => void recoverCurrentConversation(conversationId)}
                    >
                      Refresh
                    </Button>
                  ) : undefined
                }
              />
            )}
          </div>
        </div>

        {/* Floating Jump-to-latest pill when scrolled up */}
        {showJumpToLatest && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
            <button
              type="button"
              onClick={() => scrollToBottom('smooth')}
              className="pointer-events-auto animate-fade-in-up inline-flex items-center gap-1.5 rounded-full border border-[#dfd6c8] bg-white px-3 py-1.5 text-xs font-medium text-[#1f1a17] shadow-md shadow-[#1f1a17]/10 transition hover:border-[#e85d26] hover:text-[#e85d26]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              Latest
            </button>
          </div>
        )}
        </div>

        {/* Composer */}
        <div className="border-t border-[#e8e0d3] bg-white px-3 py-2.5 sm:px-6 sm:py-3">
          <form onSubmit={handleSubmit} className="mx-auto max-w-3xl space-y-2">
            {pendingPreview && activePreviewTurnId && !isStreaming && !isLoadingHistory && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#f1d59c] bg-[#fef4df] px-3 py-2 text-xs text-[#7a4706]">
                <span className="font-medium">
                  {pendingPreview.approval_stage === 2
                    ? 'Final step: confirm to place your order above ₹2,000.'
                    : pendingPreview.requires_additional_approval
                      ? 'Step 1 of 2: approve to review final confirmation (>₹2,000).'
                      : 'Ready to place this order? Confirm below.'}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={isPendingPreviewStale || isRecovering}
                    onClick={() =>
                      void sendMessage('yes', { approvalTurnId: activePreviewTurnId })
                    }
                    className="rounded-lg bg-[#e85d26] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#cf4c19] disabled:opacity-40"
                  >
                    {pendingPreview.requires_additional_approval &&
                    pendingPreview.approval_stage === 1
                      ? 'Approve step 1'
                      : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={isRecovering}
                    onClick={() =>
                      void sendMessage('no', { approvalTurnId: activePreviewTurnId })
                    }
                    className="rounded-lg border border-[#e0c794] bg-white px-2.5 py-1 text-xs font-medium text-[#7a4706] transition hover:bg-[#fffaf0] disabled:opacity-40"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

            {/* Unified composer surface */}
            <div
              className={`rounded-2xl border bg-[#faf7f2] transition ${
                voice.listening
                  ? 'animate-listening-ring border-[#e85d26] bg-[#fffaf6]'
                  : 'border-[#dfd6c8] focus-within:border-[#e85d26] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#e85d26]/12'
              }`}
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={draftInput}
                onChange={(e) => setDraftInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isStreaming}
                placeholder={
                  voice.listening
                    ? 'Listening… speak your order'
                    : isStreaming
                      ? 'Genie is replying…'
                      : 'Ask for dishes, swap items, or check out…'
                }
                aria-label="Message Genie"
                className="soft-scroll block max-h-36 min-h-[44px] w-full resize-none overflow-y-auto bg-transparent px-3.5 pb-1.5 pt-2.5 text-sm leading-relaxed text-[#1f1a17] placeholder:text-[#867b72] focus:outline-none disabled:opacity-70"
              />

              {/* Integrated bottom action bar */}
              <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!voice.canListen || voiceBusy}
                    onClick={voice.toggleRecognition}
                    aria-label={voice.listening ? 'Stop listening' : 'Dictate message'}
                    title={
                      !voice.canListen
                        ? 'Dictation is not available in this browser'
                        : voice.listening
                          ? 'Stop listening'
                          : 'Voice dictation (uses your browser’s speech service)'
                    }
                    className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      voice.listening
                        ? 'border-[#e85d26] bg-[#e85d26] text-white hover:bg-[#cf4c19]'
                        : 'border-[#e5dccf] bg-white text-[#5a5048] hover:border-[#cfc3b1] hover:text-[#1f1a17]'
                    }`}
                  >
                    {voice.listening ? (
                      <>
                        <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Dictate</span>
                      </>
                    )}
                  </button>

                  <select
                    aria-label="Voice language"
                    value={voice.language}
                    onChange={(event) => voice.setLanguage(event.target.value)}
                    disabled={voice.listening || voice.speaking}
                    className="h-8 rounded-xl border border-[#e5dccf] bg-white px-2.5 text-xs font-medium text-[#5a5048] transition hover:border-[#cfc3b1] focus:border-[#e85d26] focus:outline-none disabled:opacity-50"
                  >
                    <option value="en-IN">EN</option>
                    <option value="hi-IN">हिन्दी</option>
                  </select>

                  {voice.canSpeak && (
                    <>
                      <select
                        aria-label="Playback voice"
                        value={
                          voice.voices.some((item) => item.voiceURI === voice.voiceURI)
                            ? voice.voiceURI
                            : ''
                        }
                        onChange={(event) => voice.selectVoice(event.target.value)}
                        disabled={voice.speaking || voice.listening}
                        className="hidden h-8 max-w-[144px] rounded-xl border border-[#e5dccf] bg-white px-2.5 text-xs text-[#5a5048] transition hover:border-[#cfc3b1] focus:border-[#e85d26] focus:outline-none disabled:opacity-50 sm:block"
                      >
                        <option value="">Auto voice</option>
                        {voice.voices.map((item) => (
                          <option key={item.voiceURI} value={item.voiceURI}>
                            {item.name} ({item.lang})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={!latestReply || voice.listening || voiceBusy}
                        onClick={() => {
                          if (voice.speaking) {
                            voice.stopPlayback()
                            setPlayingMessageId(null)
                          } else if (latestReply) {
                            handleTogglePlayReply(latestReply.id, latestReply.text)
                          }
                        }}
                        aria-label={voice.speaking ? 'Stop playback' : 'Play latest reply'}
                        title={voice.speaking ? 'Stop playback' : 'Play latest reply'}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                          voice.speaking
                            ? 'border-[#f7c7b1] bg-[#fff1e9] text-[#c24616]'
                            : 'border-[#e5dccf] bg-white text-[#5a5048] hover:border-[#cfc3b1] hover:text-[#1f1a17]'
                        }`}
                      >
                        {voice.speaking ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        <span className="hidden md:inline">
                          {voice.speaking ? 'Stop' : 'Play reply'}
                        </span>
                      </button>
                    </>
                  )}
                </div>

                {isStreaming ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={disconnectStream}
                    icon={<Square className="h-3 w-3 fill-current" />}
                    title="Stop waiting for live updates"
                    className="h-9 shrink-0 rounded-xl px-3.5"
                  >
                    Stop
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!draftInput.trim() || voice.listening || isLoadingHistory}
                    icon={<Send className="h-3.5 w-3.5" />}
                    aria-label="Send message"
                    className="h-9 shrink-0 rounded-xl px-3.5"
                  >
                    <span className="hidden sm:inline">Send</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-1 text-[11px] text-[#867b72]">
              <span role="status" className={voice.listening ? 'font-medium text-[#c24616]' : ''}>
                {voice.notice ||
                  (voice.listening
                    ? `Listening in ${voice.language === 'hi-IN' ? 'Hindi' : 'English'}… speak now`
                    : !voice.canListen
                      ? 'Voice dictation isn’t available here — type instead.'
                      : 'Enter to send · Shift+Enter for new line')}
              </span>
              <span className="hidden text-[10px] sm:inline">
                Don’t share passwords in chat.
              </span>
            </div>
          </form>
        </div>
      </div>

      {/* Desktop persistent live cart rail */}
      <aside className="hidden w-[332px] shrink-0 flex-col bg-white lg:flex xl:w-[364px]">
        <div className="flex min-h-[60px] flex-col justify-center border-b border-[#efe9df] px-5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#1f1a17]">Live Cart</h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                cartPulse
                  ? 'animate-cart-bump bg-[#fff1e9] text-[#c24616]'
                  : 'text-[#1e7a4c]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${cartPulse ? 'bg-[#e85d26]' : 'bg-[#1e7a4c]'}`}
              />
              {cartPulse ? 'Updated' : 'Synced'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#6b6057]">
            Shared with Explore and updates automatically
          </p>
        </div>
        <div className="soft-scroll flex-1 overflow-y-auto px-5 py-4">
          <CartPanel compact />
        </div>
      </aside>

      {/* Mobile collapsible cart sheet */}
      {mobileCartOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-[#1f1a17]/45 backdrop-blur-[1px] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Live cart"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileCartOpen(false)
          }}
        >
          <div className="animate-slide-up-sheet flex max-h-[82dvh] w-full flex-col rounded-t-2xl bg-white shadow-2xl">
            <div className="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-[#dfd6c8]" />
            </div>
            <div className="flex items-center justify-between border-b border-[#efe9df] px-5 pb-3.5 pt-1.5">
              <div>
                <h2 className="font-display text-base font-bold text-[#1f1a17]">Live Cart</h2>
                <p className="text-xs text-[#6b6057]">Updates automatically as you chat</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                aria-label="Close live cart"
                className="rounded-lg p-1.5 text-[#6b6057] transition hover:bg-[#f2ece2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="soft-scroll flex-1 overflow-y-auto px-5 py-4">
              <CartPanel compact onNavigate={() => setMobileCartOpen(false)} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

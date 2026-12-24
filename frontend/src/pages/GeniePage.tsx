import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  History,
  MessageSquarePlus,
  Mic,
  RefreshCw,
  Send,
  ShoppingBag,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useGenie } from '../contexts/GenieContext'
import { useToast } from '../contexts/ToastContext'
import { useCart } from '../hooks/useCart'
import { useGenieVoice } from '../hooks/useGenieVoice'
import { formatDateTime, formatPaise } from '../lib/format'
import { CartPanel } from '../components/cart/CartPanel'
import { MessageBubble } from '../components/genie/MessageBubble'
import { Button } from '../components/ui/Button'
import { ErrorBanner, Spinner } from '../components/ui/Feedback'

const STARTER_PROMPTS = [
  'Recommend dinner options in my city under ₹400',
  'Show me high-rated quick meals under 30 minutes',
  'Check what is in my cart right now',
  'Show my recent order history',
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
  const voice = useGenieVoice(draftInput, setDraftInput, conversationId, isStreaming || isRecovering || isLoadingHistory)
  const latestReply = [...messages].reverse().find((message) => message.role === 'assistant' && !message.isStreaming && !message.error_code && message.text)

  const [historyOpen, setHistoryOpen] = useState(false)
  const [mobileCartOpen, setMobileCartOpen] = useState(false)
  const [lookupId, setLookupId] = useState('')
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0

  // Launch prompt passed from Explore page search bar (clears route state so navigation never re-sends it)
  useEffect(() => {
    const initialPrompt = (location.state as { initialPrompt?: string } | null)?.initialPrompt
    if (!initialPrompt) return
    navigate('/genie', { replace: true, state: null })
    if (isStreaming) {
      setDraftInput(initialPrompt)
      showToast('Genie is finishing your previous reply — your message is ready below.', 'info')
    } else {
      void sendMessage(initialPrompt)
    }
  }, [location.state, navigate, isStreaming, sendMessage, setDraftInput, showToast])

  // Auto-scroll chat to newest message/delta
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault()
    const trimmed = draftInput.trim()
    if (!trimmed || isStreaming || voice.listening) return
    setDraftInput('')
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

  // Only the latest assistant message carrying a preview can host the active pending approval buttons
  const lastPreviewMessageId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && Boolean(m.preview))?.id

  const isPendingPreviewStale = Boolean(
    pendingPreview &&
      cart &&
      profile &&
      (pendingPreview.summary.version !== cart.version ||
        pendingPreview.summary.profile_version !== profile.version),
  )

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem-4rem)] max-w-7xl flex-col overflow-hidden md:h-[calc(100vh-4rem)] lg:flex-row">
      {/* Desktop collapsible conversation list / drawer */}
      {historyOpen && (
        <aside className="fixed inset-0 z-50 flex bg-[#1f1a17]/40 backdrop-blur-[1px] lg:static lg:z-auto lg:w-72 lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none">
          <div className="flex h-full w-80 max-w-[85vw] flex-col border-r border-[#e8e0d3] bg-white lg:w-72">
            <div className="flex items-center justify-between border-b border-[#efe9df] px-4 py-3.5">
              <h2 className="font-display text-sm font-bold text-[#1f1a17]">Conversations</h2>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close conversation history"
                className="rounded-lg p-1 text-[#6b6057] hover:bg-[#f2ece2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3">
              <Button
                variant="dark"
                size="sm"
                className="w-full"
                icon={<MessageSquarePlus className="h-4 w-4" />}
                onClick={() => {
                  startNewConversation()
                  setHistoryOpen(false)
                }}
              >
                New conversation
              </Button>
            </div>

            <div className="soft-scroll flex-1 space-y-1 overflow-y-auto px-3 pb-3">
              {conversations.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-[#867b72]">
                  Your recent Genie conversations on this device appear here for recovery.
                </p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`group flex items-start justify-between gap-2 rounded-xl px-3 py-2.5 transition ${
                      conv.id === conversationId
                        ? 'bg-[#fff1e9] text-[#1f1a17]'
                        : 'hover:bg-[#f5efe6] text-[#5a5048]'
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
                      <p className="truncate text-xs font-medium text-[#1f1a17]">{conv.title}</p>
                      <p className="mt-0.5 text-[10px] text-[#867b72]">
                        {formatDateTime(conv.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSavedConversation(conv.id)}
                      aria-label={`Remove ${conv.title} from list`}
                      className="rounded p-1 text-[#9a8e82] opacity-0 transition hover:bg-[#fef0ee] hover:text-[#b42318] group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleResumeById} className="border-t border-[#efe9df] p-3">
              <label htmlFor="resume-conv-id" className="block text-[11px] font-medium text-[#6b6057]">
                Resume by conversation ID
              </label>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  id="resume-conv-id"
                  type="text"
                  value={lookupId}
                  onChange={(e) => setLookupId(e.target.value)}
                  placeholder="UUID"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs focus:border-[#e85d26] focus:outline-none"
                />
                <Button type="submit" size="sm" variant="secondary">
                  Load
                </Button>
              </div>
            </form>
          </div>
          <div className="flex-1 lg:hidden" onClick={() => setHistoryOpen(false)} aria-hidden="true" />
        </aside>
      )}

      {/* Main chat pane */}
      <div className="flex min-h-0 flex-1 flex-col border-r border-[#e8e0d3] bg-[#faf7f2]">
        {/* Chat header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#e8e0d3] bg-white px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              aria-label="Toggle conversations"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                historyOpen
                  ? 'border-[#1f1a17] bg-[#1f1a17] text-white'
                  : 'border-[#dfd6c8] bg-white text-[#5a5048] hover:bg-[#f2ece2]'
              }`}
            >
              <History className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 shrink-0 text-[#e85d26]" />
                <h1 className="font-display truncate text-sm font-bold text-[#1f1a17] sm:text-base">
                  Genie Assistant
                </h1>
              </div>
              <p className="truncate text-[11px] text-[#6b6057]">
                {isStreaming
                  ? 'Working on your request…'
                  : conversationId
                    ? 'Active conversation · synced with your cart'
                    : 'Ask for dishes, edit your cart, or check out'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {conversationId && (
              <Button
                variant="ghost"
                size="sm"
                loading={isRecovering}
                disabled={isStreaming}
                onClick={() => void recoverCurrentConversation(conversationId)}
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                title="Refresh conversation & cart state"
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
            >
              <span className="hidden sm:inline">New</span>
            </Button>
            {/* Mobile cart sheet trigger */}
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              aria-label={`Open live cart, ${itemCount} items`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#e85d26] px-2.5 text-xs font-semibold text-white lg:hidden"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span className="tabular-nums">
                {itemCount > 0 && cart ? `${itemCount} · ${formatPaise(cart.total_paise)}` : 'Cart'}
              </span>
            </button>
          </div>
        </div>

        {/* Message stream */}
        <div className="soft-scroll flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {isLoadingHistory ? (
              <Spinner label="Recovering conversation history…" />
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center sm:py-12">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1f1a17] text-[#ffd9a0] shadow-sm">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="font-display text-xl font-bold text-[#1f1a17] sm:text-2xl">
                  Order with Genie
                </h2>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#6b6057]">
                  Ask for meal ideas, swap items, update quantities, or check out — everything stays
                  in sync with your cart.
                </p>

                <div className="mt-6 grid w-full max-w-xl gap-2 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isStreaming}
                      onClick={() => void sendMessage(prompt)}
                      className="rounded-xl border border-[#e3dacb] bg-white px-3.5 py-3 text-left text-xs font-medium text-[#1f1a17] shadow-xs transition hover:border-[#e85d26] hover:bg-[#fff9f5]"
                    >
                      {prompt}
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
                  isLastAssistantPreview={msg.id === lastPreviewMessageId}
                  isPreviewStale={isPendingPreviewStale}
                  actionsDisabled={isStreaming || isRecovering}
                  onApprovePreview={() => void sendMessage('yes')}
                  onDeclinePreview={() => void sendMessage('no')}
                />
              ))
            )}

            {streamError && (
              <ErrorBanner
                tone={streamError.code === 'LISTENING_STOPPED' ? 'warning' : 'error'}
                title={streamError.checkCart ? 'Check cart & conversation state' : 'Genie notice'}
                message={streamError.message}
                action={
                  conversationId ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={isRecovering}
                      onClick={() => void recoverCurrentConversation(conversationId)}
                    >
                      Recover
                    </Button>
                  ) : undefined
                }
              />
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-[#e8e0d3] bg-white px-4 py-3 sm:px-6">
          <form onSubmit={handleSubmit} className="mx-auto max-w-3xl space-y-2">
            {pendingPreview && !isStreaming && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#f1d59c] bg-[#fef4df] px-3 py-2 text-xs text-[#7a4706]">
                <span>
                  {pendingPreview.approval_stage === 2
                    ? 'Awaiting final high-value confirmation (>₹2,000).'
                    : pendingPreview.requires_additional_approval
                      ? 'Awaiting step 1 confirmation for high-value order (>₹2,000).'
                      : 'Awaiting your confirmation to place the previewed order.'}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={isPendingPreviewStale || isRecovering}
                    onClick={() => void sendMessage('yes')}
                    className="rounded-lg bg-[#e85d26] px-2.5 py-1 font-semibold text-white hover:bg-[#cf4c19] disabled:opacity-40"
                  >
                    Reply “yes”
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendMessage('no')}
                    className="rounded-lg border border-[#e0c794] bg-white px-2.5 py-1 font-medium text-[#7a4706] hover:bg-[#fffaf0]"
                  >
                    Reply “no”
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draftInput}
                onChange={(e) => setDraftInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isStreaming}
                placeholder={
                  isStreaming
                    ? 'Genie is working on your request…'
                    : 'Message Genie (e.g. "Add 1 Masala Dosa", "Swap it for Idli", "checkout")…'
                }
                aria-label="Message Genie"
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3.5 py-2.5 text-sm text-[#1f1a17] placeholder:text-[#867b72] focus:border-[#e85d26] focus:bg-white focus:outline-none disabled:opacity-70"
              />
              {isStreaming ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  onClick={disconnectStream}
                  icon={<Square className="h-3.5 w-3.5 fill-current" />}
                  title="Stop waiting for live updates"
                >
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="lg"
                  disabled={!draftInput.trim() || voice.listening}
                  icon={<Send className="h-4 w-4" />}
                >
                  Send
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6b6057]">
              <select aria-label="Voice language" value={voice.language} onChange={(event) => voice.setLanguage(event.target.value)}
                disabled={voice.listening || voice.speaking} className="h-8 rounded-lg border border-[#dfd6c8] bg-white px-2">
                <option value="en-IN">English</option>
                <option value="hi-IN">हिन्दी (Hindi)</option>
              </select>
              {voice.canSpeak && (
                <select aria-label="Playback voice" value={voice.voices.some((item) => item.voiceURI === voice.voiceURI) ? voice.voiceURI : ''}
                  onChange={(event) => voice.selectVoice(event.target.value)} disabled={voice.speaking || voice.listening}
                  className="h-8 max-w-44 rounded-lg border border-[#dfd6c8] bg-white px-2">
                  <option value="">Auto voice</option>
                  {voice.voices.map((item) => <option key={item.voiceURI} value={item.voiceURI}>{item.name} ({item.lang})</option>)}
                </select>
              )}
              <Button variant="secondary" size="sm" disabled={!voice.canListen || isStreaming || isRecovering || isLoadingHistory}
                onClick={voice.toggleRecognition} icon={voice.listening ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}>
                {voice.listening ? 'Stop listening' : 'Dictate'}
              </Button>
              <Button variant="secondary" size="sm" disabled={!voice.canSpeak || !latestReply || voice.listening || isStreaming || isRecovering || isLoadingHistory}
                icon={voice.speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                onClick={() => voice.speaking ? voice.stopPlayback() : latestReply && voice.play(latestReply.text)}>
                {voice.speaking ? 'Stop playback' : 'Play latest reply'}
              </Button>
              <span role="status" className="text-[11px]">
                {voice.notice || (voice.listening ? 'Listening…' : !voice.canListen ? 'Dictation unavailable. You can still type.' : !voice.canSpeak ? 'Playback unavailable.' : '')}
              </span>
            </div>
            <p className="text-[10px] text-[#867b72]">
              Enter to send · Shift+Enter for newline · Never share passwords or auth tokens in chat. Dictation may use your browser’s speech service.
            </p>
          </form>
        </div>
      </div>

      {/* Desktop persistent live cart rail */}
      <aside className="hidden w-[340px] shrink-0 flex-col bg-white lg:flex xl:w-[370px]">
        <div className="border-b border-[#efe9df] px-5 py-3.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#1f1a17]">Live Cart</h2>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1e7a4c]">
              <span className="h-2 w-2 rounded-full bg-[#1e7a4c]" />
              Synced
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#6b6057]">
            Updates automatically as you browse or chat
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
          <div className="flex max-h-[85vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#efe9df] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#1f1a17]">Live Cart</h2>
                <p className="text-xs text-[#6b6057]">Updates automatically</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                aria-label="Close live cart"
                className="rounded-lg p-1.5 text-[#6b6057] hover:bg-[#f2ece2]"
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

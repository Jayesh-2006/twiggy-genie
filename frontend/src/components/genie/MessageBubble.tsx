import { Sparkles, User } from 'lucide-react'
import type { ChatDisplayMessage } from '../../hooks/useGenieChat'
import { formatTimeOnly } from '../../lib/format'
import type { CheckoutPreview } from '../../types/api'
import { CheckoutPreviewCard } from './CheckoutPreviewCard'
import { OrderCard } from './OrderCard'
import { ToolActivityList } from './ToolActivityList'

interface MessageBubbleProps {
  message: ChatDisplayMessage
  activePendingPreview: CheckoutPreview | null
  isLastAssistantPreview: boolean
  isPreviewStale: boolean
  actionsDisabled: boolean
  onApprovePreview: () => void
  onDeclinePreview: () => void
}

/** Safe text renderer supporting simple bold (**text**) and line breaks without raw HTML. */
function renderSafeText(text: string) {
  const lines = text.split('\n')
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g)
    return (
      <span key={lineIdx}>
        {parts.map((part, partIdx) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
              <strong key={partIdx} className="font-semibold">
                {part.slice(2, -2)}
              </strong>
            )
          }
          return <span key={partIdx}>{part}</span>
        })}
        {lineIdx < lines.length - 1 && <br />}
      </span>
    )
  })
}

export function MessageBubble({
  message,
  activePendingPreview,
  isLastAssistantPreview,
  isPreviewStale,
  actionsDisabled,
  onApprovePreview,
  onDeclinePreview,
}: MessageBubbleProps) {
  const isUser = message.role === 'user'

  if (isUser) {
    return (
      <div className="animate-fade-in-up flex justify-end gap-2.5">
        <div className="max-w-[85%] sm:max-w-[75%]">
          <div className="rounded-2xl rounded-tr-sm bg-[#1f1a17] px-4 py-2.5 text-sm leading-relaxed text-[#faf7f2] shadow-xs">
            {renderSafeText(message.text)}
          </div>
          <p className="mt-1 pr-1 text-right text-[10px] text-[#867b72]">
            {formatTimeOnly(message.created_at)}
          </p>
        </div>
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e8e0d3] text-[#5a5048]">
          <User className="h-3.5 w-3.5" />
        </div>
      </div>
    )
  }

  const showActivePreview = Boolean(
    isLastAssistantPreview && activePendingPreview && message.preview,
  )

  return (
    <div className="animate-fade-in-up flex items-start gap-2.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e85d26] text-white shadow-xs">
        <Sparkles className="h-3.5 w-3.5" />
      </div>

      <div className="min-w-0 max-w-[90%] flex-1 sm:max-w-[82%]">
        <ToolActivityList
          liveTools={message.liveTools}
          persistedTools={message.tool_calls}
          isStreaming={Boolean(message.isStreaming)}
        />

        {(message.text || message.isStreaming) && (
          <div
            className={`rounded-2xl rounded-tl-sm border px-4 py-2.5 text-sm leading-relaxed shadow-xs ${
              message.error_code
                ? 'border-[#f4c7c1] bg-[#fef0ee] text-[#911b13]'
                : 'border-[#e8e0d3] bg-white text-[#1f1a17]'
            }`}
          >
            {message.text ? (
              renderSafeText(message.text)
            ) : (
              <span className="inline-flex items-center gap-1 py-1" aria-label="Genie is working">
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#e85d26]" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#e85d26]" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#e85d26]" />
              </span>
            )}
          </div>
        )}

        {message.preview && (
          <CheckoutPreviewCard
            preview={showActivePreview ? activePendingPreview! : message.preview}
            isActivePending={showActivePreview}
            isStale={isPreviewStale}
            disabled={actionsDisabled}
            onApprove={onApprovePreview}
            onDecline={onDeclinePreview}
          />
        )}

        {message.order && <OrderCard order={message.order} />}

        {!message.isStreaming && (
          <p className="mt-1 pl-1 text-[10px] text-[#867b72]">
            Genie · {formatTimeOnly(message.created_at)}
            {/open-meteo/i.test(message.text) && (
              <> · <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">Open-Meteo</a></>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

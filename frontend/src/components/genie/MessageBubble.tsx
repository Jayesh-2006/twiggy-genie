import { Fragment, type ReactNode } from 'react'
import { AlertCircle, Sparkles, Square, Volume2 } from 'lucide-react'
import type { ChatDisplayMessage } from '../../hooks/useGenieChat'
import { formatChatTime } from '../../lib/format'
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
  canSpeak?: boolean
  isPlaying?: boolean
  onToggleSpeak?: (messageId: string, text: string) => void
  onApprovePreview: () => void
  onDeclinePreview: () => void
}

const INLINE_TOKEN_RE =
  /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|(?<!\*)\*(?!\s)[^*\n]+(?<!\s)\*(?!\*)|₹\d[\d,]*(?:\.\d{1,2})?)/g

function renderInline(text: string, isUser = false, keyPrefix = 'in'): ReactNode[] {
  const tokens = text.split(INLINE_TOKEN_RE)
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`
    if (!token) return null

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={key} className={isUser ? 'font-semibold text-white' : 'font-semibold text-[#1f1a17]'}>
          {renderInline(token.slice(2, -2), isUser, `${key}-b`)}
        </strong>
      )
    }

    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={key}
          className={
            isUser
              ? 'rounded bg-white/15 px-1.5 py-0.5 font-mono text-[12px] text-[#faf7f2]'
              : 'rounded bg-[#f2ece2] px-1.5 py-0.5 font-mono text-[12px] text-[#3d342d]'
          }
        >
          {token.slice(1, -1)}
        </code>
      )
    }

    const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token)
    if (linkMatch) {
      const [, label, href] = linkMatch
      return (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className={
            isUser
              ? 'underline decoration-white/60 underline-offset-2 hover:decoration-white'
              : 'font-medium text-[#c24616] underline decoration-[#f0b49b] underline-offset-2 hover:text-[#a83a10]'
          }
        >
          {label}
        </a>
      )
    }

    if (
      token.startsWith('*') &&
      token.endsWith('*') &&
      !token.startsWith('**') &&
      token.length > 2
    ) {
      return (
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), isUser, `${key}-em`)}
        </em>
      )
    }

    if (!isUser && /^₹\d[\d,]*(?:\.\d{1,2})?$/.test(token)) {
      return (
        <span key={key} className="font-semibold text-[#1f1a17] tabular-nums whitespace-nowrap">
          {token}
        </span>
      )
    }

    return <Fragment key={key}>{token}</Fragment>
  })
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line)
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

/**
 * Safe, dependency-free Markdown renderer tailored for food recommendations,
 * prices, lists, and compact comparison tables without raw HTML injection.
 */
function renderMarkdown(text: string, isStreaming = false): ReactNode {
  const normalized = isStreaming ? text.replace(/\r\n/g, '\n').replace(/\s+$/, '') : text.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const blocks: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-2.5 border-[#efe9df]" />)
      i += 1
      continue
    }

    // Heading (# / ## / ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1].length
      const content = headingMatch[2]
      const cls =
        level === 1
          ? 'font-display text-base font-bold text-[#1f1a17] mt-1'
          : level === 2
            ? 'font-display text-[15px] font-bold text-[#1f1a17] mt-1'
            : 'font-display text-sm font-bold text-[#1f1a17] mt-0.5'
      blocks.push(
        <p key={`h-${i}`} className={cls}>
          {renderInline(content, false, `h-${i}`)}
        </p>,
      )
      i += 1
      continue
    }

    // Markdown table
    if (rawLine.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(rawLine)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i += 1
      }
      blocks.push(
        <div key={`tbl-${i}`} className="soft-scroll my-1.5 overflow-x-auto rounded-xl border border-[#e8e0d3]">
          <table className="w-full min-w-[260px] border-collapse text-left text-xs">
            <thead className="bg-[#faf7f2] text-[#5a5048]">
              <tr>
                {headers.map((header, colIdx) => (
                  <th
                    key={colIdx}
                    className="border-b border-[#e8e0d3] px-3 py-2 font-semibold whitespace-nowrap"
                  >
                    {renderInline(header, false, `th-${i}-${colIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f2ece2] bg-white">
              {rows.map((row, rowIdx) => (
                <tr key={rowIdx} className="hover:bg-[#fcfaf6]">
                  {headers.map((_, colIdx) => (
                    <td key={colIdx} className="px-3 py-2 align-top text-[#1f1a17]">
                      {renderInline(row[colIdx] ?? '', false, `td-${i}-${rowIdx}-${colIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    // Unordered list (-, *, •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = []
      const start = i
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''))
        i += 1
      }
      blocks.push(
        <ul key={`ul-${start}`} className="space-y-1.5 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span
                className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#e85d26]"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">{renderInline(item, false, `ul-${start}-${idx}`)}</span>
            </li>
          ))}
        </ul>,
      )
      continue
    }

    // Ordered list (1. , 2. )
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: Array<{ num: string; text: string }> = []
      const start = i
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const match = /^(\d+)[.)]\s+(.+)$/.exec(lines[i].trim())
        if (match) items.push({ num: match[1], text: match[2] })
        i += 1
      }
      blocks.push(
        <ol key={`ol-${start}`} className="space-y-1.5 pl-0.5">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-0.5 inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#fff1e9] px-1 text-[11px] font-semibold text-[#c24616] tabular-nums">
                {item.num}
              </span>
              <span className="min-w-0 flex-1 pt-[1px]">
                {renderInline(item.text, false, `ol-${start}-${idx}`)}
              </span>
            </li>
          ))}
        </ol>,
      )
      continue
    }

    // Plain paragraph (join consecutive non-special lines with <br />)
    const paraLines: string[] = []
    const start = i
    while (i < lines.length) {
      const cur = lines[i].trim()
      if (
        !cur ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        /^(#{1,3})\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        (lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break
      }
      paraLines.push(lines[i])
      i += 1
    }
    blocks.push(
      <p key={`p-${start}`} className="leading-[1.6]">
        {paraLines.map((line, lineIdx) => (
          <Fragment key={lineIdx}>
            {renderInline(line, false, `p-${start}-${lineIdx}`)}
            {lineIdx < paraLines.length - 1 && <br />}
          </Fragment>
        ))}
        {isStreaming && i >= lines.length && <span className="stream-caret" aria-hidden="true" />}
      </p>,
    )
  }

  if (blocks.length === 0) return null

  const lastBlockEndedWithParagraph = lines
    .slice()
    .reverse()
    .find((l) => l.trim().length > 0)
    ?.trim()
  const needsTrailingCaret =
    isStreaming &&
    Boolean(
      lastBlockEndedWithParagraph &&
        (/^[-*•]\s+/.test(lastBlockEndedWithParagraph) ||
          /^\d+[.)]\s+/.test(lastBlockEndedWithParagraph) ||
          /^#{1,3}\s+/.test(lastBlockEndedWithParagraph) ||
          /^(-{3,}|\*{3,}|_{3,})$/.test(lastBlockEndedWithParagraph) ||
          lastBlockEndedWithParagraph.includes('|')),
    )

  return (
    <div className="space-y-2.5 break-words [overflow-wrap:anywhere]">
      {blocks}
      {needsTrailingCaret && <span className="stream-caret" aria-hidden="true" />}
    </div>
  )
}

function renderUserText(text: string): ReactNode {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  return (
    <p className="break-words leading-relaxed [overflow-wrap:anywhere]">
      {lines.map((line, idx) => (
        <Fragment key={idx}>
          {renderInline(line, true, `u-${idx}`)}
          {idx < lines.length - 1 && <br />}
        </Fragment>
      ))}
    </p>
  )
}

export function MessageBubble({
  message,
  activePendingPreview,
  isLastAssistantPreview,
  isPreviewStale,
  actionsDisabled,
  canSpeak = false,
  isPlaying = false,
  onToggleSpeak,
  onApprovePreview,
  onDeclinePreview,
}: MessageBubbleProps) {
  const isUser = message.role === 'user'

  if (isUser) {
    return (
      <div className="animate-fade-in-up flex justify-end">
        <div className="max-w-[85%] sm:max-w-[74%]">
          <div className="rounded-2xl rounded-br-sm bg-[#1f1a17] px-4 py-2.5 text-sm text-[#faf7f2] shadow-xs">
            {renderUserText(message.text)}
          </div>
          <p className="mt-1 pr-1 text-right text-[11px] text-[#867b72] tabular-nums">
            {formatChatTime(message.created_at)}
          </p>
        </div>
      </div>
    )
  }

  const showActivePreview = Boolean(
    isLastAssistantPreview && activePendingPreview && message.preview,
  )
  const hasCompletedText = Boolean(!message.isStreaming && !message.error_code && message.text.trim())

  return (
    <div className="animate-fade-in-up group flex items-start gap-2.5 sm:gap-3">
      <div
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e85d26] text-white ring-2 ring-[#fff1e9] sm:h-8 sm:w-8"
        aria-hidden="true"
      >
        <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
      </div>

      <div className="min-w-0 flex-1 sm:max-w-[84%]">
        <ToolActivityList
          liveTools={message.liveTools}
          persistedTools={message.tool_calls}
          isStreaming={Boolean(message.isStreaming)}
        />

        {(message.text || message.isStreaming) && (
          <div
            className={`rounded-2xl rounded-tl-sm border text-sm shadow-xs transition-colors ${
              message.error_code
                ? 'border-[#f4c7c1] bg-[#fef0ee] px-4 py-3 text-[#911b13]'
                : message.text
                  ? 'border-[#e8e0d3] bg-white px-4 py-3 text-[#1f1a17]'
                  : 'inline-flex border-[#e8e0d3] bg-white px-4 py-3 text-[#5a5048]'
            }`}
          >
            {message.text ? (
              message.error_code ? (
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b42318]" />
                  <div className="min-w-0 flex-1 break-words leading-relaxed [overflow-wrap:anywhere]">
                    {message.text}
                  </div>
                </div>
              ) : (
                renderMarkdown(message.text, Boolean(message.isStreaming))
              )
            ) : (
              <span className="inline-flex items-center gap-2 text-xs text-[#6b6057]" aria-label="Genie is thinking">
                <span className="inline-flex items-center gap-1">
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#e85d26]" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#e85d26]" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#e85d26]" />
                </span>
                <span>Thinking…</span>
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
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-1 text-[11px] text-[#867b72]">
            <span>
              Genie · <span className="tabular-nums">{formatChatTime(message.created_at)}</span>
            </span>
            {/open-meteo/i.test(message.text) && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="underline decoration-[#d4c7b5] underline-offset-2 hover:text-[#5a5048]"
                >
                  Weather via Open-Meteo
                </a>
              </>
            )}
            {canSpeak && hasCompletedText && onToggleSpeak && (
              <button
                type="button"
                disabled={actionsDisabled}
                onClick={() => onToggleSpeak(message.id, message.text)}
                aria-label={isPlaying ? 'Stop reading reply' : 'Read reply aloud'}
                title={isPlaying ? 'Stop playback' : 'Listen to this reply'}
                className={`ml-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition disabled:opacity-40 ${
                  isPlaying
                    ? 'bg-[#fff1e9] text-[#c24616]'
                    : 'text-[#867b72] hover:bg-[#efe9de] hover:text-[#1f1a17] sm:opacity-70 sm:group-hover:opacity-100 sm:focus:opacity-100'
                }`}
              >
                {isPlaying ? (
                  <>
                    <Square className="h-2.5 w-2.5 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3 w-3" />
                    <span className="hidden sm:inline">Listen</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

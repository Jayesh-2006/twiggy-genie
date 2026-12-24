import { useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { describeToolError, humanizeToolName } from '../../lib/format'
import type { ToolCallSummary } from '../../types/api'
import type { LiveToolStep } from '../../contexts/GenieContext'

interface ToolActivityListProps {
  liveTools?: LiveToolStep[]
  persistedTools?: ToolCallSummary[]
  isStreaming?: boolean
  defaultExpanded?: boolean
}

type StepStatus = 'running' | 'ok' | 'blocked' | 'error'

interface DisplayStep {
  key: string
  label: string
  status: StepStatus
  errorMessage?: string
  approvalRequired?: boolean
}

export function ToolActivityList({
  liveTools,
  persistedTools,
  isStreaming = false,
  defaultExpanded = false,
}: ToolActivityListProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)

  const items: DisplayStep[] =
    liveTools && liveTools.length > 0
      ? liveTools.map((step) => {
          if (step.status === 'running' || step.status === 'ok') {
            return {
              key: step.callId,
              label: step.label,
              status: step.status,
            }
          }
          const friendly = step.errorMessage
            ? { status: step.status, message: step.errorMessage }
            : (() => {
                const d = describeToolError(step.code)
                return { status: d.status === 'blocked' ? 'blocked' : 'error', message: d.message }
              })()
          return {
            key: step.callId,
            label: step.label,
            status: friendly.status as StepStatus,
            errorMessage: friendly.message,
            approvalRequired: step.code === 'APPROVAL_REQUIRED',
          }
        })
      : (persistedTools ?? []).map((call, idx) => {
          if (call.ok) {
            return {
              key: `${call.name}-${idx}`,
              label: humanizeToolName(call.name),
              status: 'ok' as const,
            }
          }
          const described = describeToolError(call.code)
          return {
            key: `${call.name}-${idx}`,
            label: humanizeToolName(call.name),
            status: described.status === 'blocked' ? ('blocked' as const) : ('error' as const),
            errorMessage: described.message,
            approvalRequired: call.code === 'APPROVAL_REQUIRED',
          }
        })

  if (items.length === 0 && !isStreaming) return null

  const runningStep = [...items].reverse().find((i) => i.status === 'running')
  const completedCount = items.filter((i) => i.status === 'ok').length
  const blockedCount = items.filter((i) => i.status === 'blocked').length
  const failedCount = items.filter((i) => i.status === 'error').length
  const showHistory = expanded

  // During active streaming, prominently show what Genie is doing right now
  const activeLabel = runningStep
    ? runningStep.label
    : items.length > 0
      ? 'Preparing your reply…'
      : 'Reviewing your request…'

  const summaryParts: string[] = []
  if (completedCount > 0) summaryParts.push(`${completedCount} completed`)
  if (blockedCount > 0) summaryParts.push(`${blockedCount} blocked`)
  if (failedCount > 0) summaryParts.push(`${failedCount} failed`)
  const summaryText =
    summaryParts.length > 0
      ? summaryParts.join(' · ')
      : `${items.length} ${items.length === 1 ? 'step' : 'steps'}`

  return (
    <div className="mb-2 space-y-1.5">
      {isStreaming ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#f5c7b1] bg-[#fff5ef] px-3 py-2 text-xs text-[#7c3012]"
        >
          <span className="flex min-w-0 items-center gap-2 font-medium">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#e85d26]" />
            <span className="truncate">{activeLabel}</span>
          </span>

          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-[#5a5048] transition hover:bg-white hover:text-[#1f1a17]"
            >
              <span>
                {items.length} {items.length === 1 ? 'step' : 'steps'}
              </span>
              {showHistory ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#e6ddd0] bg-[#faf7f2] px-2.5 py-1 text-[11px] font-medium text-[#5a5048] transition hover:border-[#d4c8b6] hover:text-[#1f1a17]"
        >
          {failedCount > 0 ? (
            <XCircle className="h-3 w-3 text-[#b42318]" />
          ) : blockedCount > 0 ? (
            <ShieldAlert className="h-3 w-3 text-[#965807]" />
          ) : (
            <CheckCircle2 className="h-3 w-3 text-[#1e7a4c]" />
          )}
          <span>{summaryText}</span>
          {showHistory ? (
            <ChevronDown className="h-3 w-3 opacity-70" />
          ) : (
            <ChevronRight className="h-3 w-3 opacity-70" />
          )}
        </button>
      )}

      {showHistory && items.length > 0 && (
        <ul className="space-y-1.5 rounded-xl border border-[#ece4d8] bg-[#faf7f2]/90 px-3 py-2.5 text-[11px] text-[#5a5048]">
          {items.map((item) => (
            <li key={item.key} className="space-y-0.5">
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-start gap-1.5">
                  {item.status === 'running' && (
                    <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin text-[#e85d26]" />
                  )}
                  {item.status === 'ok' && (
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#1e7a4c]" />
                  )}
                  {item.status === 'blocked' && (
                    <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-[#965807]" />
                  )}
                  {item.status === 'error' && (
                    <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-[#b42318]" />
                  )}
                  <span className="font-medium text-[#1f1a17]">{item.label}</span>
                </span>

                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                    item.status === 'running'
                      ? 'bg-[#fff1e9] text-[#c24616]'
                      : item.status === 'ok'
                        ? 'bg-[#e9f5ee] text-[#17643e]'
                        : item.status === 'blocked'
                          ? 'bg-[#fef4df] text-[#965807]'
                          : 'bg-[#fef0ee] text-[#911b13]'
                  }`}
                >
                  {item.status === 'running'
                    ? 'Running'
                    : item.status === 'ok'
                      ? 'Completed'
                      : item.status === 'blocked'
                        ? item.approvalRequired ? 'Confirm' : 'Blocked'
                        : 'Failed'}
                </span>
              </div>

              {item.errorMessage && (
                <p
                  className={`pl-[18px] text-[11px] leading-snug ${
                    item.status === 'blocked' ? 'text-[#7a4706]' : 'text-[#911b13]'
                  }`}
                >
                  {item.errorMessage}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

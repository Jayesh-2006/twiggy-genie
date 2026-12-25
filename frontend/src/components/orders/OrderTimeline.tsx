import { CheckCircle2, Circle, XCircle } from 'lucide-react'
import { ORDER_LIFECYCLE_STEPS, formatTimeOnly } from '../../lib/format'
import type { OrderEvent, OrderStatus } from '../../types/api'

interface OrderTimelineProps {
  status: OrderStatus
  timeline: OrderEvent[]
}

export function OrderTimeline({ status, timeline }: OrderTimelineProps) {
  const eventsByStatus = new Map(timeline.map((event) => [event.status, event.occurred_at]))
  const isCancelled = status === 'CANCELLED'
  const currentStepIdx = ORDER_LIFECYCLE_STEPS.findIndex((s) => s.status === status)

  return (
    <ol className="space-y-0">
      {ORDER_LIFECYCLE_STEPS.map((step, index) => {
        const occurredAt = eventsByStatus.get(step.status)
        const reached = Boolean(occurredAt) || (!isCancelled && currentStepIdx >= index)
        const isCurrent = !isCancelled && status === step.status
        const isLast = index === ORDER_LIFECYCLE_STEPS.length - 1 && !isCancelled

        if (isCancelled && !occurredAt) {
          return null
        }

        return (
          <li key={step.status} className="relative flex gap-3.5 pb-6 last:pb-0">
            {!isLast && (
              <span
                className={`absolute left-[11px] top-6 h-[calc(100%-12px)] w-0.5 transition-colors ${
                  reached && !isCurrent ? 'bg-[#1e7a4c]' : 'bg-[#e5dccf]'
                }`}
                aria-hidden="true"
              />
            )}

            <div className="relative z-10 mt-0.5 shrink-0">
              {reached ? (
                isCurrent ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#fff1e9] ring-4 ring-[#fff1e9]/70">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#e85d26]" />
                  </span>
                ) : (
                  <CheckCircle2 className="h-6 w-6 rounded-full bg-white text-[#1e7a4c]" />
                )
              ) : (
                <Circle className="h-6 w-6 rounded-full bg-white text-[#d5cbbd]" />
              )}
            </div>

            <div className="flex flex-1 flex-wrap items-start justify-between gap-2 pt-0.5">
              <div>
                <div className="flex items-center gap-2">
                  <p
                    className={`text-sm font-semibold ${
                      reached ? 'text-[#1f1a17]' : 'text-[#9a8e82]'
                    }`}
                  >
                    {step.label}
                  </p>
                  {isCurrent && (
                    <span className="rounded-full bg-[#fff1e9] px-2 py-0.5 text-[10px] font-semibold text-[#c24616]">
                      In progress
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#6b6057]">{step.description}</p>
              </div>
              {occurredAt && (
                <span className="text-xs font-medium text-[#6b6057] tabular-nums">
                  {formatTimeOnly(occurredAt)}
                </span>
              )}
            </div>
          </li>
        )
      })}

      {isCancelled && (
        <li className="relative flex gap-3.5 pt-1">
          <div className="relative z-10 mt-0.5 shrink-0">
            <XCircle className="h-6 w-6 rounded-full bg-white text-[#b42318] ring-4 ring-[#fef0ee]" />
          </div>
          <div className="flex flex-1 flex-wrap items-start justify-between gap-2 pt-0.5">
            <div>
              <p className="text-sm font-semibold text-[#b42318]">Order cancelled</p>
              <p className="text-xs text-[#6b6057]">This order has been cancelled.</p>
            </div>
            {eventsByStatus.get('CANCELLED') && (
              <span className="text-xs font-medium text-[#911b13] tabular-nums">
                {formatTimeOnly(eventsByStatus.get('CANCELLED'))}
              </span>
            )}
          </div>
        </li>
      )}
    </ol>
  )
}

import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react'
import { ORDER_STATUS_META, formatPaise, shortOrderId } from '../../lib/format'
import type { OrderResponse } from '../../types/api'
import { Badge } from '../ui/Badge'

export function OrderCard({ order }: { order: OrderResponse }) {
  const statusMeta = ORDER_STATUS_META[order.status]
  const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0)
  const itemSummary = order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')

  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-[#bde0cb] bg-[#f4fbf7] shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d5ecde] bg-[#e9f5ee]/70 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1e7a4c]" />
          <span className="font-display text-[13px] font-bold text-[#145836]">
            Order #{shortOrderId(order.order_id)}
          </span>
        </div>
        <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
      </div>

      <div className="space-y-3 p-4">
        <div className="space-y-1">
          {itemSummary && (
            <p className="line-clamp-2 text-xs font-medium leading-relaxed text-[#1f1a17]">
              {itemSummary}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#4b5b52]">
            <span className="tabular-nums">
              {itemCount} {itemCount === 1 ? 'item' : 'items'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="h-3 w-3 text-[#1e7a4c]" />
              ETA ~{order.eta_minutes} min
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#d5ecde] pt-2.5">
          <div>
            <p className="text-[10px] font-medium text-[#4b5b52]">Total paid</p>
            <p className="font-display text-base font-bold text-[#1f1a17] tabular-nums">
              {formatPaise(order.total_paise, { exact: true })}
            </p>
          </div>
          <Link
            to={`/orders/${encodeURIComponent(order.order_id)}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e7a4c] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#17643e]"
          >
            Track live
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  )
}

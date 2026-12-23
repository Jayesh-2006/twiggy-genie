import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react'
import { ORDER_STATUS_META, formatPaise, shortOrderId } from '../../lib/format'
import type { OrderResponse } from '../../types/api'
import { Badge } from '../ui/Badge'

export function OrderCard({ order }: { order: OrderResponse }) {
  const statusMeta = ORDER_STATUS_META[order.status]

  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-[#bde0cb] bg-[#f4fbf7]">
      <div className="flex items-center justify-between gap-2 border-b border-[#d5ecde] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-[#1e7a4c]" />
          <span className="font-display text-xs font-bold tracking-wide text-[#145836] uppercase">
            Order #{shortOrderId(order.order_id)}
          </span>
        </div>
        <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
      </div>

      <div className="space-y-2.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4b5b52]">
          <span>
            {order.items.reduce((sum, i) => sum + i.quantity, 0)} items · Restaurant{' '}
            {order.restaurant_id}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="h-3 w-3 text-[#1e7a4c]" />
            ETA {order.eta_minutes} min
          </span>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="font-display text-base font-bold text-[#1f1a17] tabular-nums">
            {formatPaise(order.total_paise, { exact: true })}
          </span>
          <Link
            to={`/orders/${encodeURIComponent(order.order_id)}`}
            className="inline-flex items-center gap-1 rounded-lg bg-[#1e7a4c] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#17643e]"
          >
            Track live
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  )
}

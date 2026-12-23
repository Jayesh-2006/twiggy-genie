import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Radio,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react'
import { useToast } from '../contexts/ToastContext'
import { useCart, useCartMutations } from '../hooks/useCart'
import { useOrderStream } from '../hooks/useOrderStream'
import { ApiError, api, formatApiError } from '../lib/api'
import {
  CANCELLABLE_STATUSES,
  ORDER_STATUS_META,
  formatAllergen,
  formatDateTime,
  formatPaise,
  shortOrderId,
} from '../lib/format'
import { ReplaceCartModal } from '../components/cart/ReplaceCartModal'
import { OrderTimeline } from '../components/orders/OrderTimeline'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { DietMark } from '../components/ui/DietMark'
import { ErrorBanner, Spinner } from '../components/ui/Feedback'
import { Modal } from '../components/ui/Modal'

export function OrderDetailPage() {
  const { orderId = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { data: cart } = useCart()
  const { replaceCart } = useCartMutations()

  const { order, connectionState, streamError, canReconnect, reconnect, applyOrder } =
    useOrderStream(orderId)

  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [reorderModal, setReorderModal] = useState<{ error?: string } | null>(null)
  const justPlaced = Boolean((location.state as { justPlaced?: boolean } | null)?.justPlaced)

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelOrder(orderId),
    onSuccess: (updated) => {
      setCancelConfirmOpen(false)
      setCancelError(null)
      applyOrder(updated)
      showToast('Order cancelled', 'info')
    },
    onError: (err) => {
      setCancelConfirmOpen(false)
      setCancelError(formatApiError(err))
      if (err instanceof ApiError && err.code === 'CANCELLATION_NOT_ALLOWED') {
        void api.getOrder(orderId).then(applyOrder).catch(() => undefined)
        void queryClient.invalidateQueries({ queryKey: ['orders'] })
      }
    },
  })

  const executeReorder = () => {
    if (!order || !cart) return
    replaceCart.mutate(
      {
        items: order.items.map((item) => ({ dish_id: item.dish_id, quantity: item.quantity })),
        expected_version: cart.version,
      },
      {
        onSuccess: () => {
          setReorderModal(null)
          navigate('/cart')
        },
        onError: (err) => setReorderModal({ error: formatApiError(err) }),
      },
    )
  }

  if (!order && connectionState === 'error') {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link to="/orders" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5a5048] hover:text-[#1f1a17]">
          <ArrowLeft className="h-4 w-4" />
          Back to orders
        </Link>
        <ErrorBanner
          title="Unable to load order"
          message={streamError ?? 'Order not found or unavailable.'}
          action={
            canReconnect ? (
              <Button size="sm" variant="secondary" onClick={reconnect}>
                Retry
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  if (!order) {
    return <Spinner label="Connecting to live order tracking…" />
  }

  const meta = ORDER_STATUS_META[order.status]
  const canCancel = CANCELLABLE_STATUSES.has(order.status)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5a5048] hover:text-[#1f1a17]"
        >
          <ArrowLeft className="h-4 w-4" />
          All orders
        </Link>

        <div className="flex items-center gap-2">
          {connectionState === 'live' && (
            <Badge tone="success">
              <Radio className="h-3 w-3 animate-pulse" />
              Live updates
            </Badge>
          )}
          {connectionState === 'connecting' && <Badge tone="info">Connecting…</Badge>}
          {connectionState === 'terminal' && <Badge tone="neutral">Completed</Badge>}
          {connectionState === 'error' && canReconnect && (
            <Button
              size="sm"
              variant="secondary"
              onClick={reconnect}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Reconnect
            </Button>
          )}
        </div>
      </div>

      {justPlaced && order.status !== 'CANCELLED' && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#bde0cb] bg-[#e9f5ee] px-4 py-3 text-sm font-medium text-[#145836]">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          Order placed! Follow your simulated delivery updates below.
        </div>
      )}

      {streamError && connectionState === 'error' && (
        <ErrorBanner
          tone="warning"
          message={streamError}
          action={
            canReconnect ? (
              <Button size="sm" variant="secondary" onClick={reconnect}>
                Reconnect stream
              </Button>
            ) : undefined
          }
        />
      )}

      {cancelError && <ErrorBanner message={cancelError} />}

      {/* Header card */}
      <section className="rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#efe9df] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
                Order #{shortOrderId(order.order_id)}
              </h1>
              <Badge tone={meta.tone}>{meta.label}</Badge>
            </div>
            <p className="mt-1 font-mono text-[11px] text-[#867b72]">{order.order_id}</p>
            <p className="mt-1 text-xs text-[#6b6057]">
              Placed {formatDateTime(order.placed_at)} · Restaurant {order.restaurant_id}
            </p>
          </div>

          <div className="text-left sm:text-right">
            <p className="font-display text-xl font-bold text-[#1f1a17] tabular-nums">
              {formatPaise(order.total_paise, { exact: true })}
            </p>
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[#6b6057] tabular-nums">
              <Clock className="h-3.5 w-3.5 text-[#e85d26]" />
              Original ETA {order.eta_minutes} min
            </p>
          </div>
        </div>

        {/* Timeline */}
        <div className="pt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#1f1a17]">Delivery progress</h2>
            <span className="text-[11px] text-[#867b72]">
              Simulated delivery tracking
            </span>
          </div>
          <OrderTimeline status={order.status} timeline={order.timeline} />
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#efe9df] pt-4">
          <Button
            variant="secondary"
            size="sm"
            disabled={replaceCart.isPending}
            onClick={() => {
              if (cart && cart.items.length > 0) setReorderModal({})
              else executeReorder()
            }}
            icon={<RotateCcw className="h-3.5 w-3.5" />}
          >
            Reorder items
          </Button>

          {canCancel && (
            <Button
              variant="danger"
              size="sm"
              loading={cancelMutation.isPending}
              onClick={() => setCancelConfirmOpen(true)}
              icon={<XCircle className="h-3.5 w-3.5" />}
            >
              Cancel order
            </Button>
          )}
        </div>
      </section>

      {/* Immutable item summary */}
      <section className="rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <h2 className="font-display text-sm font-bold text-[#1f1a17]">Order items</h2>
        <ul className="mt-3 divide-y divide-[#f2ece2]">
          {order.items.map((item) => (
            <li key={item.dish_id} className="flex items-start justify-between gap-3 py-3 text-sm">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <DietMark vegType={item.veg_type} jainFriendly={item.jain_friendly} />
                  <span className="font-medium text-[#1f1a17]">
                    {item.quantity} × {item.name}
                  </span>
                </div>
                <p className="text-[11px] text-[#867b72] tabular-nums">
                  {item.dish_id} · {formatPaise(item.unit_price_paise)} each
                  {item.allergens.length > 0
                    ? ` · Allergens: ${item.allergens.map(formatAllergen).join(', ')}`
                    : ''}
                </p>
              </div>
              <span className="font-semibold text-[#1f1a17] tabular-nums">
                {formatPaise(item.line_total_paise, { exact: true })}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between border-t border-[#efe9df] pt-3">
          <span className="text-sm font-medium text-[#5a5048]">Total paid</span>
          <span className="font-display text-lg font-bold text-[#1f1a17] tabular-nums">
            {formatPaise(order.total_paise, { exact: true })}
          </span>
        </div>
      </section>

      {/* Cancel confirmation */}
      <Modal
        open={cancelConfirmOpen}
        onClose={() => setCancelConfirmOpen(false)}
        title="Cancel this order?"
        subtitle="Cancellation is only permitted before the order is out for delivery and cannot be undone."
        maxWidthClass="max-w-sm"
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setCancelConfirmOpen(false)}>
            Keep order
          </Button>
          <Button
            variant="danger"
            loading={cancelMutation.isPending}
            onClick={() => cancelMutation.mutate()}
          >
            Yes, cancel order
          </Button>
        </div>
      </Modal>

      {reorderModal && cart && (
        <ReplaceCartModal
          open={Boolean(reorderModal)}
          onClose={() => setReorderModal(null)}
          title="Reorder into cart?"
          currentRestaurantName={cart.restaurant?.name ?? cart.restaurant_id ?? 'another restaurant'}
          nextRestaurantName={`Order #${shortOrderId(order.order_id)} (${order.restaurant_id})`}
          confirmLabel="Replace cart & reorder"
          error={reorderModal.error}
          loading={replaceCart.isPending}
          onConfirm={executeReorder}
        />
      )}
    </div>
  )
}

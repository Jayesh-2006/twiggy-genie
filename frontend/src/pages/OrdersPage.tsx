import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRight, ChevronLeft, ChevronRight, Clock, ReceiptText, RotateCcw } from 'lucide-react'
import { useCart, useCartMutations } from '../hooks/useCart'
import { api, formatApiError } from '../lib/api'
import { ORDER_STATUS_META, formatDateTime, formatPaise, shortOrderId } from '../lib/format'
import type { OrderResponse } from '../types/api'
import { ReplaceCartModal } from '../components/cart/ReplaceCartModal'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { EmptyState, ErrorBanner, Spinner } from '../components/ui/Feedback'

const PAGE_SIZE = 15

export function OrdersPage() {
  const navigate = useNavigate()
  const [offset, setOffset] = useState(0)
  const { data: cart } = useCart()
  const { replaceCart } = useCartMutations()
  const [reorderTarget, setReorderTarget] = useState<{ order: OrderResponse; error?: string } | null>(null)

  const ordersQuery = useQuery({
    queryKey: ['orders', offset],
    queryFn: () => api.getOrders(offset, PAGE_SIZE),
    placeholderData: keepPreviousData,
    refetchInterval: 10_000,
  })

  const executeReorder = (order: OrderResponse) => {
    if (!cart) return
    replaceCart.mutate(
      {
        items: order.items.map((item) => ({ dish_id: item.dish_id, quantity: item.quantity })),
        expected_version: cart.version,
      },
      {
        onSuccess: () => {
          setReorderTarget(null)
          navigate('/cart')
        },
        onError: (err) => {
          setReorderTarget({ order, error: formatApiError(err) })
        },
      },
    )
  }

  const handleReorderClick = (order: OrderResponse) => {
    if (cart && cart.items.length > 0) {
      setReorderTarget({ order })
    } else {
      executeReorder(order)
    }
  }

  const data = ordersQuery.data
  const orders = data?.orders ?? []
  const total = data?.total ?? 0

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
            Orders
          </h1>
          <p className="mt-1 text-sm text-[#6b6057]">
            Track active orders or reorder from past meals. Simulated delivery tracking.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void ordersQuery.refetch()}
        >
          Refresh
        </Button>
      </div>

      {ordersQuery.isLoading ? (
        <Spinner label="Loading your orders…" />
      ) : ordersQuery.isError ? (
        <ErrorBanner
          title="Could not load orders"
          message={formatApiError(ordersQuery.error)}
          action={
            <Button size="sm" variant="secondary" onClick={() => void ordersQuery.refetch()}>
              Retry
            </Button>
          }
        />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="h-5 w-5" />}
          title="No orders yet"
          description="Once you confirm an order manually or with Genie, live tracking and receipts will appear here."
          action={
            <div className="flex gap-2">
              <Link to="/explore">
                <Button>Explore restaurants</Button>
              </Link>
              <Link to="/genie">
                <Button variant="secondary">Ask Genie</Button>
              </Link>
            </div>
          }
        />
      ) : (
        <>
          <ul className="space-y-3.5">
            {orders.map((order) => {
              const meta = ORDER_STATUS_META[order.status]
              const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0)
              return (
                <li
                  key={order.order_id}
                  className="rounded-2xl border border-[#e8e0d3] bg-white p-4 shadow-xs transition hover:border-[#d4c7b5] sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/orders/${encodeURIComponent(order.order_id)}`}
                          className="font-display text-base font-bold text-[#1f1a17] hover:text-[#e85d26]"
                        >
                          Order #{shortOrderId(order.order_id)}
                        </Link>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                      <p className="text-xs text-[#6b6057]">
                        {formatDateTime(order.placed_at)} · Restaurant {order.restaurant_id} ·{' '}
                        {itemCount} {itemCount === 1 ? 'item' : 'items'}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-display text-base font-bold text-[#1f1a17] tabular-nums">
                        {formatPaise(order.total_paise, { exact: true })}
                      </p>
                      <p className="inline-flex items-center gap-1 text-[11px] text-[#867b72] tabular-nums">
                        <Clock className="h-3 w-3" />
                        ETA {order.eta_minutes} min
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 truncate text-xs text-[#5a5048]">
                    {order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f2ece2] pt-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={replaceCart.isPending}
                      onClick={() => handleReorderClick(order)}
                      icon={<RotateCcw className="h-3.5 w-3.5" />}
                    >
                      Reorder
                    </Button>
                    <Link
                      to={`/orders/${encodeURIComponent(order.order_id)}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#e85d26] hover:text-[#cf4c19]"
                    >
                      {order.status === 'DELIVERED' || order.status === 'CANCELLED'
                        ? 'View details'
                        : 'Track live'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </li>
              )
            })}
          </ul>

          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between rounded-2xl border border-[#e8e0d3] bg-white px-4 py-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={offset === 0}
                onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                icon={<ChevronLeft className="h-4 w-4" />}
              >
                Previous
              </Button>
              <span className="text-xs text-[#6b6057] tabular-nums">
                Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </>
      )}

      {reorderTarget && cart && (
        <ReplaceCartModal
          open={Boolean(reorderTarget)}
          onClose={() => setReorderTarget(null)}
          title="Reorder into cart?"
          currentRestaurantName={cart.restaurant?.name ?? cart.restaurant_id ?? 'another restaurant'}
          nextRestaurantName={`Order #${shortOrderId(reorderTarget.order.order_id)} (${reorderTarget.order.restaurant_id})`}
          confirmLabel="Replace cart & reorder"
          error={reorderTarget.error}
          loading={replaceCart.isPending}
          onConfirm={() => executeReorder(reorderTarget.order)}
        />
      )}
    </div>
  )
}

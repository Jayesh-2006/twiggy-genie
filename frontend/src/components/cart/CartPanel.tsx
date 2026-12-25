import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from 'lucide-react'
import { useCart, useCartMutations } from '../../hooks/useCart'
import { formatAllergen, formatDiet, formatEtaBasis, formatPaise } from '../../lib/format'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ErrorBanner, Spinner } from '../ui/Feedback'
import { Modal } from '../ui/Modal'
import { CartBudgetCard } from './CartBudgetCard'
import { SwapDishModal } from './SwapDishModal'
import type { CartItemResponse } from '../../types/api'

interface CartPanelProps {
  compact?: boolean
  onNavigate?: () => void
}

export function CartPanel({ compact = false, onNavigate }: CartPanelProps) {
  const navigate = useNavigate()
  const { data: cart, isLoading, isError, error, refetch, isFetching } = useCart()
  const { setItemQuantity, removeItem, clearCart, isBusy } = useCartMutations()
  const [swapItem, setSwapItem] = useState<CartItemResponse | null>(null)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)

  if (isLoading) {
    return <Spinner label="Loading cart…" />
  }

  if (isError) {
    return (
      <ErrorBanner
        title="Could not load cart"
        message={error instanceof Error ? error.message : 'Please try refreshing.'}
        action={
          <Button size="sm" variant="secondary" onClick={() => void refetch()}>
            Retry
          </Button>
        }
      />
    )
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="flex flex-col gap-3.5">
        {cart && <CartBudgetCard cart={cart} />}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#dfd6c8] bg-[#faf7f2]/70 px-5 py-10 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[#867b72] shadow-xs">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <h3 className="font-display text-sm font-semibold text-[#1f1a17]">Your cart is empty</h3>
          <p className="mt-1 max-w-[230px] text-xs leading-relaxed text-[#6b6057]">
            Add dishes from Explore or ask Genie to build your meal — both share this live cart.
          </p>
          {!compact && (
            <Button
              size="sm"
              variant="secondary"
              className="mt-4"
              onClick={() => {
                onNavigate?.()
                navigate('/explore')
              }}
            >
              Browse restaurants
            </Button>
          )}
        </div>
      </div>
    )
  }

  const violationsByDish = new Map<string, string[]>()
  const generalViolations: string[] = []
  for (const v of cart.violations) {
    if (v.dish_id) {
      const existing = violationsByDish.get(v.dish_id) ?? []
      existing.push(v.message)
      violationsByDish.set(v.dish_id, existing)
    } else {
      generalViolations.push(v.message)
    }
  }

  const active = cart.active_constraints
  return (
    <div className="flex flex-col gap-3.5">
      {/* Restaurant header */}
      <div className="flex items-start justify-between gap-2 border-b border-[#efe9df] pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="font-display truncate text-sm font-semibold text-[#1f1a17]">
              {cart.restaurant?.name ?? cart.restaurant_id}
            </h3>
            {cart.restaurant && !cart.restaurant.is_open && (
              <Badge tone="danger">Closed</Badge>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6b6057]">
            {cart.restaurant?.city && <span>{cart.restaurant.city}</span>}
            {cart.eta_minutes != null && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3 w-3 text-[#e85d26]" />
                {cart.eta_minutes} min
              </span>
            )}
          </div>
          {cart.eta_basis && (
            <p className="mt-0.5 text-[11px] text-[#867b72]">
              {formatEtaBasis(cart.eta_basis)}
              {cart.distance_km != null ? ` · ${cart.distance_km} km` : ''}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void refetch()}
            title="Refresh cart"
            aria-label="Refresh cart"
            className="rounded-lg p-1.5 text-[#7c7066] transition hover:bg-[#f2ece2] hover:text-[#1f1a17]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-[#e85d26]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            disabled={isBusy}
            title="Clear cart"
            aria-label="Clear cart"
            className="rounded-lg p-1.5 text-[#7c7066] transition hover:bg-[#fef0ee] hover:text-[#b42318]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Cart-level violations */}
      {!cart.is_valid && (
        <div
          role="alert"
          className="rounded-xl border border-[#f4c7c1] bg-[#fef0ee] px-3 py-2.5 text-xs text-[#911b13]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Cart needs attention before checkout</p>
              {generalViolations.map((msg, i) => (
                <p key={i}>{msg}</p>
              ))}
              {violationsByDish.size > 0 && (
                <p className="text-[11px] opacity-90">
                  Remove, reduce, or swap the highlighted items below before checking out.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <CartBudgetCard cart={cart} />

      {/* Effective dietary preferences & active order filters (distinct from item labels) */}
      {(cart.constraints.diet ||
        cart.constraints.allergens.length > 0 ||
        active.max_eta != null ||
        active.spice_min != null) && (
        <div className="space-y-1.5">
          {(cart.constraints.diet || cart.constraints.allergens.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#6b6057]">
                Your dietary preferences:
              </span>
              {cart.constraints.diet && (
                <Badge tone="neutral">{formatDiet(cart.constraints.diet)}</Badge>
              )}
              {cart.constraints.allergens.map((a) => (
                <Badge key={a} tone="neutral">
                  No {formatAllergen(a)}
                </Badge>
              ))}
            </div>
          )}
          {(active.max_eta != null || active.spice_min != null) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#6b6057]">Active filters:</span>
              {active.max_eta != null && (
                <Badge tone="info" className="tabular-nums">
                  ≤ {active.max_eta}m
                </Badge>
              )}
              {active.spice_min != null && (
                <Badge tone="info" className="tabular-nums">
                  Spice ≥ {active.spice_min}
                </Badge>
              )}
            </div>
          )}
        </div>
      )}

      {/* Items */}
      <ul className="divide-y divide-[#efe9df]">
        {cart.items.map((item) => {
          const itemViolations = violationsByDish.get(item.dish_id) ?? []
          return (
            <li
              key={item.dish_id}
              className={`py-2.5 first:pt-1 last:pb-1 ${itemViolations.length > 0 ? '-mx-2 rounded-xl bg-[#fef0ee]/70 px-2' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-snug text-[#1f1a17]">{item.name}</p>
                  <p className="mt-0.5 text-[11px] text-[#867b72] tabular-nums">
                    {formatPaise(item.unit_price_paise)} each
                  </p>
                  {itemViolations.map((msg, i) => (
                    <p key={i} className="mt-1 text-[11px] font-medium text-[#b42318]">
                      {msg}
                    </p>
                  ))}
                </div>
                <span className="text-sm font-semibold text-[#1f1a17] tabular-nums">
                  {formatPaise(item.line_total_paise)}
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="inline-flex items-center rounded-lg border border-[#dfd6c8] bg-white">
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={`Decrease quantity of ${item.name}`}
                    onClick={() =>
                      setItemQuantity.mutate({
                        dishId: item.dish_id,
                        payload: {
                          quantity: Math.max(0, item.quantity - 1),
                          expected_version: cart.version,
                        },
                      })
                    }
                    className="flex h-7 w-7 items-center justify-center text-[#5a5048] transition hover:bg-[#f5efe6] disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[26px] text-center text-xs font-semibold text-[#1f1a17] tabular-nums">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={isBusy || itemViolations.length > 0}
                    aria-label={`Increase quantity of ${item.name}`}
                    onClick={() =>
                      setItemQuantity.mutate({
                        dishId: item.dish_id,
                        payload: {
                          quantity: item.quantity + 1,
                          expected_version: cart.version,
                        },
                      })
                    }
                    className="flex h-7 w-7 items-center justify-center text-[#e85d26] transition hover:bg-[#fff1e9] disabled:opacity-35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {cart.restaurant?.is_open && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setSwapItem(item)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#5a5048] transition hover:bg-[#f2ece2] hover:text-[#1f1a17]"
                    >
                      <ArrowLeftRight className="h-3 w-3" />
                      Swap
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      removeItem.mutate({
                        dishId: item.dish_id,
                        expectedVersion: cart.version,
                      })
                    }
                    className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#867b72] transition hover:bg-[#fef0ee] hover:text-[#b42318]"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>

      {/* Totals */}
      <div className="space-y-1.5 border-t border-[#efe9df] pt-3">
        <div className="flex items-center justify-between text-xs text-[#6b6057]">
          <span>Items ({cart.items.reduce((sum, item) => sum + item.quantity, 0)})</span>
          <span className="tabular-nums">{formatPaise(cart.total_paise, { exact: true })}</span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-[#1f1a17]">Item total</span>
          <span className="font-display text-base font-bold text-[#1f1a17] tabular-nums">
            {formatPaise(cart.total_paise, { exact: true })}
          </span>
        </div>
        {cart.total_paise > 200_000 && (
          <p className="rounded-lg border border-[#f1d59c] bg-[#fef4df] px-2.5 py-1.5 text-[11px] text-[#7a4706]">
            Orders above ₹2,000 ask for one extra confirmation step before placing.
          </p>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex flex-col gap-2">
        <Button
          size={compact ? 'md' : 'lg'}
          disabled={!cart.is_valid}
          onClick={() => {
            onNavigate?.()
            navigate('/checkout')
          }}
          className="w-full"
        >
          Proceed to checkout
        </Button>
        {!compact && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onNavigate?.()
              navigate(`/restaurants/${encodeURIComponent(cart.restaurant_id ?? '')}`)
            }}
            className="w-full"
          >
            Add more from {cart.restaurant?.name ?? 'menu'}
          </Button>
        )}
      </div>

      {/* Swap Dish Modal */}
      {swapItem && cart.restaurant_id && (
        <SwapDishModal
          open={Boolean(swapItem)}
          onClose={() => setSwapItem(null)}
          restaurantId={cart.restaurant_id}
          restaurantName={cart.restaurant?.name ?? cart.restaurant_id}
          oldItem={swapItem}
          cartVersion={cart.version}
        />
      )}

      {/* Clear confirmation modal */}
      <Modal
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        title="Clear your cart?"
        subtitle="All items, the meal budget and order filters will be removed."
        maxWidthClass="max-w-sm"
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setConfirmClearOpen(false)}>
            Keep items
          </Button>
          <Button
            variant="danger"
            loading={clearCart.isPending}
            onClick={() => {
              clearCart.mutate(cart.version, {
                onSuccess: () => setConfirmClearOpen(false),
              })
            }}
          >
            Clear cart
          </Button>
        </div>
      </Modal>
    </div>
  )
}

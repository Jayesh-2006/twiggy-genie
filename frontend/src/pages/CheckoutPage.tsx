import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Clock,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react'
import { CART_QUERY_KEY, useCart } from '../hooks/useCart'
import { ApiError, api, formatApiError } from '../lib/api'
import { formatAllergen, formatCountdown, formatEtaBasis, formatPaise } from '../lib/format'
import type { PreviewResponse } from '../types/api'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { DietMark } from '../components/ui/DietMark'
import { EmptyState, ErrorBanner, Spinner } from '../components/ui/Feedback'

export function CheckoutPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: cart, isLoading, isError, error, refetch } = useCart()

  // Keep confirmation capabilities strictly in component memory — never in storage or URLs.
  const [preview, setPreview] = useState<PreviewResponse | null>(null)
  const [highValueChecked, setHighValueChecked] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!preview) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [preview])

  // Detect if the authoritative cart or profile moved since the preview was created
  const isStaleVersion = Boolean(
    preview &&
      cart &&
      (cart.version !== preview.cart_version || cart.profile_version !== preview.profile_version),
  )

  const countdown = preview ? formatCountdown(preview.expires_at, nowMs) : null

  const createPreview = useMutation({
    mutationFn: () => api.previewOrder(cart ? { expected_version: cart.version } : undefined),
    onSuccess: (next) => {
      setCheckoutError(null)
      setHighValueChecked(false)
      setPreview(next)
    },
    onError: (err) => {
      setCheckoutError(formatApiError(err))
      if (err instanceof ApiError && err.status === 409) {
        void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
      }
    },
  })

  const approveStageOne = useMutation({
    mutationFn: (confirmationId: string) =>
      api.approveHighValuePreview({ confirmation_id: confirmationId }),
    onSuccess: (stageTwo) => {
      setCheckoutError(null)
      setHighValueChecked(false)
      setPreview(stageTwo)
    },
    onError: (err) => {
      setCheckoutError(formatApiError(err))
      if (err instanceof ApiError && err.status === 409) {
        setPreview(null)
        void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
      }
    },
  })

  const placeOrder = useMutation({
    mutationFn: (confirmationId: string) =>
      api.placeOrder({ confirmation_id: confirmationId }),
    onSuccess: (order) => {
      setPreview(null)
      setCheckoutError(null)
      void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      navigate(`/orders/${encodeURIComponent(order.order_id)}`, {
        replace: true,
        state: { justPlaced: true },
      })
    },
    onError: (err) => {
      setCheckoutError(formatApiError(err))
      if (err instanceof ApiError) {
        if (err.code === 'ADDITIONAL_APPROVAL_REQUIRED') {
          // Stay on preview so user completes stage 1 -> stage 2 advancement explicitly
          return
        }
        if (err.status === 409 || err.status === 404) {
          setPreview(null)
          void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
        }
      }
    },
  })

  const isActionPending =
    createPreview.isPending || approveStageOne.isPending || placeOrder.isPending

  if (isLoading) return <Spinner label="Loading cart for checkout…" />

  if (isError) {
    return (
      <ErrorBanner
        title="Could not load cart"
        message={formatApiError(error)}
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
      <div className="mx-auto max-w-xl">
        <EmptyState
          icon={<ShoppingBag className="h-5 w-5" />}
          title="Nothing to check out yet"
          description="Add dishes to your cart from Explore or Genie before starting checkout."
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
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            to="/cart"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#6b6057] hover:text-[#1f1a17]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to cart
          </Link>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-[#1f1a17]">
            Checkout
          </h1>
          <p className="mt-0.5 text-sm text-[#6b6057]">
            Review your order summary below before confirming. Price previews stay valid for 5 minutes.
          </p>
        </div>
      </div>

      {checkoutError && (
        <ErrorBanner
          title="Checkout update"
          message={checkoutError}
          action={
            !preview ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setCheckoutError(null)
                  void refetch()
                }}
              >
                Refresh cart
              </Button>
            ) : undefined
          }
        />
      )}

      {!cart.is_valid && (
        <ErrorBanner
          title="Resolve cart violations before checkout"
          message={cart.violations.map((v) => v.message).join(' · ')}
          action={
            <Link to="/cart">
              <Button size="sm" variant="secondary">
                Fix cart
              </Button>
            </Link>
          }
        />
      )}

      {/* Stage 0: No active preview yet */}
      {!preview && (
        <section className="space-y-5 rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-[#efe9df] pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1f1a17]">
                {cart.restaurant?.name ?? cart.restaurant_id}
              </h2>
              <p className="mt-0.5 text-xs text-[#6b6057]">
                {cart.restaurant?.city} · Review before placing
              </p>
            </div>
            {cart.eta_minutes != null && (
              <Badge tone="neutral" className="tabular-nums">
                <Clock className="h-3 w-3 text-[#e85d26]" />
                {cart.eta_minutes} min
              </Badge>
            )}
          </div>

          <ul className="divide-y divide-[#f2ece2]">
            {cart.items.map((item) => (
              <li key={item.dish_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <span className="font-medium text-[#1f1a17]">
                    {item.quantity} × {item.name}
                  </span>
                  <span className="ml-2 text-xs text-[#867b72] tabular-nums">
                    ({formatPaise(item.unit_price_paise)} each)
                  </span>
                </div>
                <span className="font-semibold text-[#1f1a17] tabular-nums">
                  {formatPaise(item.line_total_paise, { exact: true })}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between border-t border-[#efe9df] pt-4">
            <span className="text-sm font-medium text-[#5a5048]">Total</span>
            <span className="font-display text-xl font-bold text-[#1f1a17] tabular-nums">
              {formatPaise(cart.total_paise, { exact: true })}
            </span>
          </div>

          {cart.total_paise > 200_000 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#f1d59c] bg-[#fef4df] p-3 text-xs text-[#7a4706]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                This order exceeds <strong>₹2,000</strong>. After generating a preview, you will be
                asked for two separate explicit approvals before placement.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Button
              size="lg"
              className="w-full"
              disabled={!cart.is_valid || isActionPending}
              loading={createPreview.isPending}
              onClick={() => createPreview.mutate()}
            >
              Review order summary
            </Button>
            <p className="text-center text-xs text-[#867b72]">
              Reviewing never places an order or clears your cart.
            </p>
          </div>
        </section>
      )}

      {/* Stage 1 / Stage 2 active preview */}
      {preview && countdown && (
        <section
          className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${
            preview.requires_additional_approval
              ? 'border-[#e5b35a]'
              : 'border-[#e85d26]/60'
          }`}
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5 ${
              preview.requires_additional_approval
                ? 'border-[#f1d59c] bg-[#fef4df]'
                : 'border-[#f7c7b1] bg-[#fff1e9]'
            }`}
          >
            <div className="flex items-center gap-2">
              {preview.requires_additional_approval ? (
                <ShieldAlert className="h-5 w-5 text-[#965807]" />
              ) : (
                <ShieldCheck className="h-5 w-5 text-[#1e7a4c]" />
              )}
              <div>
                <h2 className="font-display text-sm font-bold text-[#1f1a17]">
                  {preview.approval_stage === 2
                    ? 'Step 2 of 2 · Final confirmation'
                    : preview.requires_additional_approval
                      ? 'Step 1 of 2 · Confirm high-value order'
                      : 'Confirm your order'}
                </h2>
                <p className="text-[11px] text-[#5a5048]">
                  Price summary held for 5 minutes
                </p>
              </div>
            </div>

            <Badge tone={countdown.expired || isStaleVersion ? 'danger' : 'dark'} className="tabular-nums">
              <Clock className="h-3 w-3" />
              {isStaleVersion ? 'Order changed' : countdown.expired ? 'Expired' : `Expires in ${countdown.label}`}
            </Badge>
          </div>

          {preview.requires_additional_approval && !isStaleVersion && !countdown.expired && (
            <div className="grid grid-cols-2 gap-1.5 bg-[#fef9ec] px-5 py-2" aria-hidden="true">
              <div className="h-1.5 rounded-full bg-[#b86e0c]" />
              <div className={`h-1.5 rounded-full ${preview.approval_stage === 2 ? 'bg-[#b86e0c]' : 'bg-[#f1dfbb]'}`} />
            </div>
          )}

          <div className="space-y-5 p-5 sm:p-6">
            {/* Delivery snapshot */}
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-[#faf7f2] p-3.5 text-sm">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#e85d26]" />
                <div>
                  <p className="font-semibold text-[#1f1a17]">
                    {preview.summary.delivery.city}
                  </p>
                  <p className="text-xs text-[#6b6057]">
                    {preview.summary.delivery.address ?? 'Saved delivery address'}
                  </p>
                </div>
              </div>
              <div className="text-right text-xs text-[#6b6057]">
                <p className="font-semibold text-[#1f1a17] tabular-nums">
                  ETA ~{preview.summary.eta_minutes ?? '—'} min
                </p>
                <p>{formatEtaBasis(preview.summary.eta_basis)}</p>
              </div>
            </div>

            {/* Verified items */}
            <ul className="divide-y divide-[#f2ece2] border-y border-[#f2ece2]">
              {preview.summary.items.map((item) => (
                <li key={item.dish_id} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <DietMark vegType={item.veg_type} jainFriendly={item.jain_friendly} />
                      <span className="font-medium text-[#1f1a17]">
                        {item.quantity} × {item.name}
                      </span>
                    </div>
                    {item.allergens.length > 0 && (
                      <p className="text-[11px] text-[#867b72]">
                        Allergens: {item.allergens.map(formatAllergen).join(', ')}
                      </p>
                    )}
                  </div>
                  <span className="font-semibold text-[#1f1a17] tabular-nums">
                    {formatPaise(item.line_total_paise, { exact: true })}
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#5a5048]">Total to pay</span>
              <span className="font-display text-2xl font-bold text-[#1f1a17] tabular-nums">
                {formatPaise(preview.summary.total_paise, { exact: true })}
              </span>
            </div>

            {preview.requires_additional_approval && !isStaleVersion && !countdown.expired && (
              <div className="space-y-3 rounded-xl border border-[#f1d59c] bg-[#fef4df] p-3.5 text-xs leading-relaxed text-[#7a4706]">
                {preview.approval_stage === 1 ? (
                  <>
                    <strong>Step 1 of 2:</strong> Orders above ₹2,000 require extra approval. Clicking{' '}
                    <em>Approve high-value order</em> takes you to one final confirmation step
                    without placing the order yet.
                  </>
                ) : (
                  <>
                    <p>
                      <strong>Step 2 of 2 (Final confirmation):</strong> Your initial high-value
                      approval is recorded. Confirm below only if you are ready to place this{' '}
                      {formatPaise(preview.summary.total_paise, { exact: true })} order now.
                    </p>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/70 px-3 py-2 text-[#1f1a17]">
                      <input
                        type="checkbox"
                        checked={highValueChecked}
                        onChange={(e) => setHighValueChecked(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#e85d26]"
                      />
                      <span className="font-medium">
                        I explicitly approve placing this high-value order above ₹2,000.
                      </span>
                    </label>
                  </>
                )}
              </div>
            )}

            {isStaleVersion || countdown.expired ? (
              <div className="space-y-3">
                <ErrorBanner
                  message={
                    isStaleVersion
                      ? 'Your cart or profile changed after this preview was issued. Generate a fresh preview to continue.'
                      : 'This preview expired after 5 minutes. Generate a fresh preview to continue.'
                  }
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    loading={createPreview.isPending}
                    onClick={() => createPreview.mutate()}
                    icon={<RefreshCw className="h-4 w-4" />}
                  >
                    Generate fresh preview
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setPreview(null)
                      setCheckoutError(null)
                    }}
                  >
                    Review cart
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 sm:flex-row">
                {preview.requires_additional_approval && preview.approval_stage === 1 ? (
                  <Button
                    size="lg"
                    className="flex-1"
                    loading={approveStageOne.isPending}
                    disabled={isActionPending}
                    onClick={() => approveStageOne.mutate(preview.confirmation_id)}
                  >
                    Approve high-value order (Step 1 of 2)
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    variant={preview.requires_additional_approval ? 'dark' : 'primary'}
                    className="flex-1"
                    loading={placeOrder.isPending}
                    disabled={
                      isActionPending ||
                      (preview.requires_additional_approval && !highValueChecked)
                    }
                    onClick={() => placeOrder.mutate(preview.confirmation_id)}
                  >
                    {preview.requires_additional_approval
                      ? 'Confirm & place final order'
                      : 'Confirm & place order'}
                  </Button>
                )}
                <Button
                  size="lg"
                  variant="secondary"
                  disabled={isActionPending}
                  onClick={() => {
                    setPreview(null)
                    setCheckoutError(null)
                  }}
                >
                  Go back
                </Button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

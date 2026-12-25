import { useEffect, useState } from 'react'
import { Clock, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react'
import { formatAllergen, formatCountdown, formatEtaBasis, formatPaise } from '../../lib/format'
import type { CheckoutPreview } from '../../types/api'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { DietMark } from '../ui/DietMark'

interface CheckoutPreviewCardProps {
  preview: CheckoutPreview
  isActivePending: boolean
  isStale?: boolean
  disabled?: boolean
  onApprove?: () => void
  onDecline?: () => void
}

export function CheckoutPreviewCard({
  preview,
  isActivePending,
  isStale = false,
  disabled = false,
  onApprove,
  onDecline,
}: CheckoutPreviewCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!isActivePending) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [isActivePending])

  const countdown = formatCountdown(preview.expires_at, nowMs)
  const isActionable = isActivePending && !countdown.expired && !isStale
  const isHighValue = preview.requires_additional_approval
  const isStageTwo = preview.approval_stage === 2
  const itemCount = preview.summary.items.reduce((sum, item) => sum + item.quantity, 0)
  const isExpiringSoon = !countdown.expired && countdown.remainingSec <= 60

  return (
    <div
      className={`mt-2.5 overflow-hidden rounded-2xl border bg-white transition-shadow ${
        isActionable
          ? isHighValue
            ? 'border-[#e5b35a] shadow-sm'
            : 'border-[#e85d26]/45 shadow-sm'
          : 'border-[#e5dccf] opacity-90'
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 ${
          isHighValue
            ? 'border-[#f1d59c] bg-[#fef4df]'
            : 'border-[#efe9df] bg-[#faf7f2]'
        }`}
      >
        <div className="flex items-center gap-2">
          {isHighValue ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#965807]" />
          ) : (
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#1e7a4c]" />
          )}
          <span className="font-display text-[13px] font-bold text-[#1f1a17]">
            {isStageTwo
              ? 'Step 2 of 2 · Final confirmation'
              : isHighValue
                ? 'Step 1 of 2 · Confirm high-value order'
                : 'Order preview'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isActivePending ? (
            <Badge
              tone={countdown.expired || isStale ? 'danger' : isExpiringSoon ? 'info' : 'warm'}
              className="tabular-nums"
            >
              <Clock className="h-3 w-3" />
              {isStale ? 'Cart changed' : countdown.label}
            </Badge>
          ) : (
            <Badge tone="neutral">Previous preview</Badge>
          )}
        </div>
      </div>

      {isHighValue && isActivePending && (
        <div className="grid grid-cols-2 gap-1 bg-[#fef9ec] px-4 py-2" aria-hidden="true">
          <div className="h-1 rounded-full bg-[#b86e0c]" />
          <div className={`h-1 rounded-full ${isStageTwo ? 'bg-[#b86e0c]' : 'bg-[#f1dfbb]'}`} />
        </div>
      )}

      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display truncate text-sm font-bold text-[#1f1a17]">
              {preview.summary.restaurant?.name ?? 'Your order'}
            </p>
            <p className="mt-0.5 flex items-start gap-1 text-xs text-[#6b6057]">
              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[#e85d26]" />
              <span className="min-w-0 break-words">
                {preview.summary.delivery.city}
                {preview.summary.delivery.address ? ` — ${preview.summary.delivery.address}` : ''}
              </span>
            </p>
          </div>
          {preview.summary.eta_minutes != null && (
            <div className="shrink-0 text-right">
              <span className="inline-flex items-center rounded-lg bg-[#f2ece2] px-2 py-1 text-xs font-semibold text-[#1f1a17] tabular-nums">
                ~{preview.summary.eta_minutes} min
              </span>
              {preview.summary.eta_basis && (
                <p className="mt-0.5 text-[10px] text-[#867b72]">
                  {formatEtaBasis(preview.summary.eta_basis)}
                </p>
              )}
            </div>
          )}
        </div>

        <ul className="divide-y divide-[#f2ece2] border-y border-[#f2ece2]">
          {preview.summary.items.map((item) => (
            <li key={item.dish_id} className="flex items-start justify-between gap-3 py-2 text-xs">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <DietMark vegType={item.veg_type} jainFriendly={item.jain_friendly} />
                  <span className="inline-flex shrink-0 items-center rounded bg-[#f2ece2] px-1.5 py-0.5 text-[10px] font-semibold text-[#5a5048] tabular-nums">
                    {item.quantity}×
                  </span>
                  <span className="truncate font-medium text-[#1f1a17]">{item.name}</span>
                </div>
                {item.allergens.length > 0 && (
                  <p className="pl-6 text-[10px] text-[#867b72]">
                    Contains {item.allergens.map(formatAllergen).join(', ')}
                  </p>
                )}
              </div>
              <span className="shrink-0 font-semibold text-[#1f1a17] tabular-nums">
                {formatPaise(item.line_total_paise, { exact: true })}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-between text-sm">
          <span className="text-[#5a5048]">
            Total{' '}
            <span className="text-xs text-[#867b72] tabular-nums">
              ({itemCount} {itemCount === 1 ? 'item' : 'items'})
            </span>
          </span>
          <span className="font-display text-base font-bold text-[#1f1a17] tabular-nums">
            {formatPaise(preview.summary.total_paise, { exact: true })}
          </span>
        </div>

        {isHighValue && (
          <p className="rounded-xl border border-[#f1d59c] bg-[#fef4df] px-3 py-2 text-xs leading-relaxed text-[#7a4706]">
            {isStageTwo
              ? 'Final step: this order is above ₹2,000. Confirm below only if you want to place it now.'
              : 'Orders above ₹2,000 need two quick confirmations. Approving here moves to step 2 without placing the order yet.'}
          </p>
        )}

        {isActivePending && (
          <div className="space-y-2 pt-0.5">
            {isStale ? (
              <p className="text-xs font-medium text-[#b42318]">
                Your cart or profile changed since this preview was created. Ask Genie for an updated
                preview before confirming.
              </p>
            ) : countdown.expired ? (
              <p className="text-xs font-medium text-[#b42318]">
                This preview expired. Ask Genie for a fresh order preview.
              </p>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={disabled}
                  onClick={onApprove}
                  className="flex-1"
                >
                  {isStageTwo
                    ? 'Confirm & place order'
                    : isHighValue
                      ? 'Approve step 1'
                      : 'Confirm order'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={disabled}
                  onClick={onDecline}
                  className="sm:px-4"
                >
                  Decline
                </Button>
              </div>
            )}
            {!isStale && !countdown.expired && (
              <p className="text-[11px] text-[#867b72]">
                Tapping confirm replies “yes” in chat to continue checkout.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

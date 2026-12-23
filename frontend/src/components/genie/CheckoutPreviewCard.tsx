import { useEffect, useState } from 'react'
import { Clock, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react'
import { formatCountdown, formatEtaBasis, formatPaise } from '../../lib/format'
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

  return (
    <div
      className={`mt-2.5 overflow-hidden rounded-2xl border bg-white ${
        isActionable
          ? isHighValue
            ? 'border-[#e5b35a] shadow-sm'
            : 'border-[#e85d26]/50 shadow-sm'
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
            <ShieldAlert className="h-4 w-4 text-[#965807]" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-[#1e7a4c]" />
          )}
          <span className="font-display text-xs font-bold tracking-wide text-[#1f1a17] uppercase">
            {isStageTwo
              ? 'Final confirmation (Step 2 of 2)'
              : isHighValue
                ? 'Extra confirmation needed (Step 1 of 2)'
                : 'Order Preview'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isActivePending ? (
            <Badge tone={countdown.expired || isStale ? 'danger' : 'warm'} className="tabular-nums">
              <Clock className="h-3 w-3" />
              {isStale ? 'Changed' : countdown.label}
            </Badge>
          ) : (
            <Badge tone="neutral">Previous preview</Badge>
          )}
        </div>
      </div>

      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-display text-sm font-semibold text-[#1f1a17]">
              {preview.summary.restaurant?.name ?? preview.summary.restaurant_id}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6b6057]">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-[#e85d26]" />
                {preview.summary.delivery.city}
                {preview.summary.delivery.address ? ` — ${preview.summary.delivery.address}` : ''}
              </span>
            </p>
          </div>
          {preview.summary.eta_minutes != null && (
            <span className="shrink-0 rounded-lg bg-[#f2ece2] px-2 py-1 text-xs font-medium text-[#1f1a17] tabular-nums">
              {preview.summary.eta_minutes} min
            </span>
          )}
        </div>

        <ul className="divide-y divide-[#f2ece2] border-y border-[#f2ece2]">
          {preview.summary.items.map((item) => (
            <li key={item.dish_id} className="flex items-center justify-between gap-2 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <DietMark vegType={item.veg_type} jainFriendly={item.jain_friendly} />
                <span className="truncate font-medium text-[#1f1a17]">
                  {item.quantity} × {item.name}
                </span>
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
            {preview.summary.eta_basis && (
              <span className="text-[11px] text-[#867b72]">
                ({formatEtaBasis(preview.summary.eta_basis)})
              </span>
            )}
          </span>
          <span className="font-display text-base font-bold text-[#1f1a17] tabular-nums">
            {formatPaise(preview.summary.total_paise, { exact: true })}
          </span>
        </div>

        {isHighValue && (
          <p className="rounded-xl border border-[#f1d59c] bg-[#fef4df] px-3 py-2 text-xs leading-relaxed text-[#7a4706]">
            {isStageTwo
              ? 'Final confirmation step: this order exceeds ₹2,000. Confirming now sends your explicit final "yes" to place the order.'
              : 'Orders above ₹2,000 require two separate confirmations. The first confirmation advances to stage 2 without placing the order.'}
          </p>
        )}

        {isActivePending && (
          <div className="space-y-2 pt-1">
            {isStale ? (
              <p className="text-xs font-medium text-[#b42318]">
                Your cart or profile changed since this preview was issued. Ask Genie to generate a
                fresh preview before confirming.
              </p>
            ) : countdown.expired ? (
              <p className="text-xs font-medium text-[#b42318]">
                This preview expired. Ask Genie for a fresh checkout preview.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={disabled}
                  onClick={onApprove}
                  className="flex-1 sm:flex-none"
                >
                  {isStageTwo
                    ? 'Confirm & place order (yes)'
                    : isHighValue
                      ? 'Approve step 1 (yes)'
                      : 'Confirm order (yes)'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={disabled}
                  onClick={onDecline}
                >
                  Decline (no)
                </Button>
              </div>
            )}
            <p className="text-[11px] text-[#867b72]">
              Confirming replies to Genie on your behalf to continue checkout.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

import { Wallet } from 'lucide-react'
import { formatPaise } from '../../lib/format'
import type { CartResponse } from '../../types/api'

export function CartBudgetCard({ cart }: { cart: CartResponse }) {
  const budget = cart.constraints.budget_paise
  const remaining = budget == null ? null : budget - cart.total_paise
  const ratio = budget && budget > 0 ? Math.min(100, Math.round((cart.total_paise / budget) * 100)) : 0
  const isOver = remaining != null && remaining < 0
  const isNearLimit = !isOver && budget != null && budget > 0 && ratio >= 80
  const hasNotes =
    cart.active_constraints.budget_paise != null ||
    cart.active_constraints.budget_override_paise != null ||
    cart.active_constraints.max_price_paise != null

  return (
    <div
      className={`space-y-2.5 rounded-xl border p-3 transition-colors ${
        isOver
          ? 'border-[#f4c7c1] bg-[#fef0ee]/70'
          : isNearLimit
            ? 'border-[#f1d59c] bg-[#fef9ec]'
            : 'border-[#e8e0d3] bg-[#faf7f2]/80'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#1f1a17]">
        <span className="inline-flex items-center gap-1.5">
          <Wallet
            className={`h-3.5 w-3.5 ${
              isOver ? 'text-[#b42318]' : isNearLimit ? 'text-[#b86e0c]' : 'text-[#e85d26]'
            }`}
          />
          Meal budget
        </span>
        <span className="tabular-nums">{budget == null ? 'No limit' : formatPaise(budget)}</span>
      </div>

      {budget != null && budget > 0 && (
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-[#e8e0d3]/80"
          role="progressbar"
          aria-valuenow={Math.min(100, ratio)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Budget usage"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isOver ? 'bg-[#b42318]' : isNearLimit ? 'bg-[#b86e0c]' : 'bg-[#1e7a4c]'
            }`}
            style={{ width: `${cart.total_paise === 0 ? 0 : Math.max(4, ratio)}%` }}
          />
        </div>
      )}

      <dl className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <div className="flex gap-1.5">
          <dt className="text-[#6b6057]">Current total</dt>
          <dd className="font-medium text-[#1f1a17]">{formatPaise(cart.total_paise)}</dd>
        </div>
        {remaining != null && (
          <div
            className={`flex gap-1.5 ${
              isOver ? 'text-[#b42318]' : isNearLimit ? 'text-[#965807]' : 'text-[#17643e]'
            }`}
          >
            <dt>{isOver ? 'Over by' : 'Left'}</dt>
            <dd className="font-semibold">{formatPaise(Math.abs(remaining))}</dd>
          </div>
        )}
      </dl>

      {hasNotes && (
        <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px] text-[#5a5048]">
          {cart.active_constraints.budget_paise != null && (
            <span className="rounded-md bg-white/85 px-2 py-0.5 border border-[#e5dccf] tabular-nums">
              Meal cap: {formatPaise(cart.active_constraints.budget_paise)}
            </span>
          )}
          {cart.active_constraints.budget_override_paise != null && (
            <span className="rounded-md bg-white/85 px-2 py-0.5 border border-[#e5dccf] tabular-nums">
              One-time cap: {formatPaise(cart.active_constraints.budget_override_paise)}
              {cart.active_constraints.budget_override_profile_version !== cart.profile_version
                ? ' (needs update)'
                : ''}
            </span>
          )}
          {cart.active_constraints.max_price_paise != null && (
            <span className="rounded-md bg-white/85 px-2 py-0.5 border border-[#e5dccf] tabular-nums">
              Max {formatPaise(cart.active_constraints.max_price_paise)}/dish
            </span>
          )}
        </div>
      )}
    </div>
  )
}

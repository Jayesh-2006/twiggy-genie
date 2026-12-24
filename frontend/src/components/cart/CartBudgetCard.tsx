import { Wallet } from 'lucide-react'
import { formatPaise } from '../../lib/format'
import type { CartResponse } from '../../types/api'

export function CartBudgetCard({ cart }: { cart: CartResponse }) {
  const budget = cart.constraints.budget_paise
  const remaining = budget == null ? null : budget - cart.total_paise

  return (
    <div className="rounded-xl border border-[#e8e0d3] bg-[#faf7f2]/80 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#1f1a17]">
        <span className="inline-flex items-center gap-1.5">
          <Wallet className="h-3.5 w-3.5 text-[#e85d26]" />
          Enforced cart budget
        </span>
        <span className="tabular-nums">{budget == null ? 'No limit' : formatPaise(budget)}</span>
      </div>
      {cart.active_constraints.budget_paise != null && <div className="text-xs">Temporary meal cap: {formatPaise(cart.active_constraints.budget_paise)}</div>}
      {cart.active_constraints.budget_override_paise != null && <div className="text-xs">Saved-budget override: {formatPaise(cart.active_constraints.budget_override_paise)}{cart.active_constraints.budget_override_profile_version !== cart.profile_version ? " (stale)" : ""}</div>}
      {cart.active_constraints.max_price_paise != null && <div className="text-xs">Per-item limit: {formatPaise(cart.active_constraints.max_price_paise)}</div>}
      <dl className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
        <div className="flex gap-1.5">
          <dt className="text-[#6b6057]">Spent</dt>
          <dd>{formatPaise(cart.total_paise)}</dd>
        </div>
        {remaining != null && (
          <div className={remaining < 0 ? 'flex gap-1.5 text-[#b42318]' : 'flex gap-1.5'}>
            <dt>{remaining < 0 ? 'Over budget' : 'Remaining'}</dt>
            <dd className="font-semibold">{formatPaise(Math.abs(remaining))}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

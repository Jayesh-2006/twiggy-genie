import { useEffect, useState, type FormEvent } from 'react'
import { Pencil, Wallet, X } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useCartMutations } from '../../hooks/useCart'
import { ApiError, formatApiError } from '../../lib/api'
import { formatPaise, isValidInrInput } from '../../lib/format'
import type { CartResponse } from '../../types/api'
import { Button } from '../ui/Button'

interface CartBudgetCardProps {
  cart: CartResponse
}

export function CartBudgetCard({ cart }: CartBudgetCardProps) {
  const { profile } = useAuth()
  const { setCartBudget, isBusy } = useCartMutations()

  const [editing, setEditing] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)

  const savedBudgetPaise = profile?.default_budget_paise ?? null
  const tempBudgetPaise = cart.active_constraints.budget_paise ?? null
  const overrideBudgetPaise = cart.active_constraints.budget_override_paise ?? null
  const overrideIsExpired =
    overrideBudgetPaise != null &&
    cart.active_constraints.budget_override_profile_version !== cart.profile_version
  const perItemCapPaise = cart.active_constraints.max_price_paise ?? null
  const effectiveBudgetPaise = cart.constraints.budget_paise ?? null

  const hasTempBudget = tempBudgetPaise != null || overrideBudgetPaise != null

  // Sync editor closed if a version conflict refreshes the cart or external change removes budget
  useEffect(() => {
    if (!editing) {
      setError(null)
    }
  }, [editing])

  const openEditor = () => {
    setError(null)
    setInput(tempBudgetPaise != null ? String(tempBudgetPaise / 100) : '')
    setEditing(true)
  }

  const handleSave = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmed = input.trim()
    if (trimmed === '' || !isValidInrInput(trimmed)) {
      setError('Enter a non-negative INR amount with up to 2 decimal places (0 is allowed).')
      return
    }
    setCartBudget.mutate(
      { budget: trimmed, expected_version: cart.version },
      {
        onSuccess: () => {
          setEditing(false)
          setInput('')
          setError(null)
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'CART_VERSION_CONFLICT') {
            setEditing(false)
            setError(null)
          } else {
            setError(formatApiError(err))
          }
        },
      },
    )
  }

  const handleRemove = () => {
    setError(null)
    setCartBudget.mutate(
      { budget: null, expected_version: cart.version },
      {
        onSuccess: () => {
          setEditing(false)
          setInput('')
          setError(null)
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'CART_VERSION_CONFLICT') {
            setEditing(false)
            setError(null)
          } else {
            setError(formatApiError(err))
          }
        },
      },
    )
  }

  return (
    <div className="rounded-xl border border-[#e8e0d3] bg-[#faf7f2]/80 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1f1a17]">
          <Wallet className="h-3.5 w-3.5 text-[#e85d26]" />
          Order budget
        </span>

        {!editing && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={openEditor}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#e85d26] transition hover:bg-[#fff1e9] disabled:opacity-40"
            >
              <Pencil className="h-3 w-3" />
              {tempBudgetPaise != null ? 'Edit' : 'Set'}
            </button>
            {hasTempBudget && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleRemove}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#6b6057] transition hover:bg-[#fef0ee] hover:text-[#b42318] disabled:opacity-40"
              >
                <X className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>
        )}
      </div>

      {/* Distinct budget rows — explicit null check so 0 paise renders as ₹0 */}
      <dl className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="rounded-lg bg-white px-2.5 py-1.5 border border-[#efe9df]">
          <dt className="text-[#867b72]">Saved</dt>
          <dd className="mt-0.5 font-semibold text-[#1f1a17] tabular-nums">
            {savedBudgetPaise != null ? formatPaise(savedBudgetPaise) : 'No limit'}
          </dd>
        </div>

        <div className="rounded-lg bg-white px-2.5 py-1.5 border border-[#efe9df]">
          <dt className="text-[#867b72]">Temporary</dt>
          <dd
            className={`mt-0.5 font-semibold tabular-nums ${
              tempBudgetPaise != null ? 'text-[#c24616]' : 'text-[#6b6057]'
            }`}
          >
            {tempBudgetPaise != null ? formatPaise(tempBudgetPaise) : 'Not set'}
          </dd>
        </div>

        <div className="rounded-lg bg-white px-2.5 py-1.5 border border-[#e5dccf]">
          <dt className="text-[#867b72]">Effective</dt>
          <dd className="mt-0.5 font-bold text-[#1f1a17] tabular-nums">
            {effectiveBudgetPaise != null ? formatPaise(effectiveBudgetPaise) : 'No limit'}
          </dd>
        </div>
      </dl>

      {(overrideBudgetPaise != null || perItemCapPaise != null) && (
        <div className="space-y-1 text-[11px] text-[#6b6057]">
          {overrideBudgetPaise != null && (
            <p className="flex items-center justify-between gap-2 rounded-lg bg-[#fef4df] px-2.5 py-1 text-[#7a4706]">
              <span>Saved-budget override{overrideIsExpired ? ' (expired)' : ''}</span>
              <strong className="tabular-nums">{formatPaise(overrideBudgetPaise)}</strong>
            </p>
          )}
          {perItemCapPaise != null && (
            <p className="flex items-center justify-between gap-2 rounded-lg bg-[#f2ece2] px-2.5 py-1 text-[#5a5048]">
              <span>Per-item price cap</span>
              <strong className="tabular-nums">{formatPaise(perItemCapPaise)}</strong>
            </p>
          )}
        </div>
      )}

      {editing && (
        <form onSubmit={handleSave} className="space-y-2 pt-0.5">
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-[#6b6057]">
                ₹
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="e.g. 350"
                aria-label="Temporary cart budget in INR"
                autoFocus
                className="h-8 w-full rounded-lg border border-[#dfd6c8] bg-white pl-6 pr-2.5 text-xs text-[#1f1a17] tabular-nums focus:border-[#e85d26] focus:outline-none"
              />
            </div>
            <Button type="submit" size="sm" loading={setCartBudget.isPending} disabled={isBusy}>
              Save
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={setCartBudget.isPending}
              onClick={() => {
                setEditing(false)
                setError(null)
              }}
            >
              Cancel
            </Button>
          </div>
          <p className="text-[10px] leading-snug text-[#867b72]">
            Applies to this cart only. Removing it restores your saved profile budget without
            changing diet or allergy preferences.
          </p>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-[#fef0ee] px-2.5 py-1.5 text-[11px] text-[#911b13]">
          {error}
        </p>
      )}
    </div>
  )
}

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Search } from 'lucide-react'
import { api, formatApiError } from '../../lib/api'
import { useCartMutations } from '../../hooks/useCart'
import { formatAllergen, formatPaise } from '../../lib/format'
import type { CartItemResponse } from '../../types/api'
import { Button } from '../ui/Button'
import { DietMark, SpiceIndicator } from '../ui/DietMark'
import { EmptyState, ErrorBanner, Spinner } from '../ui/Feedback'
import { Modal } from '../ui/Modal'

interface SwapDishModalProps {
  open: boolean
  onClose: () => void
  restaurantId: string
  restaurantName: string
  oldItem: CartItemResponse
  cartVersion: number
}

export function SwapDishModal({
  open,
  onClose,
  restaurantId,
  restaurantName,
  oldItem,
  cartVersion,
}: SwapDishModalProps) {
  const [search, setSearch] = useState('')
  const { swapItem } = useCartMutations()
  const [swapError, setSwapError] = useState<string | null>(null)

  const menuQuery = useQuery({
    queryKey: ['swap-menu', restaurantId, search.trim()],
    queryFn: () =>
      api.getMenu(restaurantId, {
        query: search.trim() || undefined,
        limit: 50,
      }),
    enabled: open,
  })

  const eligibleDishes = (menuQuery.data?.dishes ?? []).filter(
    (d) => d.id !== oldItem.dish_id,
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Swap ${oldItem.name}`}
      subtitle={`Pick a dish from ${restaurantName} to replace it. Your quantity (${oldItem.quantity}) stays the same.`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#867b72]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter dishes from this restaurant…"
            className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] pl-9 pr-3 text-sm text-[#1f1a17] placeholder:text-[#867b72] focus:border-[#e85d26] focus:bg-white focus:outline-none"
          />
        </div>

        {swapError && <ErrorBanner message={swapError} />}

        {menuQuery.isLoading ? (
          <Spinner label="Loading dishes…" />
        ) : menuQuery.isError ? (
          <ErrorBanner message={formatApiError(menuQuery.error)} />
        ) : eligibleDishes.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight className="h-5 w-5" />}
            title="No matching replacements found"
            description="Try clearing the filter or check your diet, allergy, and budget preferences."
          />
        ) : (
          <ul className="divide-y divide-[#efe9df]">
            {eligibleDishes.map((dish) => (
              <li key={dish.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <DietMark vegType={dish.veg_type} jainFriendly={dish.jain_friendly} />
                    <span className="truncate text-sm font-medium text-[#1f1a17]">
                      {dish.name}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6b6057]">
                    <span className="font-semibold text-[#1f1a17] tabular-nums">
                      {formatPaise(dish.price_paise)}
                    </span>
                    <SpiceIndicator level={dish.spice_level} />
                    {dish.allergens.length > 0 && (
                      <span className="text-[11px] text-[#867b72]">
                        Contains {dish.allergens.map(formatAllergen).join(', ')}
                      </span>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={swapItem.isPending && swapItem.variables?.new_dish_id === dish.id}
                  disabled={swapItem.isPending}
                  onClick={() => {
                    setSwapError(null)
                    swapItem.mutate(
                      {
                        old_dish_id: oldItem.dish_id,
                        new_dish_id: dish.id,
                        quantity: oldItem.quantity,
                        expected_version: cartVersion,
                      },
                      {
                        onSuccess: () => onClose(),
                        onError: (err) => setSwapError(formatApiError(err)),
                      },
                    )
                  }}
                >
                  Swap
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

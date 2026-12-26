import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Clock, MapPin, Minus, Plus, Search, Star, UtensilsCrossed } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useCart, useCartMutations } from '../hooks/useCart'
import { ApiError, api, formatApiError } from '../lib/api'
import { formatAllergen, formatDiet, formatEtaBasis, formatPaise, formatPriceBand, isValidInrInput } from '../lib/format'
import type { DishSummary } from '../types/api'
import { ReplaceCartModal } from '../components/cart/ReplaceCartModal'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { CuisineArt } from '../components/ui/CuisineArt'
import { DietMark, SpiceIndicator } from '../components/ui/DietMark'
import { EmptyState, ErrorBanner, MenuSkeleton } from '../components/ui/Feedback'

export function MenuPage() {
  const { restaurantId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const requestedCity = searchParams.get('city') ?? undefined

  const { profile } = useAuth()
  const { data: cart } = useCart()
  const { addItem, setItemQuantity, replaceCart, isBusy } = useCartMutations()
  const { showToast } = useToast()

  const [query, setQuery] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [spiceMin, setSpiceMin] = useState('')
  const [inlineError, setInlineError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<{ dish: DishSummary; error?: string } | null>(null)

  const priceInvalid = maxPrice.trim() !== '' && !isValidInrInput(maxPrice)

  const menuQuery = useQuery({
    queryKey: [
      'menu',
      restaurantId,
      requestedCity,
      query.trim(),
      priceInvalid ? '' : maxPrice.trim(),
      spiceMin,
    ],
    queryFn: () =>
      api.getMenu(restaurantId, {
        city: requestedCity,
        query: query.trim() || undefined,
        max_price: priceInvalid ? undefined : maxPrice.trim() || undefined,
        spice_min: spiceMin || undefined,
        limit: 100,
      }),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === restaurantId &&
      previousQuery?.queryKey[2] === requestedCity
        ? previousData
        : undefined,
    enabled: Boolean(restaurantId) && !priceInvalid,
  })

  if (menuQuery.isLoading) {
    return <MenuSkeleton />
  }

  if (menuQuery.isError) {
    return (
      <div className="space-y-4">
        <Link to="/explore" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5a5048] hover:text-[#1f1a17]">
          <ArrowLeft className="h-4 w-4" />
          Back to Explore
        </Link>
        <ErrorBanner title="Menu unavailable" message={formatApiError(menuQuery.error)} />
      </div>
    )
  }

  const data = menuQuery.data
  if (!data) return null

  const { restaurant, dishes, constraints } = data
  const isOtherCity = Boolean(
    profile && restaurant.city.toLowerCase() !== profile.city.toLowerCase(),
  )
  const qtyByDish = new Map<string, number>(
    (cart?.items ?? []).map((item) => [item.dish_id, item.quantity]),
  )

  const handleAdd = (dish: DishSummary) => {
    setInlineError(null)
    addItem.mutate(
      { dish_id: dish.id, quantity: 1, expected_version: cart?.version },
      {
        onSuccess: () => showToast(`Added ${dish.name}`, 'success'),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'CART_RESTAURANT_CONFLICT') {
            setConflict({ dish })
          } else {
            setInlineError(formatApiError(err))
          }
        },
      },
    )
  }

  const handleSetQty = (dishId: string, quantity: number) => {
    setInlineError(null)
    setItemQuantity.mutate(
      {
        dishId,
        payload: { quantity: Math.max(0, quantity), expected_version: cart?.version },
      },
      {
        onError: (err) => setInlineError(formatApiError(err)),
      },
    )
  }

  return (
    <div className="space-y-6">
      <Link
        to="/explore"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5a5048] transition hover:text-[#1f1a17]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to restaurants
      </Link>

      {/* Restaurant Header */}
      <section className="overflow-hidden rounded-2xl border border-[#e8e0d3] bg-white shadow-xs">
        <CuisineArt
          cuisine={restaurant.cuisine}
          name={restaurant.name}
          isOpen={restaurant.is_open}
        />
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
                {restaurant.name}
              </h1>
              <Badge tone={restaurant.is_open ? 'success' : 'danger'}>
                {restaurant.is_open ? 'Open now' : 'Closed'}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#5a5048]">
              <span className="inline-flex items-center gap-1 font-semibold text-[#17643e] tabular-nums">
                <Star className="h-4 w-4 fill-[#1e7a4c] text-[#1e7a4c]" />
                {restaurant.rating.toFixed(1)}
              </span>
              <span>{restaurant.cuisine}</span>
              <span>{formatPriceBand(restaurant.price_band)}</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#e85d26]" />
                {restaurant.city} ({restaurant.distance_km.toFixed(1)} km)
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-[#867b72]" />
                {restaurant.open_hours}
              </span>
            </div>

            <p className="text-xs text-[#867b72]">
              Delivery estimate: {formatEtaBasis(restaurant.eta_basis)}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 sm:justify-end">
            <Badge tone="success">{formatDiet(constraints.diet)}</Badge>
            {constraints.allergens.map((a) => (
              <Badge key={a} tone="neutral">
                No {formatAllergen(a)}
              </Badge>
            ))}
            {constraints.max_price_paise != null && (
              <Badge tone="warm" className="tabular-nums">
                Cap {formatPaise(constraints.max_price_paise)}
              </Badge>
            )}
          </div>
        </div>
      </section>

      {isOtherCity && (
        <ErrorBanner
          tone="warning"
          message={`This restaurant is in ${restaurant.city}, which is outside your saved delivery city (${profile?.city}). You can browse the menu, but adding items is blocked until you update your profile delivery city.`}
        />
      )}

      {!restaurant.is_open && (
        <ErrorBanner
          tone="warning"
          title="Restaurant is currently closed"
          message="This restaurant is closed right now and isn't accepting orders."
        />
      )}

      {inlineError && <ErrorBanner message={inlineError} />}
      {priceInvalid && (
        <ErrorBanner message="Max price must be a non-negative INR amount with up to 2 decimal places." />
      )}

      {/* Menu filters */}
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#867b72]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter dishes by name…"
            className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-white pl-10 pr-3 text-sm focus:border-[#e85d26] focus:outline-none"
          />
        </div>
        <input
          type="text"
          inputMode="decimal"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max price (₹)"
          className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-white px-3 text-sm tabular-nums focus:border-[#e85d26] focus:outline-none sm:w-36"
        />
        <select
          value={spiceMin}
          onChange={(e) => setSpiceMin(e.target.value)}
          aria-label="Minimum spice level"
          className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-white px-3 text-sm focus:border-[#e85d26] focus:outline-none sm:w-36"
        >
          <option value="">Any spice</option>
          {[0, 1, 2, 3, 4, 5].map((lvl) => (
            <option key={lvl} value={lvl}>
              Spice {lvl}+
            </option>
          ))}
        </select>
      </div>

      {/* Dish list */}
      {dishes.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed className="h-5 w-5" />}
          title="No matching dishes"
          description={
            restaurant.is_open
              ? 'No dishes on this menu match your diet, allergy, budget, or search filters.'
              : 'This restaurant is currently closed and cannot accept orders.'
          }
        />
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#6b6057]">
            <span>
              Showing <strong className="font-semibold text-[#1f1a17] tabular-nums">{dishes.length}</strong>{' '}
              matching {dishes.length === 1 ? 'dish' : 'dishes'}
            </span>
            <span className="text-[11px] text-[#867b72]">
              Allergen labels are informational and cannot guarantee zero kitchen cross-contamination.
            </span>
          </div>

          <ul className="grid gap-3 md:grid-cols-2">
            {dishes.map((dish) => {
              const qty = qtyByDish.get(dish.id) ?? 0
              const canModify = restaurant.is_open && !isOtherCity

              return (
                <li
                  key={dish.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[#e8e0d3] bg-white p-4 shadow-xs transition hover:border-[#d4c7b5]"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex flex-wrap items-center gap-2">
                        <DietMark vegType={dish.veg_type} jainFriendly={dish.jain_friendly} />
                        <h2 className="font-display text-sm font-semibold text-[#1f1a17] sm:text-base">
                          {dish.name}
                        </h2>
                      </div>
                      <span className="font-display shrink-0 text-base font-bold text-[#1f1a17] tabular-nums">
                        {formatPaise(dish.price_paise)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6b6057]">
                      <SpiceIndicator level={dish.spice_level} />
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Star className="h-3 w-3 fill-[#e5a231] text-[#e5a231]" />
                        {dish.rating.toFixed(1)}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3 text-[#867b72]" />
                        {dish.prep_minutes}m prep · ~{dish.eta_minutes}m ETA
                      </span>
                    </div>

                    {dish.allergens.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] text-[#867b72]">Contains:</span>
                        {dish.allergens.map((a) => (
                          <Badge key={a} tone="neutral">
                            {formatAllergen(a)}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end border-t border-[#f2ece2] pt-3">
                    {qty > 0 ? (
                      <div className="inline-flex overflow-hidden items-center rounded-xl border border-[#e85d26] bg-[#fff1e9]">
                        <button
                          type="button"
                          disabled={isBusy || !canModify}
                          aria-label={`Decrease quantity of ${dish.name}`}
                          onClick={() => handleSetQty(dish.id, qty - 1)}
                          className="flex h-8 w-8 items-center justify-center text-[#cf4c19] transition hover:bg-[#ffe3d3] disabled:opacity-40"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[28px] text-center text-sm font-bold text-[#1f1a17] tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy || !canModify}
                          aria-label={`Increase quantity of ${dish.name}`}
                          onClick={() => handleSetQty(dish.id, qty + 1)}
                          className="flex h-8 w-8 items-center justify-center text-[#cf4c19] transition hover:bg-[#ffe3d3] disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        disabled={isBusy || !canModify}
                        onClick={() => handleAdd(dish)}
                        icon={<Plus className="h-3.5 w-3.5" />}
                      >
                        {isOtherCity ? 'Different city' : restaurant.is_open ? 'Add' : 'Closed'}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {conflict && cart && (
        <ReplaceCartModal
          open={Boolean(conflict)}
          onClose={() => setConflict(null)}
          currentRestaurantName={cart.restaurant?.name ?? cart.restaurant_id ?? 'another restaurant'}
          nextRestaurantName={restaurant.name}
          itemSummary={conflict.dish.name}
          error={conflict.error}
          loading={replaceCart.isPending}
          onConfirm={() => {
            replaceCart.mutate(
              {
                items: [{ dish_id: conflict.dish.id, quantity: 1 }],
                expected_version: cart.version,
              },
              {
                onSuccess: () => setConflict(null),
                onError: (err) =>
                  setConflict((prev) => (prev ? { ...prev, error: formatApiError(err) } : null)),
              },
            )
          }}
        />
      )}
    </div>
  )
}

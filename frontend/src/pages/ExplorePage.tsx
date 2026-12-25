import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useCart, useCartMutations } from '../hooks/useCart'
import { ApiError, api, formatApiError } from '../lib/api'
import { ALLERGEN_OPTIONS, CITIES, CUISINES, DIET_OPTIONS } from '../lib/config'
import {
  formatAllergen,
  formatDiet,
  formatEtaBasis,
  formatPaise,
  formatPriceBand,
  isValidInrInput,
} from '../lib/format'
import type { AllergenLabel, Diet, DishSummary, RestaurantMatch } from '../types/api'
import { ReplaceCartModal } from '../components/cart/ReplaceCartModal'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { CuisineArt } from '../components/ui/CuisineArt'
import { DietMark } from '../components/ui/DietMark'
import { EmptyState, ErrorBanner, RestaurantGridSkeleton } from '../components/ui/Feedback'

const PAGE_SIZE = 12

export function ExplorePage() {
  const { profile } = useAuth()
  const { data: cart } = useCart()
  const { addItem, replaceCart } = useCartMutations()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [geniePrompt, setGeniePrompt] = useState('')
  const [city, setCity] = useState(profile?.city ?? 'Bengaluru')
  const [cuisine, setCuisine] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [query, setQuery] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [diet, setDiet] = useState<Diet | ''>('')
  const [extraAllergens, setExtraAllergens] = useState<AllergenLabel[]>([])
  const [maxPrice, setMaxPrice] = useState('')
  const [minRating, setMinRating] = useState('')
  const [maxEta, setMaxEta] = useState('')
  const [spiceMin, setSpiceMin] = useState('')
  const [offset, setOffset] = useState(0)

  const [conflict, setConflict] = useState<{
    dish: DishSummary
    restaurant: RestaurantMatch
    error?: string
  } | null>(null)

  const filterValidationError =
    maxPrice.trim() !== '' && !isValidInrInput(maxPrice)
      ? 'Max price must be a non-negative INR value with up to 2 decimal places.'
      : null

  const searchQuery = useQuery({
    queryKey: [
      'restaurants',
      {
        city,
        cuisine,
        query,
        diet,
        extraAllergens,
        maxPrice: filterValidationError ? '' : maxPrice,
        minRating,
        maxEta,
        spiceMin,
        offset,
      },
    ],
    queryFn: () =>
      api.searchRestaurants({
        city: city || undefined,
        cuisine: cuisine || undefined,
        query: query || undefined,
        diet: diet || undefined,
        allergens: extraAllergens.length > 0 ? extraAllergens : undefined,
        max_price: maxPrice.trim() || undefined,
        min_rating: minRating || undefined,
        max_eta: maxEta || undefined,
        spice_min: spiceMin || undefined,
        offset,
        limit: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
    enabled: !filterValidationError,
  })

  const activeFilterCount = [
    diet !== '',
    extraAllergens.length > 0,
    maxPrice.trim() !== '',
    minRating !== '',
    maxEta !== '',
    spiceMin !== '',
  ].filter(Boolean).length

  const isOtherCity = Boolean(
    profile && city.toLowerCase() !== profile.city.toLowerCase(),
  )

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
    setOffset(0)
    setQuery(searchInput.trim())
  }

  const handleGenieLaunch = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = geniePrompt.trim()
    navigate('/genie', { state: trimmed ? { initialPrompt: trimmed } : undefined })
  }

  const clearAllFilters = () => {
    setCuisine('')
    setSearchInput('')
    setQuery('')
    setDiet('')
    setExtraAllergens([])
    setMaxPrice('')
    setMinRating('')
    setMaxEta('')
    setSpiceMin('')
    setOffset(0)
  }

  const toggleAllergen = (val: AllergenLabel) => {
    setOffset(0)
    setExtraAllergens((prev) =>
      prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val],
    )
  }

  const handleQuickAdd = (dish: DishSummary, restaurant: RestaurantMatch) => {
    addItem.mutate(
      {
        dish_id: dish.id,
        quantity: 1,
        expected_version: cart?.version,
      },
      {
        onSuccess: () => {
          showToast(`Added ${dish.name} to cart`, 'success')
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'CART_RESTAURANT_CONFLICT') {
            setConflict({ dish, restaurant })
          }
        },
      },
    )
  }

  const data = searchQuery.data
  const restaurants = data?.restaurants ?? []
  const total = data?.total ?? 0
  const hasPrev = offset > 0
  const hasNext = offset + PAGE_SIZE < total

  return (
    <div className="space-y-6">
      {/* Compact Genie launcher banner */}
      <section className="rounded-2xl border border-[#2f2824] bg-[#1f1a17] p-5 text-[#faf7f2] sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#e85d26]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#ffbf9f]">
              <Sparkles className="h-3.5 w-3.5" />
              Ask Genie
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
              What are you craving in {city}?
            </h1>
            <p className="text-xs text-[#cfc5ba] sm:text-sm">
              Share your craving, budget, or allergies — Genie finds matching dishes and updates your cart.
            </p>
          </div>

          <form onSubmit={handleGenieLaunch} className="flex w-full flex-col gap-2 sm:flex-row lg:max-w-lg">
            <input
              type="text"
              value={geniePrompt}
              onChange={(e) => setGeniePrompt(e.target.value)}
              placeholder='Try: "Veg dinner under ₹350 without peanuts"'
              className="h-11 w-full rounded-xl border border-white/15 bg-white/10 px-3.5 text-sm text-white placeholder:text-[#b5a99d] transition focus:border-[#e85d26] focus:bg-white/15 focus:outline-none sm:flex-1"
            />
            <Button type="submit" size="lg" className="shrink-0">
              Ask Genie
            </Button>
          </form>
        </div>
      </section>

      {/* Search & filter bar */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
          <div className="flex items-center gap-2 rounded-xl border border-[#dfd6c8] bg-white px-3 h-11 md:w-48 shrink-0">
            <MapPin className="h-4 w-4 shrink-0 text-[#e85d26]" />
            <label htmlFor="explore-city" className="sr-only">
              City
            </label>
            <select
              id="explore-city"
              value={city}
              onChange={(e) => {
                setCity(e.target.value)
                setOffset(0)
              }}
              className="w-full bg-transparent text-sm font-medium text-[#1f1a17] focus:outline-none"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSearchSubmit} className="relative flex flex-1 gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#867b72]" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search restaurants, cuisines, or dishes (e.g. Masala Dosa, Biryani)…"
                className="h-11 w-full rounded-xl border border-[#dfd6c8] bg-white pl-10 pr-3 text-sm text-[#1f1a17] placeholder:text-[#867b72] focus:border-[#e85d26] focus:outline-none"
              />
            </div>
            <Button type="submit" variant="dark" size="lg">
              Search
            </Button>
          </form>

          <Button
            variant={filtersOpen || activeFilterCount > 0 ? 'primary' : 'secondary'}
            size="lg"
            onClick={() => setFiltersOpen((prev) => !prev)}
            icon={<SlidersHorizontal className="h-4 w-4" />}
            className="shrink-0"
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Button>
        </div>

        {/* Cuisine chips */}
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setCuisine('')
              setOffset(0)
            }}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
              cuisine === ''
                ? 'border-[#1f1a17] bg-[#1f1a17] text-white'
                : 'border-[#dfd6c8] bg-white text-[#5a5048] hover:bg-[#f2ece2]'
            }`}
          >
            All cuisines
          </button>
          {CUISINES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setCuisine((prev) => (prev === c ? '' : c))
                setOffset(0)
              }}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                cuisine === c
                  ? 'border-[#e85d26] bg-[#e85d26] text-white'
                  : 'border-[#dfd6c8] bg-white text-[#5a5048] hover:bg-[#f2ece2]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {/* Expanded filter panel */}
        {filtersOpen && (
          <div className="animate-fade-in-up space-y-4 rounded-2xl border border-[#e8e0d3] bg-white p-4 shadow-xs sm:p-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <label htmlFor="f-diet" className="text-xs font-medium text-[#5a5048]">
                  Stricter diet filter
                </label>
                <select
                  id="f-diet"
                  value={diet}
                  onChange={(e) => {
                    setDiet(e.target.value as Diet | '')
                    setOffset(0)
                  }}
                  className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs focus:border-[#e85d26] focus:outline-none"
                >
                  <option value="">Use saved ({profile ? formatDiet(profile.diet) : 'default'})</option>
                  {DIET_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="f-rating" className="text-xs font-medium text-[#5a5048]">
                  Minimum rating
                </label>
                <select
                  id="f-rating"
                  value={minRating}
                  onChange={(e) => {
                    setMinRating(e.target.value)
                    setOffset(0)
                  }}
                  className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs focus:border-[#e85d26] focus:outline-none"
                >
                  <option value="">Any rating</option>
                  <option value="3.5">3.5★ and above</option>
                  <option value="4.0">4.0★ and above</option>
                  <option value="4.3">4.3★ and above</option>
                  <option value="4.5">4.5★ and above</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="f-price" className="text-xs font-medium text-[#5a5048]">
                  Max dish price (₹)
                </label>
                <input
                  id="f-price"
                  type="text"
                  inputMode="decimal"
                  value={maxPrice}
                  onChange={(e) => {
                    setMaxPrice(e.target.value)
                    setOffset(0)
                  }}
                  placeholder="e.g. 250"
                  className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs tabular-nums focus:border-[#e85d26] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="f-eta" className="text-xs font-medium text-[#5a5048]">
                  Max ETA (minutes)
                </label>
                <input
                  id="f-eta"
                  type="number"
                  min={0}
                  max={180}
                  value={maxEta}
                  onChange={(e) => {
                    setMaxEta(e.target.value)
                    setOffset(0)
                  }}
                  placeholder="e.g. 35"
                  className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs tabular-nums focus:border-[#e85d26] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="f-spice" className="text-xs font-medium text-[#5a5048]">
                  Minimum spice (0–5)
                </label>
                <select
                  id="f-spice"
                  value={spiceMin}
                  onChange={(e) => {
                    setSpiceMin(e.target.value)
                    setOffset(0)
                  }}
                  className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-2.5 text-xs focus:border-[#e85d26] focus:outline-none"
                >
                  <option value="">Any spice</option>
                  {[0, 1, 2, 3, 4, 5].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      Level {lvl}+
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-medium text-[#5a5048]">Exclude allergens:</span>
                {ALLERGEN_OPTIONS.map((a) => {
                  const selected = extraAllergens.includes(a.value)
                  return (
                    <button
                      key={a.value}
                      type="button"
                      onClick={() => toggleAllergen(a.value)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                        selected
                          ? 'border-[#b42318] bg-[#fef0ee] text-[#911b13]'
                          : 'border-[#dfd6c8] bg-[#faf7f2] text-[#5a5048] hover:bg-[#efe9de]'
                      }`}
                    >
                      {a.label}
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#e85d26] hover:text-[#cf4c19]"
              >
                <X className="h-3.5 w-3.5" />
                Reset all
              </button>
            </div>
            <p className="text-[11px] text-[#867b72]">
              Your saved diet, allergies, and current order limits always apply — filters narrow results further.
            </p>
          </div>
        )}

        {/* Warnings and effective constraints */}
        {isOtherCity && (
          <ErrorBanner
            tone="warning"
            message={`Browsing ${city} (approximate city-center ETA). Your saved delivery city is ${profile?.city}; ordering from another city is blocked unless you update your profile.`}
          />
        )}

        {filterValidationError && <ErrorBanner message={filterValidationError} />}

        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6b6057]">
            <p>
              <strong className="font-semibold text-[#1f1a17] tabular-nums">{total}</strong>{' '}
              {total === 1 ? 'restaurant' : 'restaurants'} in{' '}
              <strong className="font-semibold text-[#1f1a17]">{data.city}</strong>
              {query && (
                <>
                  {' '}
                  matching <span className="font-medium text-[#1f1a17]">“{query}”</span>
                </>
              )}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#867b72]">Applied filters:</span>
              <Badge tone="success">{formatDiet(data.constraints.diet)}</Badge>
              {data.constraints.allergens.map((a) => (
                <Badge key={a} tone="neutral">
                  No {formatAllergen(a)}
                </Badge>
              ))}
              {data.constraints.max_price_paise != null && (
                <Badge tone="warm" className="tabular-nums">
                  ≤ {formatPaise(data.constraints.max_price_paise)}/dish
                </Badge>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Results grid */}
      {searchQuery.isLoading ? (
        <RestaurantGridSkeleton count={6} />
      ) : searchQuery.isError ? (
        <ErrorBanner
          title="Could not load restaurants"
          message={formatApiError(searchQuery.error)}
          action={
            <Button size="sm" variant="secondary" onClick={() => void searchQuery.refetch()}>
              Retry
            </Button>
          }
        />
      ) : restaurants.length === 0 ? (
        <EmptyState
          icon={<Store className="h-5 w-5" />}
          title="No matching restaurants found"
          description="No open restaurants matched your search and food preferences."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onClick={clearAllFilters}>
                Clear filters
              </Button>
              <Button onClick={() => navigate('/genie')}>Ask Genie for help</Button>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {restaurants.map((restaurant) => {
              const previewEta = restaurant.dishes[0]?.eta_minutes
              return (
                <article
                  key={restaurant.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[#e8e0d3] bg-white shadow-xs transition duration-150 hover:-translate-y-0.5 hover:border-[#d4c7b5] hover:shadow-md hover:shadow-[#1f1a17]/5"
                >
                  <Link
                    to={`/restaurants/${encodeURIComponent(restaurant.id)}?city=${encodeURIComponent(city)}`}
                    className="block"
                  >
                    <CuisineArt
                      cuisine={restaurant.cuisine}
                      name={restaurant.name}
                      isOpen={restaurant.is_open}
                    />
                  </Link>

                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/restaurants/${encodeURIComponent(restaurant.id)}?city=${encodeURIComponent(city)}`}
                        className="min-w-0 flex-1"
                      >
                        <h2 className="font-display truncate text-base font-bold text-[#1f1a17] group-hover:text-[#e85d26] transition-colors">
                          {restaurant.name}
                        </h2>
                      </Link>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#e9f5ee] px-1.5 py-0.5 text-xs font-bold text-[#17643e] tabular-nums">
                        <Star className="h-3 w-3 fill-[#1e7a4c] text-[#1e7a4c]" />
                        {restaurant.rating.toFixed(1)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6b6057]">
                      <span>{formatPriceBand(restaurant.price_band)}</span>
                      <span>·</span>
                      <span className="tabular-nums">{restaurant.distance_km.toFixed(1)} km</span>
                      {previewEta != null && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3 text-[#e85d26]" />
                            ~{previewEta}m
                          </span>
                        </>
                      )}
                      {!restaurant.is_open && <Badge tone="danger">Closed</Badge>}
                    </div>

                    <p className="mt-0.5 text-[11px] text-[#867b72]">
                      {restaurant.open_hours} · {formatEtaBasis(restaurant.eta_basis)}
                    </p>

                    {/* Eligible dish previews */}
                    {restaurant.dishes.length > 0 && (
                      <ul className="mt-3.5 space-y-2 border-t border-[#f2ece2] pt-3">
                        {restaurant.dishes.map((dish) => (
                          <li key={dish.id} className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <DietMark vegType={dish.veg_type} jainFriendly={dish.jain_friendly} />
                              <span className="truncate text-xs font-medium text-[#1f1a17]">
                                {dish.name}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="text-xs font-semibold text-[#1f1a17] tabular-nums">
                                {formatPaise(dish.price_paise)}
                              </span>
                              {restaurant.is_open && !isOtherCity && (
                                <button
                                  type="button"
                                  disabled={addItem.isPending}
                                  onClick={() => handleQuickAdd(dish, restaurant)}
                                  aria-label={`Add ${dish.name} to cart`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#f5c7b1] bg-[#fff1e9] text-[#e85d26] transition hover:bg-[#e85d26] hover:text-white disabled:opacity-40"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-auto flex items-center justify-between pt-4">
                      <span className="text-[11px] font-medium text-[#867b72] tabular-nums">
                        {restaurant.eligible_dish_count}{' '}
                        {restaurant.eligible_dish_count === 1 ? 'matching dish' : 'matching dishes'}
                      </span>
                      <Link
                        to={`/restaurants/${encodeURIComponent(restaurant.id)}?city=${encodeURIComponent(city)}`}
                        className="text-xs font-semibold text-[#e85d26] hover:text-[#cf4c19]"
                      >
                        View menu →
                      </Link>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>

          {/* Pagination */}
          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between rounded-2xl border border-[#e8e0d3] bg-white px-4 py-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={!hasPrev}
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
                disabled={!hasNext}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </>
      )}

      {/* Restaurant conflict confirmation modal */}
      {conflict && cart && (
        <ReplaceCartModal
          open={Boolean(conflict)}
          onClose={() => setConflict(null)}
          currentRestaurantName={cart.restaurant?.name ?? cart.restaurant_id ?? 'another restaurant'}
          nextRestaurantName={conflict.restaurant.name}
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

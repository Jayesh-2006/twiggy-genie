import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BrainCircuit,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { newerCart, CART_QUERY_KEY } from '../hooks/useCart'
import { ApiError, api, formatApiError } from '../lib/api'
import { ALLERGEN_OPTIONS, CITIES, CUISINES, DIET_OPTIONS, DIET_RANK } from '../lib/config'
import {
  formatAllergen,
  formatDateTime,
  formatPaise,
  formatPeriod,
  isValidInrInput,
} from '../lib/format'
import type { AllergenLabel, Diet, ProfilePatch } from '../types/api'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { ErrorBanner, Spinner } from '../components/ui/Feedback'
import { Modal } from '../components/ui/Modal'

export function ProfilePage() {
  const { profile, setProfile, refreshProfile } = useAuth()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [city, setCity] = useState(profile?.city ?? 'Bengaluru')
  const [address, setAddress] = useState(profile?.address ?? '')
  const [lat, setLat] = useState(profile?.lat != null ? String(profile.lat) : '')
  const [lng, setLng] = useState(profile?.lng != null ? String(profile.lng) : '')
  const [diet, setDiet] = useState<Diet>(profile?.diet ?? 'veg')
  const [allergens, setAllergens] = useState<AllergenLabel[]>(
    (profile?.allergens ?? []) as AllergenLabel[],
  )
  const [budget, setBudget] = useState(
    profile?.default_budget_paise != null ? String(profile.default_budget_paise / 100) : '',
  )
  const [preferredSpice, setPreferredSpice] = useState(
    profile?.preferred_spice != null ? String(profile.preferred_spice) : '',
  )
  const [favoriteCuisines, setFavoriteCuisines] = useState<string[]>(
    profile?.favorite_cuisines ?? [],
  )
  const [currentPassword, setCurrentPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [cartViolationsNotice, setCartViolationsNotice] = useState<string | null>(null)
  const [resetModalOpen, setResetModalOpen] = useState(false)

  // Re-sync form if profile version updates from server
  useEffect(() => {
    if (!profile) return
    setCity(profile.city)
    setAddress(profile.address ?? '')
    setLat(profile.lat != null ? String(profile.lat) : '')
    setLng(profile.lng != null ? String(profile.lng) : '')
    setDiet(profile.diet)
    setAllergens(profile.allergens as AllergenLabel[])
    setBudget(profile.default_budget_paise != null ? String(profile.default_budget_paise / 100) : '')
    setPreferredSpice(profile.preferred_spice != null ? String(profile.preferred_spice) : '')
    setFavoriteCuisines(profile.favorite_cuisines)
  }, [profile?.version]) // eslint-disable-line react-hooks/exhaustive-deps

  const preferencesQuery = useQuery({
    queryKey: ['preferences'],
    queryFn: api.getPreferences,
  })

  const toggleLearningMutation = useMutation({
    mutationFn: (enabled: boolean) => api.updatePreferences({ learning_enabled: enabled }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['preferences'], updated)
      showToast(
        updated.learning_enabled
          ? 'Preference learning enabled for future delivered orders.'
          : 'Preference learning disabled and learned data cleared.',
        'info',
      )
    },
    onError: (err) => showToast(formatApiError(err), 'error'),
  })

  const resetLearningMutation = useMutation({
    mutationFn: api.resetPreferences,
    onSuccess: (updated) => {
      queryClient.setQueryData(['preferences'], updated)
      setResetModalOpen(false)
      showToast('Learned preferences reset. Your order history is unchanged.', 'success')
    },
    onError: (err) => showToast(formatApiError(err), 'error'),
  })

  // Detect whether current edits relax safety constraints (requiring password reauthentication)
  const parsedBudgetPaise = (() => {
    if (budget.trim() === '') return null
    if (!isValidInrInput(budget)) return undefined
    return Math.round(Number(budget.trim()) * 100)
  })()

  const isRelaxingSafety = Boolean(
    profile &&
      (DIET_RANK[diet] > DIET_RANK[profile.diet] ||
        profile.allergens.some((saved) => !allergens.includes(saved as AllergenLabel)) ||
        (profile.default_budget_paise != null &&
          (parsedBudgetPaise === null ||
            (parsedBudgetPaise !== undefined && parsedBudgetPaise > profile.default_budget_paise)))),
  )

  const updateProfileMutation = useMutation({
    mutationFn: (payload: ProfilePatch) => api.updateProfile(payload),
    onSuccess: (res) => {
      setProfile(res)
      queryClient.setQueryData<typeof res.cart>(CART_QUERY_KEY, previous => newerCart(previous, res.cart))
      void queryClient.invalidateQueries({ queryKey: ['restaurants'] })
      setCurrentPassword('')
      setFormError(null)
      if (!res.cart.is_valid && res.cart.violations.length > 0) {
        setCartViolationsNotice(
          `Profile saved, and your cart was revalidated: ${res.cart.violations.map((v) => v.message).join(' · ')}. Incompatible items were kept so you can adjust or remove them.`,
        )
      } else {
        setCartViolationsNotice(null)
      }
      showToast('Profile saved and cart revalidated', 'success')
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'PROFILE_VERSION_CONFLICT') {
        void refreshProfile()
      }
      setFormError(formatApiError(err))
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!profile) return
    setFormError(null)
    setCartViolationsNotice(null)

    if (!isValidInrInput(budget)) {
      setFormError('Default budget must be a non-negative INR amount with up to 2 decimal places.')
      return
    }

    const latTrim = lat.trim()
    const lngTrim = lng.trim()
    if ((latTrim === '') !== (lngTrim === '')) {
      setFormError('Provide both latitude and longitude together, or leave both blank.')
      return
    }

    const patch: ProfilePatch = {
      city,
      address: address.trim() === '' ? null : address.trim(),
      diet,
      allergens,
      budget: budget.trim() === '' ? null : Number(budget.trim()),
      preferred_spice: preferredSpice === '' ? null : Number(preferredSpice),
      favorite_cuisines: favoriteCuisines,
      expected_version: profile.version,
    }

    const origLat = profile.lat != null ? String(profile.lat) : ''
    const origLng = profile.lng != null ? String(profile.lng) : ''
    if (latTrim !== origLat || lngTrim !== origLng) {
      if (latTrim === '' && lngTrim === '') {
        patch.lat = null
        patch.lng = null
      } else {
        const parsedLat = Number(latTrim)
        const parsedLng = Number(lngTrim)
        if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
          setFormError('Latitude must be between -90 and 90.')
          return
        }
        if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
          setFormError('Longitude must be between -180 and 180.')
          return
        }
        patch.lat = parsedLat
        patch.lng = parsedLng
      }
    }

    if (isRelaxingSafety) {
      if (!currentPassword) {
        setFormError('Enter your account password to confirm relaxing diet, allergen, or budget constraints.')
        return
      }
      patch.current_password = currentPassword
    }

    updateProfileMutation.mutate(patch)
  }

  const toggleAllergen = (value: AllergenLabel) => {
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    )
  }

  const toggleCuisine = (value: string) => {
    setFavoriteCuisines((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    )
  }

  if (!profile) return <Spinner label="Loading profile…" />

  const prefData = preferencesQuery.data
  const learned = prefData?.learned_preferences ?? {}
  const hasLearned = Boolean(prefData && prefData.learning_enabled && prefData.orders_analyzed > 0)

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
          Profile & Preferences
        </h1>
        <p className="mt-1 text-sm text-[#6b6057]">
          Your saved preferences always apply when you browse or chat. Below them, you can control
          what Twiggy learns from delivered orders.
        </p>
      </div>

      {/* SECTION 1: Explicit Profile Settings */}
      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe9df] pb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#1e7a4c]" />
            <div>
              <h2 className="font-display text-base font-bold text-[#1f1a17]">
                Saved profile & food preferences
              </h2>
              <p className="text-xs text-[#6b6057]">
                {profile.name}
                {profile.email ? ` · ${profile.email}` : ''}
              </p>
            </div>
          </div>
          <Badge tone="success">Always applied</Badge>
        </div>

        {formError && <ErrorBanner message={formError} />}
        {cartViolationsNotice && <ErrorBanner tone="warning" title="Cart revalidated" message={cartViolationsNotice} />}

        {/* Delivery location */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
            Delivery location
          </h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="p-city" className="text-sm font-medium text-[#1f1a17]">
                City
              </label>
              <select
                id="p-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="p-address" className="text-sm font-medium text-[#1f1a17]">
                Delivery address
              </label>
              <input
                id="p-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, area, landmark"
                className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="p-lat" className="text-xs font-medium text-[#5a5048]">
                Latitude (optional, for more accurate ETA)
              </label>
              <input
                id="p-lat"
                type="text"
                inputMode="decimal"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                placeholder="e.g. 12.9716"
                className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-3 text-xs tabular-nums focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="p-lng" className="text-xs font-medium text-[#5a5048]">
                Longitude (optional, for more accurate ETA)
              </label>
              <input
                id="p-lng"
                type="text"
                inputMode="decimal"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                placeholder="e.g. 77.5946"
                className="h-9 w-full rounded-lg border border-[#dfd6c8] bg-[#faf7f2] px-3 text-xs tabular-nums focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
          <p className="text-[11px] text-[#867b72]">
            Changing city or address without new coordinates clears old coordinates and falls back to the approximate city center.
          </p>
        </div>

        <hr className="border-[#efe9df]" />

        {/* Safety rules */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
            Diet, allergies & budget
          </h3>
          <div className="grid gap-2 sm:grid-cols-4">
            {DIET_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setDiet(option.value)}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  diet === option.value
                    ? 'border-[#e85d26] bg-[#fff1e9] text-[#1f1a17]'
                    : 'border-[#e5dccf] bg-[#faf7f2] text-[#5a5048] hover:border-[#cfc3b1]'
                }`}
              >
                <p className="text-xs font-semibold">{option.label}</p>
                <p className="mt-0.5 text-[10px] leading-tight text-[#6b6057]">
                  {option.description}
                </p>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-[#1f1a17]">Excluded allergens</span>
            <div className="flex flex-wrap gap-2">
              {ALLERGEN_OPTIONS.map((item) => {
                const selected = allergens.includes(item.value)
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => toggleAllergen(item.value)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? 'border-[#b42318] bg-[#fef0ee] text-[#911b13]'
                        : 'border-[#dfd6c8] bg-white text-[#5a5048] hover:bg-[#f5efe6]'
                    }`}
                  >
                    {selected ? `Exclude ${item.label}` : item.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="p-budget" className="text-sm font-medium text-[#1f1a17]">
                Default budget per order (₹, optional)
              </label>
              <input
                id="p-budget"
                type="text"
                inputMode="decimal"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="No default cap"
                className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm tabular-nums focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="p-spice" className="text-sm font-medium text-[#1f1a17]">
                Preferred spice level
              </label>
              <select
                id="p-spice"
                value={preferredSpice}
                onChange={(e) => setPreferredSpice(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
              >
                <option value="">No preference</option>
                {[0, 1, 2, 3, 4, 5].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl} / 5
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-[#1f1a17]">
              Favorite cuisines (optional)
            </span>
            <div className="flex flex-wrap gap-2">
              {CUISINES.map((c) => {
                const selected = favoriteCuisines.includes(c)
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleCuisine(c)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? 'border-[#1f1a17] bg-[#1f1a17] text-white'
                        : 'border-[#dfd6c8] bg-white text-[#5a5048] hover:bg-[#f5efe6]'
                    }`}
                  >
                    {c}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Password reauthentication banner when relaxing */}
        {isRelaxingSafety && (
          <div className="space-y-3 rounded-xl border border-[#f1d59c] bg-[#fef4df] p-4">
            <div className="flex items-start gap-2.5 text-xs text-[#7a4706]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong>Password confirmation required:</strong> You are relaxing a saved dietary,
                allergen, or default budget constraint. Confirm your account password here — never
                share passwords in Genie chat.
              </p>
            </div>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter your current account password"
              aria-label="Current password to confirm safety relaxation"
              className="h-10 w-full rounded-xl border border-[#e0c794] bg-white px-3 text-sm text-[#1f1a17] focus:border-[#e85d26] focus:outline-none sm:max-w-sm"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#efe9df] pt-4">
          <p className="text-[11px] text-[#867b72]">
            Saving refreshes your cart and clears any unconfirmed checkout preview.
          </p>
          <Button
            type="submit"
            loading={updateProfileMutation.isPending}
            icon={<Save className="h-4 w-4" />}
          >
            Save profile
          </Button>
        </div>
      </form>

      {/* SECTION 2: Learned Preferences (G2) */}
      <section className="space-y-5 rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#efe9df] pb-4">
          <div className="flex items-start gap-2.5">
            <BrainCircuit className="mt-0.5 h-5 w-5 shrink-0 text-[#965807]" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-[#1f1a17]">
                  Automatically learned preferences
                </h2>
                <Badge tone="info">Suggestions</Badge>
              </div>
              <p className="mt-0.5 text-xs text-[#6b6057]">
                Learned from delivered orders only — recent orders carry more weight. Never overrides
                your saved preferences or explicit requests.
              </p>
            </div>
          </div>

          {prefData && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={prefData.learning_enabled}
                disabled={toggleLearningMutation.isPending}
                onClick={() => toggleLearningMutation.mutate(!prefData.learning_enabled)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                  prefData.learning_enabled ? 'bg-[#1e7a4c]' : 'bg-[#cfc6b8]'
                }`}
              >
                <span className="sr-only">Toggle preference learning</span>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    prefData.learning_enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              <span className="text-xs font-medium text-[#1f1a17]">
                {prefData.learning_enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          )}
        </div>

        {preferencesQuery.isLoading ? (
          <Spinner label="Loading learned preferences…" />
        ) : preferencesQuery.isError ? (
          <ErrorBanner message={formatApiError(preferencesQuery.error)} />
        ) : !prefData?.learning_enabled ? (
          <div className="rounded-xl border border-dashed border-[#dfd6c8] bg-[#faf7f2] px-4 py-6 text-center text-sm text-[#6b6057]">
            Preference learning is currently disabled. Enabling it will learn only from future
            delivered orders — orders placed while disabled are never learned retroactively.
          </div>
        ) : !hasLearned ? (
          <div className="rounded-xl border border-dashed border-[#dfd6c8] bg-[#faf7f2] px-4 py-6 text-center text-sm text-[#6b6057]">
            No delivered orders analyzed yet since{' '}
            {prefData.reset_at ? formatDateTime(prefData.reset_at) : 'account creation'}. Once an
            order is delivered, your personalized insights will appear here.
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[#faf7f2] p-3.5">
                <p className="text-[11px] font-medium text-[#867b72]">Delivered orders analyzed</p>
                <p className="font-display mt-0.5 text-xl font-bold text-[#1f1a17] tabular-nums">
                  {prefData.orders_analyzed}
                </p>
              </div>
              <div className="rounded-xl bg-[#faf7f2] p-3.5">
                <p className="text-[11px] font-medium text-[#867b72]">Weighted avg order spend</p>
                <p className="font-display mt-0.5 text-xl font-bold text-[#1f1a17] tabular-nums">
                  {learned.average_order_total_paise != null
                    ? formatPaise(learned.average_order_total_paise)
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-[#faf7f2] p-3.5">
                <p className="text-[11px] font-medium text-[#867b72]">Inferred spice level</p>
                <p className="font-display mt-0.5 text-xl font-bold text-[#1f1a17] tabular-nums">
                  {learned.preferred_spice != null ? `${learned.preferred_spice} / 5` : '—'}
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {learned.favorite_cuisines && learned.favorite_cuisines.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#efe9df] p-4">
                  <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
                    Favorite cuisines
                  </h3>
                  <ul className="space-y-2">
                    {learned.favorite_cuisines.map((item) => (
                      <li key={item.cuisine} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-[#1f1a17]">{item.cuisine}</span>
                          <span className="text-[#867b72] tabular-nums">
                            {Math.round(item.score * 100)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#f2ece2]">
                          <div
                            className="h-1.5 rounded-full bg-[#e85d26]"
                            style={{ width: `${Math.max(4, Math.round(item.score * 100))}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {learned.favorite_restaurants && learned.favorite_restaurants.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#efe9df] p-4">
                  <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
                    Favorite restaurants
                  </h3>
                  <ul className="space-y-2">
                    {learned.favorite_restaurants.map((item) => (
                      <li key={item.restaurant_id} className="space-y-1">
                        <div className="flex justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-[#1f1a17]">{item.name}</span>
                          <span className="shrink-0 text-[#867b72] tabular-nums">
                            {Math.round(item.score * 100)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#f2ece2]">
                          <div
                            className="h-1.5 rounded-full bg-[#1e7a4c]"
                            style={{ width: `${Math.max(4, Math.round(item.score * 100))}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {learned.favorite_dishes && learned.favorite_dishes.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#efe9df] p-4">
                  <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
                    Frequently ordered dishes
                  </h3>
                  <ul className="space-y-2">
                    {learned.favorite_dishes.map((item) => (
                      <li key={item.dish_id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-[#1f1a17]">{item.name}</span>
                          <span className="shrink-0 text-[#867b72] tabular-nums">
                            {Math.round(item.score * 100)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#f2ece2]">
                          <div
                            className="h-1.5 rounded-full bg-[#b86e0c]"
                            style={{ width: `${Math.max(4, Math.round(item.score * 100))}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {learned.usual_order_periods && learned.usual_order_periods.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#efe9df] p-4">
                  <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
                    Usual order periods (IST)
                  </h3>
                  <ul className="space-y-1.5 text-xs">
                    {learned.usual_order_periods.map((item) => (
                      <li key={item.period} className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#1f1a17]">
                          {formatPeriod(item.period)}
                        </span>
                        <span className="text-[#867b72] tabular-nums">
                          {Math.round(item.score * 100)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {prefData && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#efe9df] pt-4 text-[11px] text-[#867b72]">
            <span>
              Updated {formatDateTime(prefData.updated_at)}
              {prefData.reset_at ? ` · Last reset ${formatDateTime(prefData.reset_at)}` : ''}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setResetModalOpen(true)}
              icon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              Reset learned data
            </Button>
          </div>
        )}
      </section>

      <div className="flex items-start gap-2 rounded-xl bg-[#f2ece2]/70 px-4 py-3 text-xs text-[#5a5048]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#867b72]" />
        <p>
          Current saved allergies: <strong>{profile.allergens.length > 0 ? profile.allergens.map(formatAllergen).join(', ') : 'None'}</strong>.
          Menu allergen labels are informational and cannot guarantee zero kitchen cross-contamination.
        </p>
      </div>

      <Modal
        open={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title="Reset learned preferences?"
        subtitle="Clears inferred cuisines, dishes, restaurants, spend, and timing insights. Your order history, explicit profile, and learning toggle stay intact."
        maxWidthClass="max-w-sm"
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setResetModalOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={resetLearningMutation.isPending}
            onClick={() => resetLearningMutation.mutate()}
          >
            Reset learned preferences
          </Button>
        </div>
      </Modal>
    </div>
  )
}

import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { formatApiError } from '../lib/api'
import { ALLERGEN_OPTIONS, CITIES, CUISINES, DIET_OPTIONS } from '../lib/config'
import { isValidInrInput } from '../lib/format'
import type { AllergenLabel, Diet } from '../types/api'
import { Button } from '../components/ui/Button'
import { ErrorBanner } from '../components/ui/Feedback'
import { TwiggyLogo } from '../components/ui/TwiggyLogo'

export function SignupPage() {
  const { signup, isAuthenticated } = useAuth()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [city, setCity] = useState<string>('Bengaluru')
  const [address, setAddress] = useState('')
  const [diet, setDiet] = useState<Diet>('veg')
  const [allergens, setAllergens] = useState<AllergenLabel[]>([])
  const [budget, setBudget] = useState('')
  const [preferredSpice, setPreferredSpice] = useState<string>('')
  const [favoriteCuisines, setFavoriteCuisines] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  if (isAuthenticated) {
    return <Navigate to="/explore" replace />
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!name.trim() || !email.trim() || !address.trim()) {
      setError('Please complete your name, email, and delivery address.')
      return
    }
    if (password.length < 8 || password.length > 128) {
      setError('Password must be between 8 and 128 characters.')
      return
    }
    if (!isValidInrInput(budget)) {
      setError('Default budget must be a non-negative INR amount with up to 2 decimal places.')
      return
    }

    setLoading(true)
    try {
      await signup({
        name: name.trim(),
        email: email.trim(),
        password,
        city,
        address: address.trim(),
        diet,
        allergens,
        budget: budget.trim() === '' ? null : Number(budget.trim()),
        preferred_spice: preferredSpice === '' ? null : Number(preferredSpice),
        favorite_cuisines: favoriteCuisines,
      })
      navigate('/explore', { replace: true })
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#faf7f2] px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <TwiggyLogo />
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17] sm:text-3xl">
              Create your Twiggy account
            </h1>
            <p className="mt-1 text-sm text-[#6b6057]">
              Add your delivery address and food preferences once — Twiggy keeps every order aligned with them.
            </p>
          </div>
        </div>

        {error && <ErrorBanner message={error} />}

        <form
          onSubmit={handleSubmit}
          className="space-y-6 rounded-2xl border border-[#e8e0d3] bg-white p-6 shadow-xs sm:p-8"
        >
          {/* Account */}
          <section className="space-y-4">
            <h2 className="font-display text-sm font-bold tracking-wide text-[#5a5048] uppercase">
              Account details
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="signup-name" className="block text-sm font-medium text-[#1f1a17]">
                  Full name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="signup-email" className="block text-sm font-medium text-[#1f1a17]">
                  Email address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="aarav@example.com"
                  className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="signup-password" className="block text-sm font-medium text-[#1f1a17]">
                Password
              </label>
              <input
                id="signup-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>
          </section>

          <hr className="border-[#efe9df]" />

          {/* Delivery */}
          <section className="space-y-4">
            <h2 className="font-display text-sm font-bold tracking-wide text-[#5a5048] uppercase">
              Delivery location
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="signup-city" className="block text-sm font-medium text-[#1f1a17]">
                  City
                </label>
                <select
                  id="signup-city"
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
                <label htmlFor="signup-address" className="block text-sm font-medium text-[#1f1a17]">
                  Delivery address
                </label>
                <input
                  id="signup-address"
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="12th Main, Indiranagar"
                  className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </section>

          <hr className="border-[#efe9df]" />

          {/* Safety constraints */}
          <section className="space-y-4">
            <h2 className="font-display text-sm font-bold tracking-wide text-[#5a5048] uppercase">
              Diet & allergy preferences
            </h2>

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
              <span className="block text-sm font-medium text-[#1f1a17]">
                Allergens to exclude
              </span>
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
              <p className="text-[11px] text-[#867b72]">
                Menu allergen labels are informational and cannot guarantee zero kitchen cross-contamination.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="signup-budget" className="block text-sm font-medium text-[#1f1a17]">
                  Default budget per order (₹, optional)
                </label>
                <input
                  id="signup-budget"
                  type="text"
                  inputMode="decimal"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="e.g. 500"
                  className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm tabular-nums focus:border-[#e85d26] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="signup-spice" className="block text-sm font-medium text-[#1f1a17]">
                  Preferred spice level (optional)
                </label>
                <select
                  id="signup-spice"
                  value={preferredSpice}
                  onChange={(e) => setPreferredSpice(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3 text-sm focus:border-[#e85d26] focus:bg-white focus:outline-none"
                >
                  <option value="">No preference</option>
                  {[0, 1, 2, 3, 4, 5].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl} / 5 {lvl === 0 ? '(Mild)' : lvl === 5 ? '(Very hot)' : ''}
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
          </section>

          <Button
            type="submit"
            size="lg"
            loading={loading}
            className="w-full"
            icon={<ArrowRight className="h-4 w-4" />}
          >
            Create account & explore
          </Button>
        </form>

        <p className="text-center text-sm text-[#6b6057]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#e85d26] hover:text-[#cf4c19]">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}

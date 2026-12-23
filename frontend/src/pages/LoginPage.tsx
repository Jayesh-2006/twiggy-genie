import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, ShieldCheck, ShoppingBag, Sparkles } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { formatApiError } from '../lib/api'
import { Button } from '../components/ui/Button'
import { ErrorBanner } from '../components/ui/Feedback'
import { TwiggyLogo } from '../components/ui/TwiggyLogo'

export function LoginPage() {
  const { login, isAuthenticated, sessionNotice, clearSessionNotice } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/explore'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  if (isAuthenticated) {
    return <Navigate to={from} replace />
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    clearSessionNotice()
    if (!email.trim() || !password) {
      setError('Enter both your email address and password.')
      return
    }
    setLoading(true)
    try {
      await login({ email: email.trim(), password })
      navigate(from, { replace: true })
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="grid min-h-screen bg-[#faf7f2] lg:grid-cols-2">
      {/* Editorial brand side */}
      <div className="hidden flex-col justify-between bg-[#1f1a17] p-12 text-[#faf7f2] lg:flex">
        <div>
          <span className="inline-flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e85d26] text-white">
              <Sparkles className="h-5 w-5" />
            </span>
            <span className="font-display text-xl font-extrabold tracking-tight">Twiggy Genie</span>
          </span>
        </div>

        <div className="max-w-md space-y-6">
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight">
            Great food, ordered manually or with Genie.
          </h1>
          <p className="text-base leading-relaxed text-[#cfc5ba]">
            Explore menus across six Indian cities, keep one live cart, or ask Genie to find dishes
            and help you check out.
          </p>

          <ul className="space-y-3.5 pt-2 text-sm text-[#e8e0d6]">
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#f59d6d]" />
              <span>Always respects your diet, allergies, budget, and confirmation before placing an order.</span>
            </li>
            <li className="flex items-start gap-3">
              <ShoppingBag className="mt-0.5 h-5 w-5 shrink-0 text-[#f59d6d]" />
              <span>One live cart that stays in sync whether you browse menus or order with Genie.</span>
            </li>
            <li className="flex items-start gap-3">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#f59d6d]" />
              <span>Natural conversations with step-by-step updates and live order tracking.</span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-[#9c9085]">
          Bengaluru · Chennai · Delhi · Hyderabad · Mumbai · Pune
        </p>
      </div>

      {/* Form side */}
      <div className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-md space-y-7">
          <div className="space-y-3">
            <div className="lg:hidden">
              <TwiggyLogo />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
                Sign in to Twiggy
              </h2>
              <p className="mt-1 text-sm text-[#6b6057]">
                Sign in to browse restaurants, save your food preferences, and order with Genie.
              </p>
            </div>
          </div>

          {sessionNotice && <ErrorBanner tone="warning" message={sessionNotice} />}
          {error && <ErrorBanner message={error} />}

          <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-[#e8e0d3] bg-white p-6 shadow-xs">
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-sm font-medium text-[#1f1a17]">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-11 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3.5 text-sm text-[#1f1a17] placeholder:text-[#9a8e82] focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium text-[#1f1a17]">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="h-11 w-full rounded-xl border border-[#dfd6c8] bg-[#faf7f2] px-3.5 text-sm text-[#1f1a17] placeholder:text-[#9a8e82] focus:border-[#e85d26] focus:bg-white focus:outline-none"
              />
            </div>

            <Button
              type="submit"
              size="lg"
              loading={loading}
              className="w-full"
              icon={<ArrowRight className="h-4 w-4" />}
            >
              Sign in
            </Button>
          </form>

          <p className="text-center text-sm text-[#6b6057]">
            New to Twiggy?{' '}
            <Link to="/signup" className="font-semibold text-[#e85d26] hover:text-[#cf4c19]">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}

import { useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Compass,
  LogOut,
  MapPin,
  PlugZap,
  ReceiptText,
  ShoppingBag,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useCart } from '../../hooks/useCart'
import { formatDiet, formatPaise } from '../../lib/format'
import { CartPanel } from '../cart/CartPanel'
import { TwiggyLogo } from '../ui/TwiggyLogo'

const DESKTOP_NAV = [
  { to: '/explore', label: 'Explore', icon: Compass },
  { to: '/genie', label: 'Genie', icon: Sparkles },
  { to: '/orders', label: 'Orders', icon: ReceiptText },
  { to: '/connect-ai', label: 'Connect AI', icon: PlugZap },
]

export function AppShell({ children }: { children: ReactNode }) {
  const { profile, logout } = useAuth()
  const { data: cart } = useCart()
  const navigate = useNavigate()
  const location = useLocation()
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)

  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0
  const isGeniePage = location.pathname === '/genie'

  return (
    <div
      className={
        isGeniePage
          ? 'flex h-dvh flex-col overflow-hidden bg-[#faf7f2] text-[#1f1a17]'
          : 'flex min-h-screen flex-col bg-[#faf7f2] text-[#1f1a17]'
      }
    >
      {/* Desktop & mobile top bar */}
      <header className="sticky top-0 z-40 shrink-0 border-b border-[#e8e0d3] bg-[#faf7f2]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => navigate('/explore')}
              className="flex items-center rounded-xl focus-visible:outline-2"
              aria-label="Twiggy Genie Home"
            >
              <TwiggyLogo />
            </button>

            <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
              {DESKTOP_NAV.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? to === '/genie'
                          ? 'bg-[#1f1a17] text-[#faf7f2]'
                          : 'bg-[#fff1e9] text-[#cf4c19]'
                        : 'text-[#5a5048] hover:bg-[#f1ebe1] hover:text-[#1f1a17]'
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {profile && (
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="hidden items-center gap-1.5 rounded-full border border-[#e3dacb] bg-white px-3 py-1.5 text-xs font-medium text-[#5a5048] transition hover:border-[#cfc3b1] hover:text-[#1f1a17] lg:inline-flex"
                title="Edit delivery city and dietary preferences"
              >
                <MapPin className="h-3.5 w-3.5 text-[#e85d26]" />
                <span>{profile.city}</span>
                <span className="text-[#cfc3b1]">·</span>
                <span className="text-[#17643e]">{formatDiet(profile.diet)}</span>
                {profile.default_budget_paise != null && (
                  <>
                    <span className="text-[#cfc3b1]">·</span>
                    <span className="tabular-nums">≤{formatPaise(profile.default_budget_paise)}</span>
                  </>
                )}
              </button>
            )}

            {/* Live cart button */}
            {!isGeniePage && (
              <button
                type="button"
                onClick={() => setCartDrawerOpen(true)}
                aria-label={`Open cart, ${itemCount} items`}
                className={`relative inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${
                  itemCount > 0
                    ? 'border-[#e85d26] bg-[#e85d26] text-white hover:bg-[#cf4c19]'
                    : 'border-[#dfd6c8] bg-white text-[#1f1a17] hover:bg-[#f2ece2]'
                }`}
              >
                <ShoppingBag className="h-4 w-4" />
                <span className="hidden sm:inline tabular-nums">
                  {itemCount > 0 && cart ? formatPaise(cart.total_paise) : 'Cart'}
                </span>
                {itemCount > 0 && (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-bold tabular-nums">
                    {itemCount}
                  </span>
                )}
              </button>
            )}

            {/* User menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-expanded={userMenuOpen}
                aria-label="Account menu"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#dfd6c8] bg-white text-sm font-semibold text-[#1f1a17] transition hover:border-[#cfc3b1] hover:bg-[#f2ece2]"
              >
                {profile?.name ? profile.name.slice(0, 1).toUpperCase() : <User className="h-4 w-4" />}
              </button>

              {userMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setUserMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="animate-fade-in-up absolute right-0 z-40 mt-2 w-60 rounded-2xl border border-[#e8e0d3] bg-white p-1.5 shadow-xl shadow-[#1f1a17]/10">
                    {profile && (
                      <div className="border-b border-[#efe9df] px-3 py-2.5">
                        <p className="truncate text-sm font-semibold text-[#1f1a17]">{profile.name}</p>
                        {profile.email && (
                          <p className="truncate text-xs text-[#6b6057]">{profile.email}</p>
                        )}
                        <p className="mt-1 text-[11px] text-[#867b72]">
                          {profile.city} · {formatDiet(profile.diet)}
                        </p>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false)
                        navigate('/profile')
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-[#1f1a17] transition hover:bg-[#f5efe6]"
                    >
                      <User className="h-4 w-4 text-[#6b6057]" />
                      Profile & preferences
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false)
                        navigate('/connect-ai')
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-[#1f1a17] transition hover:bg-[#f5efe6]"
                    >
                      <PlugZap className="h-4 w-4 text-[#6b6057]" />
                      Connect external AI
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false)
                        logout()
                        navigate('/login')
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-[#b42318] transition hover:bg-[#fef0ee]"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main page content */}
      <main
        className={
          isGeniePage
            ? 'min-h-0 flex-1 overflow-hidden pb-16 md:pb-0'
            : 'mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-10'
        }
      >
        {children}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-[#e8e0d3] bg-white/95 backdrop-blur-md md:hidden"
      >
        {[
          { to: '/explore', label: 'Explore', icon: Compass },
          { to: '/genie', label: 'Genie', icon: Sparkles },
          { to: '/cart', label: 'Cart', icon: ShoppingBag, badge: itemCount },
          { to: '/orders', label: 'Orders', icon: ReceiptText },
          { to: '/profile', label: 'Profile', icon: User },
        ].map(({ to, label, icon: Icon, badge }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                isActive ? 'text-[#e85d26]' : 'text-[#6b6057]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`relative flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                    isActive ? 'bg-[#fff1e9]' : ''
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" />
                  {badge != null && badge > 0 && (
                    <span className="absolute right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#e85d26] px-1 text-[9px] font-bold text-white tabular-nums">
                      {badge}
                    </span>
                  )}
                </span>
                <span className={isActive ? 'font-semibold' : ''}>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Slide-over live cart drawer */}
      {cartDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#1f1a17]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Your cart"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCartDrawerOpen(false)
          }}
        >
          <div className="animate-slide-in-right flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#efe9df] px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1f1a17]">Your Cart</h2>
                <p className="text-xs text-[#6b6057]">Always in sync with Explore and Genie</p>
              </div>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                aria-label="Close cart drawer"
                className="rounded-lg p-1.5 text-[#7c7066] transition hover:bg-[#f2ece2] hover:text-[#1f1a17]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="soft-scroll flex-1 overflow-y-auto px-5 py-4">
              <CartPanel onNavigate={() => setCartDrawerOpen(false)} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

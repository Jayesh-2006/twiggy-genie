import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { CartPanel } from '../components/cart/CartPanel'

export function CartPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
            Your cart
          </h1>
          <p className="mt-1 text-sm text-[#6b6057]">
            One live cart that stays in sync whether you browse menus or order with Genie.
          </p>
        </div>
        <Link
          to="/genie"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1f1a17] px-3.5 py-2 text-xs font-medium text-[#faf7f2] transition hover:bg-[#352d28]"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#ffd9a0]" />
          Edit with Genie
        </Link>
      </div>

      <div className="rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <CartPanel />
      </div>
    </div>
  )
}

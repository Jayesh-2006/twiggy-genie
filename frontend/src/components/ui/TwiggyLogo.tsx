import { Sparkles } from 'lucide-react'

export function TwiggyLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-[#e85d26] text-white shadow-xs">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M5 15.5c0-3.866 3.134-7 7-7s7 3.134 7 7H5Z" fill="currentColor" />
          <rect x="3.5" y="17" width="17" height="2" rx="1" fill="currentColor" />
          <circle cx="12" cy="7" r="1.4" fill="currentColor" />
        </svg>
        <Sparkles className="absolute -right-1 -top-1 h-3.5 w-3.5 fill-[#ffd9a0] text-[#b86e0c]" />
      </span>
      {!compact && (
        <span className="flex items-baseline gap-1.5">
          <span className="font-display text-lg font-extrabold tracking-tight text-[#1f1a17]">
            Twiggy
          </span>
          <span className="rounded-md bg-[#1f1a17] px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#ffd9a0] uppercase">
            Genie
          </span>
        </span>
      )}
    </span>
  )
}

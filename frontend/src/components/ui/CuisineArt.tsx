import {
  CakeSlice,
  Fish,
  FlameKindling,
  Leaf,
  Soup,
  Store,
  UtensilsCrossed,
  Wheat,
} from 'lucide-react'

const CUISINE_STYLES: Record<string, { bg: string; accent: string; ink: string; Icon: typeof Store }> = {
  Biryani: { bg: '#faeedb', accent: '#e7d0ad', ink: '#8a4b0f', Icon: FlameKindling },
  Chinese: { bg: '#f6e8e4', accent: '#ebd0c9', ink: '#8f3023', Icon: Soup },
  Desserts: { bg: '#f8ebf0', accent: '#ebd3dc', ink: '#8c3b5b', Icon: CakeSlice },
  Healthy: { bg: '#e7f1ea', accent: '#cee2d5', ink: '#1e603d', Icon: Leaf },
  'North Indian': { bg: '#f9ebe2', accent: '#edd2c1', ink: '#944018', Icon: UtensilsCrossed },
  Seafood: { bg: '#e6eff2', accent: '#ccdde3', ink: '#1e5468', Icon: Fish },
  'South Indian': { bg: '#f5f1e1', accent: '#e5ddc0', ink: '#6e5b16', Icon: Wheat },
  'Street Food': { bg: '#f7ece0', accent: '#e9d4be', ink: '#8c4e15', Icon: Soup },
}

const DEFAULT_STYLE = { bg: '#f2ece2', accent: '#e4dacb', ink: '#5a5048', Icon: Store }

interface CuisineArtProps {
  cuisine: string
  name: string
  imageUrl?: string | null
  compact?: boolean
  isOpen?: boolean
}

/**
 * Displays catalogue imagery when provided by the backend, with a crisp
 * flat cuisine-coded visual fallback when no image URL is available.
 */
export function CuisineArt({ cuisine, name, imageUrl, compact = false, isOpen = true }: CuisineArtProps) {
  const style = CUISINE_STYLES[cuisine] ?? DEFAULT_STYLE
  const { Icon } = style

  if (imageUrl) {
    return (
      <div className={`relative overflow-hidden rounded-xl bg-[#f2ece2] ${compact ? 'h-14 w-14 shrink-0' : 'h-32 w-full'}`}>
        <img
          src={imageUrl}
          alt={name}
          className={`h-full w-full object-cover ${isOpen ? '' : 'grayscale opacity-75'}`}
          loading="lazy"
        />
      </div>
    )
  }

  const monogram = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  if (compact) {
    return (
      <div
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/5 ${isOpen ? '' : 'opacity-65 grayscale'}`}
        style={{ backgroundColor: style.bg, color: style.ink }}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5" />
      </div>
    )
  }

  return (
    <div
      className={`relative flex h-28 w-full items-end justify-between overflow-hidden rounded-t-2xl border-b border-black/5 p-4 ${isOpen ? '' : 'opacity-70 grayscale-[60%]'}`}
      style={{ backgroundColor: style.bg }}
      aria-hidden="true"
    >
      <div
        className="pointer-events-none absolute -right-5 -top-5 h-24 w-24 rounded-full opacity-70"
        style={{ backgroundColor: style.accent }}
      />
      <div
        className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-[1px]"
        style={{ color: style.ink }}
      >
        <Icon className="h-3.5 w-3.5" />
        <span>{cuisine}</span>
      </div>
      <span
        className="font-display relative z-10 text-2xl font-extrabold tracking-tight opacity-80"
        style={{ color: style.ink }}
      >
        {monogram}
      </span>
    </div>
  )
}

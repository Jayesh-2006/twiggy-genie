import { Flame } from 'lucide-react'

interface DietMarkProps {
  vegType: string
  jainFriendly?: boolean
  showLabel?: boolean
}

export function DietMark({ vegType, jainFriendly = false, showLabel = false }: DietMarkProps) {
  const isVeg = vegType === 'veg'
  const isEgg = vegType === 'egg' || vegType === 'eggetarian'
  const color = isVeg ? '#1e7a4c' : isEgg ? '#b86e0c' : '#b42318'
  const label = jainFriendly && isVeg ? 'Jain' : isVeg ? 'Veg' : isEgg ? 'Egg' : 'Non-veg'

  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <span
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-[1.5px] bg-white"
        style={{ borderColor: color }}
        aria-label={label}
      >
        {isVeg || isEgg ? (
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
        ) : (
          <span
            className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent"
            style={{ borderBottomColor: color }}
          />
        )}
      </span>
      {jainFriendly && isVeg && (
        <span className="rounded bg-[#e9f5ee] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#17643e]">
          JAIN
        </span>
      )}
      {showLabel && !(jainFriendly && isVeg) && (
        <span className="text-xs font-medium text-[#5a5048]">{label}</span>
      )}
    </span>
  )
}

export function SpiceIndicator({ level }: { level: number }) {
  if (level <= 0) {
    return <span className="text-[11px] font-medium text-[#867b72]">Mild · No heat</span>
  }
  const clamped = Math.min(5, Math.max(0, level))
  return (
    <span
      className="inline-flex items-center gap-0.5"
      title={`Spice level ${clamped} of 5`}
      aria-label={`Spice level ${clamped} out of 5`}
    >
      {Array.from({ length: 5 }, (_, idx) => (
        <Flame
          key={idx}
          className={`h-3 w-3 ${idx < clamped ? 'fill-[#e85d26] text-[#e85d26]' : 'text-[#ddd4c6]'}`}
        />
      ))}
    </span>
  )
}

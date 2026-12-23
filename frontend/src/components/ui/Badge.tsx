import type { ReactNode } from 'react'

type BadgeTone = 'neutral' | 'warm' | 'info' | 'success' | 'danger' | 'dark'

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-[#f2ece2] text-[#5a5048] border-[#e5dccf]',
  warm: 'bg-[#fff1e9] text-[#c24616] border-[#f7c7b1]',
  info: 'bg-[#fef4df] text-[#965807] border-[#f1d59c]',
  success: 'bg-[#e9f5ee] text-[#17643e] border-[#bde0cb]',
  danger: 'bg-[#fef0ee] text-[#b42318] border-[#f5c7c2]',
  dark: 'bg-[#1f1a17] text-[#faf7f2] border-[#1f1a17]',
}

interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${toneClasses[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

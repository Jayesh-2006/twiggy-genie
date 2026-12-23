import type { ReactNode } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'

export function Spinner({ label = 'Loading…', className = '' }: { label?: string; className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-2.5 py-8 text-sm text-[#6b6057] ${className}`}>
      <Loader2 className="h-4 w-4 animate-spin text-[#e85d26]" />
      <span>{label}</span>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#dfd6c8] bg-white/70 px-6 py-12 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f5efe6] text-[#867b72]">
        {icon}
      </div>
      <h3 className="font-display text-base font-semibold text-[#1f1a17]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-[#6b6057]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorBanner({
  title,
  message,
  action,
  tone = 'error',
}: {
  title?: string
  message: string
  action?: ReactNode
  tone?: 'error' | 'warning'
}) {
  const isWarning = tone === 'warning'
  return (
    <div
      role="alert"
      className={`flex flex-col gap-2.5 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
        isWarning
          ? 'border-[#f1d59c] bg-[#fef4df] text-[#7a4706]'
          : 'border-[#f4c7c1] bg-[#fef0ee] text-[#911b13]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          {title && <p className="font-semibold">{title}</p>}
          <p className={title ? 'mt-0.5 opacity-95' : ''}>{message}</p>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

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

export function RestaurantGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading restaurants" role="status">
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="animate-pulse overflow-hidden rounded-2xl border border-[#e8e0d3] bg-white"
        >
          <div className="h-28 w-full bg-[#efe9df]" />
          <div className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="h-5 w-2/3 rounded-md bg-[#efe9df]" />
              <div className="h-5 w-11 rounded-md bg-[#e9f5ee]" />
            </div>
            <div className="h-3.5 w-1/2 rounded bg-[#f2ece2]" />
            <div className="space-y-2 border-t border-[#f2ece2] pt-3">
              <div className="flex items-center justify-between gap-2">
                <div className="h-3.5 w-3/5 rounded bg-[#f2ece2]" />
                <div className="h-3.5 w-12 rounded bg-[#f2ece2]" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="h-3.5 w-1/2 rounded bg-[#f2ece2]" />
                <div className="h-3.5 w-12 rounded bg-[#f2ece2]" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function MenuSkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-label="Loading menu" role="status">
      <div className="h-4 w-32 rounded bg-[#efe9df]" />
      <div className="overflow-hidden rounded-2xl border border-[#e8e0d3] bg-white">
        <div className="h-28 w-full bg-[#efe9df]" />
        <div className="space-y-3 p-5 sm:p-6">
          <div className="h-7 w-60 rounded-lg bg-[#efe9df]" />
          <div className="h-4 w-3/4 max-w-md rounded bg-[#f2ece2]" />
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {Array.from({ length: 6 }, (_, idx) => (
          <div key={idx} className="space-y-3 rounded-2xl border border-[#e8e0d3] bg-white p-4">
            <div className="flex justify-between gap-3">
              <div className="h-5 w-1/2 rounded bg-[#efe9df]" />
              <div className="h-5 w-14 rounded bg-[#efe9df]" />
            </div>
            <div className="h-3.5 w-2/3 rounded bg-[#f2ece2]" />
            <div className="flex justify-end border-t border-[#f2ece2] pt-3">
              <div className="h-8 w-20 rounded-lg bg-[#f2ece2]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function OrderListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="animate-pulse space-y-3.5" aria-label="Loading orders" role="status">
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="space-y-3 rounded-2xl border border-[#e8e0d3] bg-white p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-5 w-32 rounded bg-[#efe9df]" />
                <div className="h-5 w-20 rounded-full bg-[#f2ece2]" />
              </div>
              <div className="h-3.5 w-48 rounded bg-[#f2ece2]" />
            </div>
            <div className="space-y-1.5 text-right">
              <div className="ml-auto h-5 w-16 rounded bg-[#efe9df]" />
              <div className="ml-auto h-3 w-14 rounded bg-[#f2ece2]" />
            </div>
          </div>
          <div className="h-3.5 w-3/4 rounded bg-[#f2ece2]" />
        </div>
      ))}
    </div>
  )
}

export function ChatHistorySkeleton() {
  return (
    <div className="animate-pulse space-y-5 py-2" aria-label="Loading conversation" role="status">
      <div className="flex justify-end">
        <div className="h-10 w-56 rounded-2xl rounded-br-sm bg-[#e8e0d3]" />
      </div>
      <div className="flex items-start gap-2.5">
        <div className="h-7 w-7 shrink-0 rounded-full bg-[#f5c7b1]" />
        <div className="w-full max-w-md space-y-2">
          <div className="h-6 w-36 rounded-full bg-[#efe9df]" />
          <div className="space-y-2 rounded-2xl rounded-tl-sm border border-[#e8e0d3] bg-white p-4">
            <div className="h-3.5 w-full rounded bg-[#f2ece2]" />
            <div className="h-3.5 w-5/6 rounded bg-[#f2ece2]" />
            <div className="h-3.5 w-2/3 rounded bg-[#f2ece2]" />
          </div>
        </div>
      </div>
      <div className="flex justify-end">
        <div className="h-10 w-40 rounded-2xl rounded-br-sm bg-[#e8e0d3]" />
      </div>
    </div>
  )
}

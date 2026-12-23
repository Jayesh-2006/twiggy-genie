import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  maxWidthClass?: string
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}: ModalProps) {
  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1f1a17]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`animate-fade-in-up flex max-h-[90vh] w-full ${maxWidthClass} flex-col rounded-t-2xl border border-[#e8e0d3] bg-white shadow-2xl sm:rounded-2xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#efe9df] px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1f1a17]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-[#6b6057]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#7c7066] transition hover:bg-[#f2ece2] hover:text-[#1f1a17]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="soft-scroll overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  )
}

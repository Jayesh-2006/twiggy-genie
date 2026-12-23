import { AlertTriangle } from 'lucide-react'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'

interface ReplaceCartModalProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  loading?: boolean
  currentRestaurantName: string
  nextRestaurantName: string
  itemSummary?: string
  error?: string | null
  title?: string
  confirmLabel?: string
}

export function ReplaceCartModal({
  open,
  onClose,
  onConfirm,
  loading = false,
  currentRestaurantName,
  nextRestaurantName,
  itemSummary,
  error,
  title = 'Start a new cart?',
  confirmLabel = 'Replace cart',
}: ReplaceCartModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="A cart can only contain dishes from one restaurant at a time."
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-[#f1d59c] bg-[#fef4df] p-3.5 text-sm text-[#7a4706]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">
            Your cart currently has items from <strong>{currentRestaurantName}</strong>. Continuing
            will replace them with{' '}
            {itemSummary ? (
              <>
                <strong>{itemSummary}</strong> from <strong>{nextRestaurantName}</strong>
              </>
            ) : (
              <strong>{nextRestaurantName}</strong>
            )}
            . Your saved diet and allergy preferences will still apply.
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-[#fef0ee] px-3 py-2 text-xs text-[#b42318]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Keep current cart
          </Button>
          <Button variant="primary" onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

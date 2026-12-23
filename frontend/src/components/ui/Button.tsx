import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark'
type Size = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
}

const variantClasses: Record<Variant, string> = {
  primary:
    'bg-[#e85d26] text-white hover:bg-[#cf4c19] border border-transparent shadow-xs disabled:bg-[#f0b49b]',
  secondary:
    'bg-white text-[#1f1a17] border border-[#dfd6c8] hover:bg-[#f7f2ea] hover:border-[#cfc3b1] disabled:text-[#a69b90]',
  ghost:
    'bg-transparent text-[#5a5048] border border-transparent hover:bg-[#efe9de] hover:text-[#1f1a17] disabled:text-[#b4a99d]',
  danger:
    'bg-[#fef0ee] text-[#b42318] border border-[#f5c7c2] hover:bg-[#fde1dd] disabled:opacity-50',
  dark:
    'bg-[#1f1a17] text-[#faf7f2] border border-transparent hover:bg-[#352d28] disabled:bg-[#8e857e]',
}

const sizeClasses: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-10 px-4 text-sm rounded-xl gap-2',
  lg: 'h-11 px-5 text-sm rounded-xl gap-2',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-colors duration-150 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

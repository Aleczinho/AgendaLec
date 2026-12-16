import { forwardRef } from 'react'
import { cn } from '@/lib/utils'

interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: 'sm' | 'md' | 'lg'
  error?: string
}

const Input = forwardRef<HTMLInputElement, InputProps>((props, ref) => {
  const {
    type,
    size = 'md',
    error,
    className,
    ...attrs
  } = props

  const sizeClasses = {
    sm: 'input-sm',
    md: '',
    lg: '',
  }[size]

  return (
    <div className="space-y-1">
      <input
        ref={ref}
        aria-invalid={error ? true : undefined}
        type={type}
        className={cn(
          'input',
          sizeClasses,
          error && 'input-error',
          className,
        )}
        {...attrs}
      />
      {error && (
        <p className="text-sm text-error">{error}</p>
      )}
    </div>
  )
})

Input.displayName = 'Input'

export { Input }
export type { InputProps }

import { forwardRef } from 'react'
import { cn } from '@/lib/utils'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline' | 'accent' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  type?: 'button' | 'submit' | 'reset'
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>((props, ref) => {
  const {
    variant = 'primary',
    size = 'md',
    type = 'button',
    className,
    children,
    ...attrs
  } = props

  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'btn',
        `btn-${variant === 'accent' ? 'primary' : variant}`,
        `btn-${size}`,
        className,
      )}
      {...attrs}
    >
      {children}
    </button>
  )
})

Button.displayName = 'Button'

export { Button }
export type { ButtonProps }

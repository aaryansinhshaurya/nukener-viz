import type { ComponentPropsWithoutRef } from 'react'

export function Button({ variant = 'ghost', className, type = 'button', ...props }: ComponentPropsWithoutRef<'button'> & {
  variant?: 'ghost' | 'primary' | 'danger'
}) {
  return <button {...props} type={type} className={'btn btn-' + variant + (className ? ' ' + className : '')} />
}

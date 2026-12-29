import { useRef, type ReactNode } from 'react'

type Props = {
  label: string
  children: ReactNode
  accept: string
  disabled?: boolean
  select: (file: File) => void
}

export function FileButton({ label, children, accept, disabled, select }: Props) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={field}
        type="file"
        hidden
        aria-label={label}
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) select(file)
        }}
      />
      <button className="btn" type="button" disabled={disabled} onClick={() => field.current?.click()}>
        {children}
      </button>
    </>
  )
}

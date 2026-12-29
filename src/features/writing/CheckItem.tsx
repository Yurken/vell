import type { ComponentProps } from 'react'
import { RecoverOriginal } from '../library/RecoverOriginal'
import type { Hit } from '../workspace/shared'

type Props = { item: Hit; current?: Hit; open: () => void; recovery?: ComponentProps<typeof RecoverOriginal> }

export function CheckItem({ item, current, open, recovery }: Props) {
  const button = (
    <button
      type="button"
      className={'list-row check-item' + (recovery ? ' fill' : '')}
      title={item.title}
      aria-current={item === current || undefined}
      data-focus={item === current ? '' : undefined}
      onClick={open}
    >
      <span className="fill cut">{item.title}</span>
      <span className="muted">{item.category}</span>
    </button>
  )
  return recovery ? (
    <div className="row" role="group" aria-label={item.title}>
      {button}
      <RecoverOriginal {...recovery} />
    </div>
  ) : (
    button
  )
}

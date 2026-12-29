import { X } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { Message } from '../../shared/model'
import { mayPause, type QuestionChange } from './questionTransfer'
import { shorten } from './shared'
import type { Assistant } from './useAssistant'

type Props = { transfer: Assistant['transfer']; release: () => void }

function TransferDialog({ transfer, release }: Props) {
  const { pending, cancel, accept } = transfer
  if (!pending) return null
  const { before } = pending
  const ordinary = pending.kind === 'incoming' && !pending.input.isolated
  function choose(action: QuestionChange['action']) {
    if (accept(action) && action !== 'clear' && !(ordinary && action === 'replace')) release()
  }
  if (pending.kind === 'incoming') {
    const pause = mayPause(before)
    return (
      <Dialog title="替换当前草稿？" onClose={cancel}>
        <p className="quote">{pending.input.prompt}</p>
        <p>
          {pause
            ? '暂存只保留问题文字，资料需重新选择。'
            : before.paused.trim()
              ? '替换会清除当前问题和已选资料，已暂存的问题不变。'
              : '替换后将清除原问题和已选资料。'}
        </p>
        <div className="actions">
          <button className="btn" data-focus onClick={cancel}>
            保留原稿
          </button>
          <button className={pause ? 'btn' : 'btn primary'} onClick={() => choose('replace')}>
            替换草稿
          </button>
          {pause && (
            <button className="btn primary" onClick={() => choose('pause')}>
              暂存并切换
            </button>
          )}
        </div>
      </Dialog>
    )
  }
  const clear = pending.kind === 'clear'
  const swap = !!before.draft.trim() && before.draft !== before.paused
  return (
    <Dialog title={clear ? '清除暂存问题？' : '恢复暂存问题？'} onClose={cancel}>
      <p className="quote">{before.paused}</p>
      {!clear && (
        <p>{swap ? '恢复会替换当前问题，互换可保留两条问题。已选资料将移除。' : '恢复后将清除已选资料。'}</p>
      )}
      <div className="actions">
        <button className="btn" data-focus onClick={cancel}>
          取消
        </button>
        {clear ? (
          <button className="btn red" onClick={() => choose('clear')}>
            确认清除
          </button>
        ) : (
          <>
            <button className={swap ? 'btn' : 'btn primary'} onClick={() => choose('restore')}>
              确认恢复
            </button>
            {swap && (
              <button className="btn primary" onClick={() => choose('swap')}>
                互换问题
              </button>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}

export function QuestionTransfer({ transfer, release }: Props) {
  const { paused, restore, clear, pending } = transfer
  return (
    <>
      {!!paused.trim() && (
        <div className="row selected-quote">
          <span className="cut fill" title={paused}>
            {shorten(paused, 96)}
          </span>
          <button
            className="ghost"
            onClick={() => {
              if (restore()) release()
            }}
          >
            恢复问题
          </button>
          <IconButton label="清除暂存问题" onClick={clear}>
            <X />
          </IconButton>
        </div>
      )}
      {pending && <TransferDialog transfer={transfer} release={release} />}
    </>
  )
}

export function UnsentQuestion({ message, assistant }: { message: Message; assistant: Assistant }) {
  return (
    <div className="exchange">
      <p className="question">{message.question}</p>
      <div className="row wrap">
        <span className="muted fill">{message.error || '尚未发送'}</span>
        <button className="btn" disabled={!!assistant.running} onClick={() => assistant.retry(message)}>
          用作草稿
        </button>
      </div>
    </div>
  )
}

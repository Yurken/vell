import { X } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { Message } from '../../shared/model'
import { mayPause, type QuestionChange } from './questionTransfer'
import { shorten } from './shared'
import type { Assistant } from './useAssistant'

type Props = { transfer: Assistant['transfer'] }

export function TransferDialog({ transfer }: Props) {
  const { pending, cancel, accept, addition } = transfer
  if (!pending) return null
  const { before } = pending
  function choose(action: QuestionChange['action']) {
    accept(action)
  }
  if (pending.kind === 'incoming') {
    const pause = mayPause(before)
    return (
      <Dialog title={addition ? '使用检索资料' : '替换当前草稿？'} onClose={cancel}>
        <p className="quote">{addition ? before.draft : pending.input.prompt}</p>
        {addition ? (
          <p>
            {addition.updated
              ? '已重选 ' + addition.count + ' 段资料，其中 ' + addition.updated + ' 段有更新。'
              : addition.count
                ? '可在原问题中追加 ' + addition.count + ' 段资料。'
                : '原问题已包含所选资料。'}
            替换草稿将仅保留「{shorten(pending.input.prompt, 60)}」和本次选择。
          </p>
        ) : (
          <p>
            {pause
              ? '暂存只保留问题文字，资料需重新选择。'
              : before.paused.trim()
                ? '替换会清除当前问题和已选资料，已暂存的问题不变。'
                : '替换后将清除原问题和已选资料。'}
          </p>
        )}
        <div className="actions">
          <button className="btn" data-focus onClick={cancel}>
            保留原稿
          </button>
          <button className={pause || addition ? 'btn' : 'btn primary'} onClick={() => choose('replace')}>
            替换草稿
          </button>
          {pause && (
            <button className={addition ? 'btn' : 'btn primary'} onClick={() => choose('pause')}>
              暂存并切换
            </button>
          )}
          {addition && (
            <button className="btn primary" onClick={addition.add}>
              {addition.updated ? '更新本次资料' : addition.count ? '加入当前问题' : '返回当前问题'}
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

export function QuestionTransfer({ transfer }: Props) {
  const { paused, restore, clear } = transfer
  return (
    <>
      {!!paused.trim() && (
        <div className="row selected-quote">
          <span className="cut fill" title={paused}>
            {shorten(paused, 96)}
          </span>
          <button className="ghost" onClick={restore}>
            恢复问题
          </button>
          <IconButton label="清除暂存问题" onClick={clear}>
            <X />
          </IconButton>
        </div>
      )}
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

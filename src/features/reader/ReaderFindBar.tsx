import { ChevronDown, ChevronUp, Pencil, X } from 'lucide-react'
import { Tool } from './ReaderTool'
import type { ReaderProps } from './shared'
import type { AnnotationTools } from './useAnnotations'
import type { FindState } from './usePdfFind'

type Props = Pick<ReaderProps, 'page' | 'onPage'> & {
  find: FindState
  edit?: AnnotationTools['open']
}

export function ReaderFindBar({ find, page, onPage, edit }: Props) {
  const { remark } = find
  const empty = !find.match && !remark
  return (
    <div className="rd-find" role="search">
      <input
        type="search"
        ref={find.input}
        value={find.query}
        placeholder="在文献中查找"
        aria-label="在文献中查找"
        onChange={(event) => find.change(event.target.value)}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && event.key === 'Enter') {
            event.preventDefault()
            find.step(event.shiftKey ? -1 : 1)
          }
        }}
      />
      <span role="status">
        {find.status}
        {find.failed > 0 ? ' · ' + find.failed + ' 页无法检索' : ''}
      </span>
      {find.partner && (
        <button
          type="button"
          className="ghost"
          onClick={() => find.partner && onPage(find.partner.page)}
          aria-label={'查看跨页匹配 · 第 ' + find.partner.page + ' 页'}
        >
          第 {find.partner.page} 页
        </button>
      )}
      {remark && (
        <button
          type="button"
          className="ghost rd-find-remark"
          title={remark.snippet}
          aria-label={remark.page !== page ? '查看标注 · 第 ' + remark.page + ' 页' : '编辑命中标注'}
          disabled={!edit && page === remark.page}
          onClick={() => {
            if (remark.page !== page) onPage(remark.page)
            else edit?.(remark.annotation.source, remark.annotation)
          }}
        >
          <span>标注</span>
          <span className="cut">{remark.snippet}</span>
          {page === remark.page && edit && <Pencil size={13} aria-hidden />}
        </button>
      )}
      <Tool icon={ChevronUp} label="上一处" disabled={empty} action={() => find.step(-1)} />
      <Tool icon={ChevronDown} label="下一处" disabled={empty} action={() => find.step(1)} />
      <Tool icon={X} label="关闭查找" action={find.close} />
    </div>
  )
}

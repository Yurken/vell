import { X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { TaskPanel, IconButton } from '../../shared/ui'
import { maxChatBytes, totalImageBytes, type ChatImage, type ReservedImage } from './useImagePaste'

export function ChatImages({
  images,
  remove,
  reserved = [],
}: {
  images: ChatImage[]
  remove: (id: string) => void
  reserved?: ReservedImage[]
}) {
  const [preview, setPreview] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const count = useRef(0)
  useLayoutEffect(() => {
    if (list.current && images.length > count.current) list.current.scrollTop = list.current.scrollHeight
    count.current = images.length
  }, [images.length])
  const selected = images.find((item) => item.id === preview)
  if (!images.length) return null
  const bytes = totalImageBytes(images) + totalImageBytes(reserved)
  const size = bytes < 1024 ** 2 ? Math.ceil(bytes / 1024) + ' KiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB'
  return (
    <>
      <div className="row between muted chat-image-size" role="status">
        <span>共 {images.length + reserved.length} 张图片</span>
        <span>
          {size} / {maxChatBytes / 1024 ** 2} MiB
        </span>
      </div>
      <div ref={list} className="row chat-images scroller" role="group" aria-label="待发送图片">
        {images.map(({ id, label, image }) => (
          <div key={id}>
            <button aria-label={'预览 ' + label} onClick={() => setPreview(id)}>
              <img src={image} alt={label} />
            </button>
            <IconButton label={'移除 ' + label} onClick={() => remove(id)}>
              <X />
            </IconButton>
          </div>
        ))}
      </div>
      {selected && (
        <TaskPanel title={selected.label} onClose={() => setPreview(undefined)}>
          <img className="chat-picture" src={selected.image} alt={selected.label} />
        </TaskPanel>
      )}
    </>
  )
}

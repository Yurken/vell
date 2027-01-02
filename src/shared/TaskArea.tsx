import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import '../styles/tasks.css'

// A document and a detachable assistant each own a place in the page flow.
// The task stays mounted with its caller, even when a second task uses the same space.
const Area = createContext<{
  slot: HTMLDivElement | null
  attach: (node: HTMLDivElement | null) => void
} | null>(null)

export function TaskArea({ children }: { children: ReactNode }) {
  const [slot, attach] = useState<HTMLDivElement | null>(null)
  return <Area.Provider value={{ slot, attach }}>{children}</Area.Provider>
}

export function TaskSlot() {
  const area = useContext(Area)
  return <div className="task-slot" ref={area?.attach} />
}

export function TaskLocation({ children }: { children: ReactNode }) {
  const area = useContext(Area)
  if (!area) return children
  return area.slot && createPortal(children, area.slot)
}

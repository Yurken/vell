import { drawDiagram, type DrawingInput } from '../plots/drawing'

// Model input consists of text and validated geometry. Only the editor creates IDs.
export type DiagramInput = {
  title: string
  nodes: string[]
  edges: { from: number; to: number; label?: string }[]
}
export type MindMapInput = { title: string; nodes: { topic: string; parent: number }[] }
export type VisualProposal = (
  | { kind: 'diagram'; input: DiagramInput | DrawingInput }
  | { kind: 'mindmap'; input: MindMapInput }
) & { savedId?: string }

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  )
}

function label(value: unknown, max = 100, empty = false) {
  return typeof value === 'string' && value.length <= max && (empty || !!value.trim())
}

function index(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function diagram(value: unknown): value is DiagramInput {
  if (!fields(value, ['title', 'nodes', 'edges']) || !label(value.title)) return false
  const { nodes, edges } = value
  return (
    Array.isArray(nodes) &&
    nodes.length >= 2 &&
    nodes.length <= 12 &&
    nodes.every((n) => label(n, 32)) &&
    Array.isArray(edges) &&
    edges.length > 0 &&
    edges.length <= 20 &&
    edges.every(
      (e) =>
        fields(e, ['from', 'to', 'label']) &&
        index(e.from, 1, nodes.length) &&
        index(e.to, 1, nodes.length) &&
        e.from !== e.to &&
        (e.label === undefined || label(e.label, 12, true)),
    ) &&
    new Set(edges.map((e) => e.from + '-' + e.to)).size === edges.length
  )
}

function drawing(value: unknown): value is DrawingInput {
  if (!fields(value, ['title', 'width', 'height', 'drawing'])) return false
  try {
    drawDiagram(value)
    return true
  } catch {
    return false
  }
}

function mindMap(value: unknown): value is MindMapInput {
  if (!fields(value, ['title', 'nodes']) || !label(value.title)) return false
  const { nodes } = value
  return (
    Array.isArray(nodes) &&
    nodes.length > 0 &&
    nodes.length <= 64 &&
    nodes.every((n, i) => fields(n, ['topic', 'parent']) && label(n.topic) && index(n.parent, 0, i))
  )
}

export function visualProposal(name: string, input: unknown): VisualProposal | undefined {
  if (name === 'propose_drawing' && drawing(input)) return { kind: 'diagram', input }
  if (name === 'propose_diagram' && diagram(input)) return { kind: 'diagram', input }
  if (name === 'propose_mindmap' && mindMap(input)) return { kind: 'mindmap', input }
}

export function validVisuals(value: unknown): value is VisualProposal[] {
  return (
    Array.isArray(value) &&
    value.length <= 2 &&
    value.every(
      (v) =>
        fields(v, ['kind', 'input', 'savedId']) &&
        (v.savedId === undefined ||
          (typeof v.savedId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v.savedId))) &&
        ((v.kind === 'diagram' && (diagram(v.input) || drawing(v.input))) ||
          (v.kind === 'mindmap' && mindMap(v.input))),
    ) &&
    new Set(value.map((v) => v.kind)).size === value.length
  )
}

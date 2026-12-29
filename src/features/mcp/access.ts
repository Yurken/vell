import type { Workspace } from '../../shared/model'

export type Access = { projectId?: string; write: boolean; privateRecords: boolean }
export type Args = Record<string, unknown>
export type Tool = { name: string; description: string; inputSchema: Args }
export const string = { type: 'string', minLength: 1 }
export const positive = { type: 'integer', minimum: 1 }
export const offset = { type: 'integer', minimum: 0 }
export const pageFields = { offset, limit: { ...positive, maximum: 100 } }

export function tool(
  name: string,
  description: string,
  properties: Args,
  required: string[] = ['projectId'],
): Tool {
  return {
    name: 'vell_' + name,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  }
}
export function object(v: unknown): v is Args {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
export function projects(data: Workspace, access: Access) {
  return data.projects.filter((p) => !access.projectId || access.projectId === p.id)
}
export function project(data: Workspace, access: Access, id: unknown) {
  const p = projects(data, access).find((row) => row.id === id)
  if (!p) throw Error('项目不存在或未授权')
  return p
}
export function validate(schema: Args, v: unknown, field = 'arguments', depth = 0): void {
  if (depth > 12) throw Error('参数层级过多')
  function invalid(): never {
    throw Error('无效参数 ' + field)
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(v)) invalid()
  switch (schema.type) {
    case 'object': {
      if (!object(v)) return invalid()
      const props = object(schema.properties) ? schema.properties : {}
      if (Array.isArray(schema.required))
        for (const key of schema.required) if (!Object.hasOwn(v, key)) throw Error('缺少参数 ' + String(key))
      for (const [k, value] of Object.entries(v)) {
        if (['__proto__', 'constructor', 'prototype'].includes(k)) invalid()
        if (!Object.hasOwn(props, k)) {
          if (schema.additionalProperties === false) throw Error('未知参数 ' + k.slice(0, 64))
        } else if (object(props[k])) validate(props[k], value, k, depth + 1)
      }
      break
    }
    case 'string':
      if (
        typeof v !== 'string' ||
        v.length < Number(schema.minLength ?? 0) ||
        v.length > Number(schema.maxLength ?? 2000000)
      )
        invalid()
      break
    case 'integer':
    case 'number':
      if (
        typeof v !== 'number' ||
        !Number.isFinite(v) ||
        (schema.type === 'integer' && !Number.isSafeInteger(v)) ||
        v < Number(schema.minimum ?? -Infinity) ||
        v > Number(schema.maximum ?? Infinity)
      )
        invalid()
      break
    case 'array':
      if (
        !Array.isArray(v) ||
        v.length < Number(schema.minItems ?? 0) ||
        v.length > Number(schema.maxItems ?? 10000)
      )
        return invalid()
      if (object(schema.items)) for (const entry of v) validate(schema.items, entry, field, depth + 1)
      break
    case 'boolean':
      if (typeof v !== 'boolean') invalid()
  }
}
export function page<T>(rows: T[], args: Args) {
  const start = Number(args.offset ?? 0)
  const items = rows.slice(start, start + Number(args.limit ?? 20))
  const next = start + items.length
  return { total: rows.length, items, nextOffset: next < rows.length ? next : null }
}

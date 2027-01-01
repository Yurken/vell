import type { Project, Source, Workspace } from '../../../shared/model'
import { dateValue } from '../../venues/shared'

type Args = Record<string, unknown>
type Field<T> = {
  schema: Args
  parse: (value: unknown, key: string) => T
}
type Fields = Record<string, Field<unknown>>
type Parsed<F extends Fields> = { [K in keyof F]: ReturnType<F[K]['parse']> }
type Values<F extends Fields, K extends keyof F> = Partial<Parsed<F>> & Pick<Parsed<F>, K>

export type WriteTool = {
  name: string
  description: string
  inputSchema: Args
  apply: (workspace: Workspace, args: Args) => unknown
}

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

export function find<T extends { id: string }>(items: T[] | undefined, id: string, label: string): T {
  const entry = items?.find((item) => item.id === id)
  check(entry, '找不到指定的' + label)
  return entry
}

export function text(maxLength = 50000, allowEmpty = false): Field<string> {
  return boundedText(allowEmpty ? 0 : 1, maxLength)
}
export function boundedText(minLength: number, maxLength: number): Field<string> {
  return {
    schema: { type: 'string', maxLength, minLength },
    parse(value, key) {
      check(
        typeof value === 'string' && value.length <= maxLength && !value.includes('\0'),
        key + ' 无效或超长',
      )
      if (minLength > 0)
        check(value.trim().length >= minLength, key + (minLength > 1 ? ' 长度不足' : ' 不能为空'))
      return value
    },
  }
}
export const id = text(256)
export const optionalText = text(50000, true)
export const yesNo: Field<boolean> = {
  schema: { type: 'boolean' },
  parse(value, key) {
    check(typeof value === 'boolean', key + ' 应为布尔值')
    return value
  },
}
export function integer(minimum = 1, maximum = 1000000): Field<number> {
  return {
    schema: { type: 'integer', minimum, maximum },
    parse(value, key) {
      check(
        typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum,
        key + ' 超出整数范围',
      )
      return value
    },
  }
}
export const date: Field<string> = {
  schema: { type: 'string', description: 'YYYY-MM-DD，空字符串清除日期' },
  parse(value, key) {
    check(typeof value === 'string' && (value === '' || dateValue(value)), key + ' 日期无效')
    return value
  },
}
export function option<const T extends string>(...choices: T[]): Field<T> {
  return {
    schema: { type: 'string', enum: choices },
    parse(value, key) {
      check(typeof value === 'string' && choices.includes(value as T), key + ' 选项无效')
      return value as T
    },
  }
}

// Generate the MCP schema and the runtime parser from the same allow-list.
// Optional fields stay absent, so a partial update cannot erase omitted data.
export function object<F extends Fields, K extends keyof F & string>(fields: F, required: K[]): Field<Values<F, K>> {
  const properties = Object.fromEntries(Object.entries(fields).map(([k, field]) => [k, field.schema]))
  return {
    schema: { type: 'object', properties, required, additionalProperties: false },
    parse(value, key) {
      check(value && typeof value === 'object' && !Array.isArray(value), key + ' 应为对象')
      const out: Args = {}
      for (const [name, raw] of Object.entries(value)) {
        check(Object.hasOwn(fields, name), '不支持的参数 ' + name.slice(0, 64))
        out[name] = fields[name].parse(raw, name)
      }
      for (const field of required) check(Object.hasOwn(out, field), '缺少参数 ' + field)
      return out as Values<F, K>
    },
  }
}

export function entries<T>(item: Field<T>, maxItems: number, minItems = 1): Field<T[]> {
  return {
    schema: { type: 'array', items: item.schema, minItems, maxItems },
    parse(value, key) {
      check(Array.isArray(value) && value.length >= minItems && value.length <= maxItems, key + ' 数量无效')
      return value.map((entry, i) => item.parse(entry, key + '[' + i + ']'))
    },
  }
}

export const source = object(
  {
    paperId: id,
    page: integer(),
    quote: text(20000),
    start: integer(0, 10000000),
    end: integer(1, 10000000),
  },
  ['paperId', 'page', 'quote'],
)
export function verifySource(p: Project, entry: Source, paperId?: string) {
  find(p.papers, entry.paperId, '全文文献')
  check(paperId === undefined || entry.paperId === paperId, '出处与文献不一致')
  const { start, end } = entry
  check(
    (start === undefined && end === undefined) || (start !== undefined && end !== undefined && start < end),
    '请提供完整的原文起止位置',
  )
}

export function workspaceTool<F extends Fields, K extends keyof F & string>(
  name: string,
  description: string,
  fields: F,
  required: K[],
  run: (workspace: Workspace, args: Values<F, K>) => Args,
): WriteTool {
  const input = object(fields, required)
  return {
    name: 'vell_' + name,
    description,
    inputSchema: input.schema,
    apply(workspace, args) {
      return run(workspace, input.parse(args, 'arguments'))
    },
  }
}

export function tool<F extends Fields, K extends keyof F & string>(
  name: string,
  description: string,
  fields: F,
  required: K[],
  run: (project: Project, args: Values<F, K>) => Args,
): WriteTool {
  return workspaceTool(
    name,
    description,
    { projectId: id, ...fields },
    ['projectId', ...required],
    (workspace, args) => {
      const { projectId, ...values } = args
      check(typeof projectId === 'string', '请提供项目标识')
      const project = find(workspace.projects, projectId, '项目')
      return { projectId, ...run(project, values as Values<F, K>) }
    },
  )
}

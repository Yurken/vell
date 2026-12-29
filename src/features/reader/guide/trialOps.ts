import type { GuideOperation } from './guide'

type Operation = Exclude<GuideOperation, 'other'>
type Inputs = Record<string, number[][]>

// Only the operation name comes from a guide. Shapes and computations are local.
export const samples: Record<Operation, { title: string; formula: string; inputs: Inputs }> = {
  embedding: {
    title: '嵌入查表',
    formula: 'Y = scale · E[ids]',
    inputs: {
      ids: [[1, 2, 0]],
      E: [
        [1, 0],
        [0, 1],
        [1, -1],
      ],
      scale: [[1]],
    },
  },
  add: {
    title: '逐项相加',
    formula: 'Y = A + B',
    inputs: {
      A: [
        [1, 2, 3],
        [3, 1, 2],
      ],
      B: [
        [0.1, 0.2, 0.3],
        [-0.1, 0.3, 0.2],
      ],
    },
  },
  concat: {
    title: '特征拼接',
    formula: 'Y = [A | B]',
    inputs: {
      A: [
        [1, 2],
        [3, 4],
      ],
      B: [[5], [6]],
    },
  },
  linear: {
    title: '线性投影',
    formula: 'Y = XW + b',
    inputs: {
      X: [
        [1, 0, 2],
        [0, 2, 1],
      ],
      W: [
        [1, 1],
        [0, -1],
        [0.5, 1],
      ],
      b: [[0, 0.1]],
    },
  },
  attention: {
    title: '单头注意力',
    formula: 'P = softmax(QKᵀ / √d)　Y = PV',
    inputs: {
      Q: [
        [1, 0],
        [0, 1],
      ],
      K: [
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      V: [
        [1, 2],
        [0, 1],
        [2, 0],
      ],
    },
  },
  gate: {
    title: '门控融合',
    formula: 'Y = gA + (1 − g)B',
    inputs: {
      A: [
        [1, 2],
        [3, 0],
      ],
      B: [
        [0, 1],
        [1, 1],
      ],
      g: [[0.7]],
    },
  },
  mean_pool: {
    title: '均值池化',
    formula: 'Y = mean(X, axis=0)',
    inputs: {
      X: [
        [1, 2, 3],
        [0, 2, 1],
        [2, 2, 1],
      ],
    },
  },
  layer_norm: {
    title: '逐行归一化',
    formula: 'Y = (X − μ) / √(σ² + 10⁻⁵)',
    inputs: {
      X: [
        [1, 2, 3],
        [0, 2, 1],
      ],
    },
  },
  relu: {
    title: 'ReLU',
    formula: 'Y = max(0, X)',
    inputs: {
      X: [
        [-1, 2, 0],
        [3, -1, 1],
      ],
    },
  },
  softmax: {
    title: '逐行 Softmax',
    formula: 'Yᵢ = exp(xᵢ) / Σⱼ exp(xⱼ)',
    inputs: {
      X: [
        [1, 2, 3],
        [0, 2, 1],
      ],
    },
  },
}

export const knownOperation = (op: string): op is Operation => Object.hasOwn(samples, op)
export const displayNumber = (n: number) => String(Number(n.toPrecision(5)))
const term = (n: number) => (n < 0 ? '(' + displayNumber(n) + ')' : displayNumber(n))
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const key = (name: string, i: number, j: number) => `${name}[${i},${j}]`

function dot(a: number[], b: number[]) {
  return {
    value: sum(a.map((x, i) => x * b[i])),
    expression: a.map((x, i) => term(x) + ' × ' + term(b[i])).join(' + '),
  }
}

function softmax(row: number[]) {
  const max = Math.max(...row)
  const exps = row.map((x) => Math.exp(x - max))
  const total = sum(exps)
  return exps.map((x) => x / total)
}

type Read = (name: string, i: number, j: number) => number
export type TrialCell = {
  id: string
  value: number
  sources: string[]
  derivation: string
}

function compute(op: Operation, m: Inputs): { Y: TrialCell[][]; P?: TrialCell[][] } {
  // Trace the same reads used for the calculation so highlights follow the selected cell.
  function grid(
    name: 'Y' | 'P',
    rows: number,
    cols: number,
    calculate: (i: number, j: number, read: Read) => [number, string, string?],
  ) {
    return Array.from({ length: rows }, (_, i) =>
      Array.from({ length: cols }, (_, j) => {
        const sources = new Set<string>()
        const [value, expression, prefix] = calculate(i, j, (field, r, c) => {
          sources.add(key(field, r, c))
          return m[field][r][c]
        })
        const id = key(name, i, j)
        const derivation = (prefix ? prefix + '\n' : '') + `${id} = ${expression} ≈ ${displayNumber(value)}`
        return { id, value, sources: [...sources], derivation }
      }),
    )
  }

  const { ids, E, A, B, X, W, Q, K, V, g } = m
  switch (op) {
    case 'embedding':
      return {
        Y: grid('Y', ids[0].length, E[0].length, (i, j, read) => {
          const row = read('ids', 0, i),
            value = read('E', row, j),
            scale = read('scale', 0, 0)
          return [
            scale * value,
            term(scale) + ' × ' + term(value),
            `ids[${i}] = ${row}，E[${row},${j}] = ${value}`,
          ]
        }),
      }
    case 'concat':
      return {
        Y: grid('Y', A.length, A[0].length + B[0].length, (i, j, read) => {
          const fromA = j < A[0].length
          const field = fromA ? 'A' : 'B',
            col = fromA ? j : j - A[0].length
          return [read(field, i, col), key(field, i, col)]
        }),
      }
    case 'add':
    case 'gate':
      return {
        Y: grid('Y', A.length, A[0].length, (i, j, read) => {
          const a = read('A', i, j),
            b = read('B', i, j)
          if (op === 'add') return [a + b, term(a) + ' + ' + term(b)]
          const w = g.length === 1 ? read('g', 0, 0) : read('g', i, j)
          return [w * a + (1 - w) * b, `${w} × ${term(a)} + (1 − ${w}) × ${term(b)}`]
        }),
      }
    case 'linear':
      return {
        Y: grid('Y', X.length, W[0].length, (i, j, read) => {
          const product = dot(
            X[i].map((_, c) => read('X', i, c)),
            W.map((_, r) => read('W', r, j)),
          )
          const bias = read('b', 0, j)
          return [product.value + bias, product.expression + ' + ' + term(bias)]
        }),
      }
    case 'attention': {
      const d = Q[0].length
      const P = grid('P', Q.length, K.length, (i, j, read) => {
        const q = Q[i].map((_, c) => read('Q', i, c))
        const products = K.map((row, r) =>
          dot(
            q,
            row.map((_, c) => read('K', r, c)),
          ),
        )
        const scores = products.map((p) => p.value / Math.sqrt(d))
        return [
          softmax(scores)[j],
          `softmax([${scores.map(displayNumber).join(', ')}])[${j}]`,
          `s[${i},${j}] = (${products[j].expression}) / √${d} ≈ ${displayNumber(scores[j])}`,
        ]
      })
      m.P = P.map((row) => row.map((cell) => cell.value))
      const Y = grid('Y', Q.length, V[0].length, (i, j, read) => {
        const product = dot(
          K.map((_, c) => read('P', i, c)),
          V.map((_, r) => read('V', r, j)),
        )
        return [product.value, product.expression]
      })
      return { P, Y }
    }
    case 'mean_pool':
      return {
        Y: grid('Y', 1, X[0].length, (_, j, read) => {
          const col = X.map((_, i) => read('X', i, j))
          return [sum(col) / col.length, `(${col.map(term).join(' + ')}) / ${col.length}`]
        }),
      }
    case 'relu':
    case 'softmax':
    case 'layer_norm':
      return {
        Y: grid('Y', X.length, X[0].length, (i, j, read) => {
          const x = read('X', i, j)
          if (op === 'relu') return [Math.max(0, x), 'max(0, ' + displayNumber(x) + ')']
          const row = X[i].map((_, c) => read('X', i, c))
          if (op === 'softmax') {
            const max = Math.max(...row)
            const exp = row.map((v) => `exp(${displayNumber(v - max)})`)
            return [softmax(row)[j], `${exp[j]} / (${exp.join(' + ')})`, `各项减去行最大值 ${max}`]
          }
          const mean = sum(row) / row.length
          const variance = sum(row.map((v) => (v - mean) ** 2)) / row.length
          const mu = term(mean),
            v = displayNumber(variance)
          return [
            (x - mean) / Math.sqrt(variance + 1e-5),
            `(${term(x)} − ${mu}) / √(${v} + 10⁻⁵)`,
            `μ ≈ ${mu}，σ² ≈ ${v}`,
          ]
        }),
      }
  }
}

export function runTrial(op: Operation, edits: Record<string, string> = {}, gateMatrix = false) {
  const inputs = { ...samples[op].inputs }
  if (op === 'gate' && gateMatrix) inputs.g = inputs.A.map((row) => row.map(() => 0.7))
  const m: Inputs = {}
  let error = ''
  const fields = Object.entries(inputs).map(([name, rows]) => {
    const cells = rows.map((row, i) =>
      row.map((sample, j) => {
        const id = key(name, i, j)
        const text = edits[id] ?? String(sample)
        const value = Number(text)
        let reason = ''
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text.trim()) || !Number.isFinite(value))
          reason = '请输入有限数值。'
        // Keep dot products and squared deviations finite, including intermediate results.
        else if (Math.abs(value) > 1e100) reason = '试算数值的绝对值不能超过 10¹⁰⁰。'
        else if (name === 'g' && (value < 0 || value > 1)) reason = '门控值 g 需在 0 到 1 之间。'
        else if (name === 'ids' && (!Number.isInteger(value) || value < 0 || value >= inputs.E.length))
          reason = `词元 ID 需为 0 到 ${inputs.E.length - 1} 的整数。`
        error ||= reason
        return { id, text, value, invalid: !!reason }
      }),
    )
    m[name] = cells.map((row) => row.map((cell) => cell.value))
    return { name, cells }
  })
  if (error) return { fields, error }
  const output = compute(op, m)
  if (Object.values(output).some((rows) => rows.flat().some((cell) => !Number.isFinite(cell.value))))
    return { fields, error: '计算溢出，请缩小输入数值。' }
  return { fields, output }
}

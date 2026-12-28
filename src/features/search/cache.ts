// Local derived data only. File hashes identify immutable originals. Project membership,
// titles, conversation contents, search queries and service credentials never enter this store.
type Store = 'pages' | 'vectors'
let opening: Promise<IDBDatabase> | undefined
function open() {
  if (opening) return opening
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('vell-local-index', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('pages')
      req.result.createObjectStore('vectors')
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(Error('检索索引被占用'))
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close()
        opening = undefined
      }
      resolve(req.result)
    }
  })
  return opening
}

async function transact<T>(name: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(name, mode)
    const req = fn(tx.objectStore(name))
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve(req.result)
  })
}

export async function cachedPages(id: string): Promise<string[] | undefined> {
  const pages: unknown = await transact('pages', 'readonly', (s) => s.get('v1-' + id)).catch(() => undefined)
  return Array.isArray(pages) && pages.length && pages.every((t) => typeof t === 'string') ? pages : undefined
}
let generation = 0
export const cacheEpoch = () => generation
export function storePages(id: string, pages: string[], version: number) {
  if (version !== generation) return
  return transact('pages', 'readwrite', (s) => s.put(pages, 'v1-' + id)).catch(() => undefined)
}

export async function vectorId(scope: string, body: string): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify([scope, body]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function cachedVector(key: string, dim: number) {
  const found: unknown = await transact('vectors', 'readonly', (s) => s.get(key)).catch(() => undefined)
  return found instanceof Float32Array && found.length === dim && found.every(Number.isFinite)
    ? found
    : undefined
}
export async function storeVector(key: string, data: Float32Array, version: number) {
  if (generation === version)
    await transact('vectors', 'readwrite', (s) => s.put(data, key)).catch(() => undefined)
}

export async function clearIndex() {
  generation++
  const db = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['pages', 'vectors'], 'readwrite')
    tx.objectStore('pages').clear()
    tx.objectStore('vectors').clear()
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve()
  })
}

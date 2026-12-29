import { invoke, isTauri } from '@tauri-apps/api/core'

import type { WorkspaceDelta } from './projectDelta'
export type RecordState = { revision: number; data: string | null; incremental?: boolean }
export type Database = {
  load: () => Promise<RecordState>
  save: (revision: number, data: string) => Promise<number>
  saveDelta?: (revision: number, delta: WorkspaceDelta) => Promise<number>
  storePdf: (id: string, bytes: Uint8Array) => Promise<void>
  readPdf: (id: string) => Promise<Uint8Array>
}

const native: Database = {
  load: () => invoke('load_workspace'),
  save: (revision, data) => invoke('save_workspace', { revision, data }),
  saveDelta: (revision, change) => invoke('save_workspace_delta', { revision, ...change }),
  storePdf: (id, bytes) => invoke('store_pdf', bytes, { headers: { 'x-vell-id': id } }),
  readPdf: async (id) => new Uint8Array(await invoke<ArrayBuffer>('read_pdf', { id })),
}

let connection: Promise<IDBDatabase> | undefined
function openDB() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('vell-local', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state')
      request.result.createObjectStore('papers')
    }
    request.onblocked = () => reject(new Error('请关闭其他 Vell 标签页后重试'))
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  }))
}

async function transaction<T>(
  name: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore, set: (v: T) => void) => void,
) {
  const db = await openDB()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(name, mode)
    let result: T
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error ?? new Error('workspace_conflict'))
    fn(tx.objectStore(name), (value) => {
      result = value
    })
  })
}

const browser: Database = {
  load: () =>
    transaction('state', 'readonly', (store, set) => {
      const req = store.get('workspace')
      req.onsuccess = () => set(req.result ?? { revision: 0, data: null })
    }),
  save: (revision, data) =>
    transaction('state', 'readwrite', (store, set) => {
      const req = store.get('workspace')
      req.onsuccess = () => {
        if ((req.result?.revision ?? 0) !== revision) return store.transaction.abort()
        store.put({ revision: revision + 1, data }, 'workspace')
        set(revision + 1)
      }
    }),
  storePdf: (id, bytes) =>
    transaction('papers', 'readwrite', (store) => {
      store.put(bytes, id)
    }),
  readPdf: async (id) => {
    const bytes = await transaction<Uint8Array | undefined>('papers', 'readonly', (store, set) => {
      const req = store.get(id)
      req.onsuccess = () => set(req.result)
    })
    if (!bytes) throw new Error('找不到文献原件，请重新导入')
    return bytes
  },
}

export const database = isTauri() ? native : browser

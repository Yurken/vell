import { createHash } from 'node:crypto'
import type { Project } from '../src/shared/model'

export function projectArchive(source: Project, kind?: 'manuscript') {
  const raw = JSON.stringify({
    version: 1,
    kind,
    active: source.id,
    projects: [source],
    files: [],
    created: Date.now(),
  })
  const length = Buffer.alloc(4)
  length.writeUInt32LE(Buffer.byteLength(raw))
  const digest = createHash('sha256').update(raw).digest()
  return {
    raw,
    token: digest.toString('hex'),
    bytes: Buffer.concat([Buffer.from('VELL01\n'), length, digest, Buffer.from(raw)]),
  }
}

export type Venue = {
  id: string
  name: string
  kind?: 'journal' | 'conference'
  followed?: boolean
  url?: string
  deadline?: string
  note?: string
}

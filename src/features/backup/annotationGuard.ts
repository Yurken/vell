import { object, type Guard } from './guards'

// Broken references stay readable after deleting a paper or a mark. Validate
// the saved adoption itself without requiring the original to be present.
export const annotationLink: Guard = (v) =>
  object(v) &&
  typeof v.id === 'string' &&
  !!v.id.trim() &&
  typeof v.paperId === 'string' &&
  /^[a-f0-9]{64}$/.test(v.paperId) &&
  (v.field === 'note' || v.field === 'quote' || v.field === 'excerpt') &&
  typeof v.text === 'string' &&
  (v.start === undefined ||
    (v.field !== 'excerpt' &&
      typeof v.start === 'number' &&
      Number.isSafeInteger(v.start) &&
      v.start >= 0 &&
      !!v.text.trim()))

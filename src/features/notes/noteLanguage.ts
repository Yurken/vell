import { defineLanguageFacet, Language, languageDataProp } from '@codemirror/language'
import { markdownParser } from '../../shared/markdown'

const data = defineLanguageFacet()
const noteParser = markdownParser.configure({ props: [languageDataProp.add({ Document: data })] })
export const noteLanguage = new Language(data, noteParser, [], 'markdown')

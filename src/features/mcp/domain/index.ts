import type { WriteTool } from './fields'
import { projectTools } from './project'
import { libraryTools } from './library'
import { experimentTools } from './experiments'
import { writingTools } from './writing'
import { submissionTools } from './submission'
import { visualWriters } from './visuals'

export const writeTools: WriteTool[] = [
  ...projectTools,
  ...libraryTools,
  ...experimentTools,
  ...writingTools,
  ...submissionTools,
  ...visualWriters,
]

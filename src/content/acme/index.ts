import { lazy } from 'react'
import { toScenarioHandle } from '@/engine/scenario'
import { ACME_META } from '../themeMeta'
import type { SequenceThemeModule } from '../types'
import { acmeQuiz } from './quiz'
import { acmeScenario } from './scenario'

export const acmeTheme: SequenceThemeModule = {
  kind: 'sequence',
  meta: ACME_META,
  scenario: toScenarioHandle(acmeScenario),
  quiz: acmeQuiz,
  overview: {
    en: lazy(() => import('./overview.en.mdx')),
    ja: lazy(() => import('./overview.ja.mdx')),
  },
}

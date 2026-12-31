import { lazy } from 'react'
import { toScenarioHandle } from '@/engine/scenario'
import { PKI_META } from '../themeMeta'
import type { SequenceThemeModule } from '../types'
import { pkiQuiz } from './quiz'
import { pkiScenario } from './scenario'

export const pkiTheme: SequenceThemeModule = {
  kind: 'sequence',
  meta: PKI_META,
  scenario: toScenarioHandle(pkiScenario),
  quiz: pkiQuiz,
  overview: {
    en: lazy(() => import('./overview.en.mdx')),
    ja: lazy(() => import('./overview.ja.mdx')),
  },
}

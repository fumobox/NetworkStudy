import { render, screen } from '@testing-library/react'
import { Suspense } from 'react'
import { describe, expect, it } from 'vitest'
import { collectQuizTexts } from '@/components/features/quiz/validate'
import { collectLocalizedTexts } from '@/engine/validate'
import { ja } from '@/lib/i18n/messages/ja'
import { OSI_LAYERS, TCPIP_LAYER_NAMES } from './osi-model/layers'
import { layerLabel, OSI_TEXT } from './osi-model/osiText'
import { OSI_STEPS } from './osi-model/steps'
import { THEMES } from './registry'
import { IPV6_TEXT } from './ipv6-address/ipv6Text'
import { ROUTE_TEXT } from './route-lookup/routeText'
import { CWND_TEXT, cwndSummary } from './tcp-congestion/cwndText'
import { binarySplitText, SUBNET_TEXT } from './subnet-calculator/subnetText'
import { CERT_CHAIN_TEXT } from './tls-handshake/certChainText'
import { LEARNING_PATHS } from './learningPaths'
import { THEME_META } from './themeMeta'

// docs/glossary.md の表記の規則のうち、機械的に確かめられるものを日本語の文章すべてについて検査する

/** 使わない表記（docs/glossary.md の「表記の規則」と「訳語の対応表」） */
const FORBIDDEN: readonly { readonly pattern: RegExp; readonly use: string }[] = [
  { pattern: /サーバ(?!ー)/, use: 'サーバー' },
  { pattern: /リゾルバ(?!ー)/, use: 'リゾルバー' },
  { pattern: /ブラウザ(?!ー)/, use: 'ブラウザー' },
  { pattern: /タイマ(?!ー)/, use: 'タイマー' },
  { pattern: /ヘッダ(?!ー)/, use: 'ヘッダー' },
  { pattern: /ルータ(?!ー)/, use: 'ルーター' },
  { pattern: /ユーザ(?!ー)/, use: 'ユーザー' },
  { pattern: /コンピュータ(?!ー)/, use: 'コンピューター' },
  { pattern: /ロードバランサ(?!ー)/, use: 'ロードバランサー' },
  { pattern: /コンテナ(?!ー)/, use: 'コンテナー' },
  { pattern: /ハンドシェーク/, use: 'ハンドシェイク' },
  { pattern: /アクノリッジ/, use: '確認応答' },
  { pattern: /[Ａ-Ｚａ-ｚ０-９]/, use: '半角英数字' },
]

// かな（長音の「ー」を含み、「・」は含めない）・漢字と半角英数字が、スペースなしで隣り合っている
const JAPANESE = '[\\u3041-\\u3096\\u30A1-\\u30FA\\u30FC\\u4E00-\\u9FFF]'
const MISSING_SPACE = new RegExp(`${JAPANESE}[A-Za-z0-9]|[A-Za-z0-9]${JAPANESE}`)

interface JapaneseText {
  readonly path: string
  readonly text: string
}

function findGlossaryProblems(texts: readonly JapaneseText[]): string[] {
  return texts.flatMap(({ path, text }) => {
    const variants = FORBIDDEN.flatMap(({ pattern, use }) => {
      const found = pattern.exec(text)
      return found === null ? [] : [`${path}: ${found[0]} → ${use}`]
    })
    const missingSpace = MISSING_SPACE.exec(text)
    return missingSpace === null
      ? variants
      : [...variants, `${path}: 日本語と英数字の間にスペースがない（${missingSpace[0]}）`]
  })
}

const POLITE_ENDING =
  /(?:です|ます|でした|ました|ません|でしょう|ください|ましょう|ございます)(?:か|ね|よ)?[。！？]?$/

const PROSE_PATH = /\.(?:summary|description|prompt|explanation)$/

/** 説明文・本文は敬体（です・ます）で統一し、体言止めを避ける（末尾の「…」や（…）、「:」で続く見出し文は除く） */
function findNonPoliteProseProblems(texts: readonly JapaneseText[]): string[] {
  return texts.flatMap(({ path, text }) => {
    const trimmed = text.trim()
    if (trimmed === '' || /[:：]$/.test(trimmed)) return []
    const firstBlock = trimmed.split('\n')[0]?.trim() ?? ''
    const block = /\n[A-Za-z0-9]/.test(trimmed) ? firstBlock : trimmed
    const target = block.replace(/。[ -~]+$/, '。')
    const core = target.replace(/(?:（[^）]*）|「[^」]*」)[。.]?$/, '').trim()
    if (core === '' || POLITE_ENDING.test(core) || POLITE_ENDING.test(target)) {
      return []
    }
    return [`${path}: 敬体（です・ます）になっていない（${target.slice(-20)}）`]
  })
}

/**
 * 関数の文言に渡す引数。どのプロパティを読んでも、英字の目印を返す（数値の引数も String() で文字列になる）。
 * 埋め込みの前後の固定の文字列と、埋め込みとの間のスペースを検査するため
 */
const PLACEHOLDER_ARGS = new Proxy({}, { get: () => 'X' })

/** 辞書の文字列を集める。関数は目印の引数で呼び出した結果を検査する */
function collectMessageTexts(value: unknown, path: string): JapaneseText[] {
  if (typeof value === 'string') {
    return [{ path, text: value }]
  }
  if (typeof value === 'function') {
    const result: unknown = Reflect.apply(value, undefined, [PLACEHOLDER_ARGS])
    return collectMessageTexts(result, `${path}()`)
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => collectMessageTexts(item, `${path}[${String(i)}]`))
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) =>
      collectMessageTexts(item, `${path}.${key}`),
    )
  }
  return []
}

/** テーマ固有のパネルの文言（入れ子の LocalizedText）から、日本語を集める */
function collectJapanese(value: unknown, path: string): JapaneseText[] {
  if (typeof value !== 'object' || value === null) {
    return []
  }
  if ('ja' in value && typeof value.ja === 'string') {
    return [{ path, text: value.ja }]
  }
  return Object.entries(value).flatMap(([key, item]) => collectJapanese(item, `${path}.${key}`))
}

describe('用語集（docs/glossary.md）の表記', () => {
  it('検査の規則そのもの', () => {
    expect(
      findGlossaryProblems([
        {
          path: 'ok',
          text: 'サーバーが TCP の 3 ウェイハンドシェイクで SYN, ACK を返す・NXDOMAIN（否定応答）',
        },
        { path: 'variant', text: 'サーバがリゾルバに問い合わせる' },
        { path: 'space', text: 'TCPの接続' },
        { path: 'fullwidth', text: 'ＳＹＮ を送る' },
        { path: 'long-vowel', text: 'サーバーA' },
      ]),
    ).toEqual([
      'variant: サーバ → サーバー',
      'variant: リゾルバ → リゾルバー',
      'space: 日本語と英数字の間にスペースがない（Pの）',
      'fullwidth: Ｓ → 半角英数字',
      'long-vowel: 日本語と英数字の間にスペースがない（ーA）',
    ])
  })

  it('シナリオ・クイズ・メタ情報・テーマ固有のパネル', () => {
    const texts = [
      ...THEME_META.flatMap((meta) => [
        { path: `${meta.id}.title`, text: meta.title.ja },
        { path: `${meta.id}.summary`, text: meta.summary.ja },
      ]),
      ...LEARNING_PATHS.flatMap((path) => [
        { path: `paths.${path.id}.title`, text: path.title.ja },
        { path: `paths.${path.id}.summary`, text: path.summary.ja },
      ]),
      ...collectJapanese(CERT_CHAIN_TEXT, 'tls-handshake.CertChainPanel'),
      ...collectJapanese(SUBNET_TEXT, 'subnet-calculator.SubnetCalculator'),
      ...collectJapanese(OSI_TEXT, 'osi-model.OsiWalkthrough'),
      ...collectJapanese(OSI_LAYERS, 'osi-model.layers'),
      ...collectJapanese(TCPIP_LAYER_NAMES, 'osi-model.tcpIpLayers'),
      ...collectJapanese(OSI_STEPS, 'osi-model.steps'),
      ...collectJapanese(layerLabel(4), 'osi-model.layerLabel'),
      ...collectJapanese(CWND_TEXT, 'tcp-congestion.CwndGraph'),
      ...collectJapanese(cwndSummary([1, 2, 4]), 'tcp-congestion.cwndSummary'),
      ...collectJapanese(binarySplitText(26), 'subnet-calculator.binarySplitText'),
      ...collectJapanese(ROUTE_TEXT, 'route-lookup.RouteLookup'),
      ...collectJapanese(IPV6_TEXT, 'ipv6-address.Ipv6Address'),
      ...collectJapanese(IPV6_TEXT.eui64Yes('X'), 'ipv6-address.eui64Yes'),
      ...collectJapanese(IPV6_TEXT.binaryLead(64), 'ipv6-address.binaryLead'),
      ...collectJapanese(
        IPV6_TEXT.kindWithRange({ en: 'X', ja: 'X' }, 'X'),
        'ipv6-address.kindWithRange',
      ),
      ...collectJapanese(ROUTE_TEXT.routeLabel('X'), 'route-lookup.routeLabel'),
      ...collectJapanese(ROUTE_TEXT.onLink('X'), 'route-lookup.onLink'),
      ...collectJapanese(ROUTE_TEXT.viaGateway('X'), 'route-lookup.viaGateway'),
      ...collectJapanese(ROUTE_TEXT.binaryLead(24), 'route-lookup.binaryLead'),
      ...THEMES.flatMap((theme) =>
        [
          ...(theme.kind === 'sequence' ? collectLocalizedTexts(theme.scenario) : []),
          ...collectQuizTexts(theme.quiz),
        ].map((entry) => ({ path: `${theme.meta.id}.${entry.path}`, text: entry.text.ja })),
      ),
    ]
    expect(texts.length).toBeGreaterThan(100)
    expect(findGlossaryProblems(texts)).toEqual([])
    expect(findNonPoliteProseProblems(texts.filter((t) => PROSE_PATH.test(t.path)))).toEqual([])
  })

  it('UI の辞書', () => {
    const texts = collectMessageTexts(ja, 'ja')
    expect(texts.length).toBeGreaterThan(50)
    // 関数の文言も対象になっている
    expect(texts.find((entry) => entry.path === 'ja.stepper.counter()')?.text).toBe(
      'ステップ X / X',
    )
    expect(findGlossaryProblems(texts)).toEqual([])
  })

  it.each(THEMES.map((theme) => [theme.meta.id, theme] as const))(
    '%s の概要（MDX）',
    async (id, theme) => {
      const Overview = theme.overview.ja
      const { container } = render(
        <Suspense fallback={null}>
          <Overview />
        </Suspense>,
      )
      await screen.findAllByRole('heading', { level: 2 })
      // 段落・見出し・リストの項目ごとに検査する（要素の境目で文字がつながらないように）
      const texts = [...container.querySelectorAll('h2, h3, p, li, td, th')].map((element, i) => ({
        path: `${id}.overview[${String(i)}]`,
        text: element.textContent,
      }))
      expect(texts.length).toBeGreaterThan(5)
      expect(findGlossaryProblems(texts)).toEqual([])
      const paragraphs = [...container.querySelectorAll('p')].map((element, i) => ({
        path: `${id}.overview.p[${String(i)}]`,
        text: element.textContent,
      }))
      expect(findNonPoliteProseProblems(paragraphs)).toEqual([])
    },
  )
})

// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { deriveState } from '@/engine/derive'
import { toScenarioHandle } from '@/engine/scenario'
import type { Message, Step } from '@/engine/types'
import { validateScenario } from '@/engine/validate'
import { dns01TxtValue, keyAuthorization } from './keyAuthorization'
import {
  acmeScenario,
  ATTACKER_KEY,
  DNS_TOKEN,
  HTTP_TOKEN,
  NOT_AFTER,
  NOT_BEFORE,
  SERVER_KEY,
  type AcmeOptions,
} from './scenario'

const handle = toScenarioHandle(acmeScenario)
const SITUATIONS = ['http01', 'wildcard', 'port80', 'caa', 'attacker'] as const
const ISSUED = ['http01', 'wildcard'] as const
const FAILED = ['port80', 'caa', 'attacker'] as const

const build = (situation: AcmeOptions['situation'] = 'http01') =>
  acmeScenario.buildSteps({ situation })

const messages = (steps: readonly Step[]): Message[] =>
  steps.flatMap((step) =>
    step.events.flatMap((event) => (event.kind === 'message' ? [event.message] : [])),
  )
const flow = (steps: readonly Step[]) =>
  messages(steps).map((m) => `${m.from}→${m.to} ${m.label}${m.status === 'lost' ? ' ×' : ''}`)
const byId = (steps: readonly Step[], id: string) => messages(steps).find((m) => m.id === id)
const field = (message: Message | undefined, name: string) =>
  message?.fields.find((candidate) => candidate.name === name)?.value

function stateAt(steps: readonly Step[], index: number, actor: string, key: string) {
  const value = deriveState(acmeScenario.actors, steps, index).actorStates[actor]?.values[key]
  return typeof value === 'object' ? value.rows : value
}
const final = (steps: readonly Step[], actor: string, key: string) =>
  stateAt(steps, steps.length - 1, actor, key)

/** そのオブジェクトの状態の移り変わり（同じ値の繰り返しは除く） */
function history(steps: readonly Step[], object: string): string[] {
  const statuses = steps.flatMap((step) =>
    step.events.flatMap((event) => {
      if (event.kind !== 'stateChange' || event.key !== 'objects') return []
      if (typeof event.value !== 'object') return []
      const status = event.value.rows.find(([name]) => name === object)?.[1]
      return status === undefined ? [] : [status]
    }),
  )
  return statuses.filter((status, i) => status !== statuses[i - 1])
}

/** ACME の要求（CA への署名付きの POST） */
const acmeRequests = (steps: readonly Step[]) =>
  messages(steps).filter((m) => field(m, 'protected.nonce') !== undefined)

describe('acmeScenario', () => {
  it('すべての状況で整合している', () => {
    expect(validateScenario(handle)).toEqual([])
  })

  it('URL のオプションを検証し、不正な値はデフォルトに戻す', () => {
    expect(handle.resolve({ situation: 'caa' }).options).toEqual({ situation: 'caa' })
    expect(handle.resolve({ situation: 'tls-sni-01' }).options).toEqual({ situation: 'http01' })
  })

  describe('http-01 で発行', () => {
    it('メッセージの順序', () => {
      expect(flow(build())).toEqual([
        'server→ca newAccount',
        'ca→server 201 Created (account)',
        'server→ca newOrder www.example.com',
        'ca→server 201 Created (order: pending)',
        'server→ca POST-as-GET authz',
        'ca→server 200 OK (http-01, dns-01)',
        'server→ca POST challenge (http-01)',
        'ca→server 200 OK (processing)',
        'ca→dns Query A www.example.com',
        'dns→ca A 192.0.2.10',
        'ca→server GET /.well-known/acme-challenge/…',
        'server→ca 200 OK (key authorization)',
        'ca→dns Query CAA www.example.com',
        'dns→ca NOERROR (no CAA)',
        'ca→dns Query CAA example.com',
        'dns→ca CAA 0 issue "ca.example"',
        'server→ca POST-as-GET order',
        'ca→server 200 OK (order: ready)',
        'server→ca finalize (CSR)',
        'ca→server 200 OK (order: processing)',
        'ca→log add-pre-chain (precertificate)',
        'log→ca 200 OK (SCT)',
        'server→ca POST-as-GET order',
        'ca→server 200 OK (order: valid)',
        'server→ca POST-as-GET certificate',
        'ca→server 200 OK (certificate chain)',
      ])
    })

    it('ファイルの中身は、トークンとアカウント鍵のサムプリント。暗号化なしの http で取りに来る', () => {
      const steps = build()
      expect(field(byId(steps, 'http-get'), 'URL')).toBe(
        `http://www.example.com/.well-known/acme-challenge/${HTTP_TOKEN}`,
      )
      expect(byId(steps, 'http-get')?.encrypted).toBeUndefined()
      expect(field(byId(steps, 'http-ok'), 'Body')).toBe(keyAuthorization(HTTP_TOKEN, SERVER_KEY))
    })

    it('証明書の鍵は CSR のときに初めて現れ、アカウント鍵とは別', () => {
      const steps = build()
      const finalize = steps.findIndex((step) => step.id === 'finalize')
      expect(stateAt(steps, finalize - 1, 'server', 'keys')).toHaveLength(1)
      expect(stateAt(steps, finalize, 'server', 'keys')).toEqual([
        ['Account key', 'sign ACME requests', 'public key (jwk)'],
        ['Certificate key', 'prove it is www.example.com in TLS', 'public key (in the CSR)'],
      ])
    })

    it('有効期間は、その時期の上限（200 日）に収まる', () => {
      const days = (Date.parse(NOT_AFTER) - Date.parse(NOT_BEFORE)) / 86_400_000
      expect(days).toBe(197)
      expect(final(build(), 'server', 'cert')).toBe('www.example.com, until 2027-03-31')
    })
  })

  describe('RFC 8555 の決まり', () => {
    /** §7.1.6 の状態の移り変わり */
    const TRANSITIONS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
      Order: {
        pending: ['ready', 'invalid'],
        ready: ['processing', 'invalid'],
        processing: ['valid', 'invalid'],
      },
      Authorization: { pending: ['valid', 'invalid'] },
      Challenge: { pending: ['processing'], processing: ['valid', 'invalid'] },
    }

    it.each(SITUATIONS)('%s: 状態は §7.1.6 のとおりに移る', (situation) => {
      const steps = build(situation)
      for (const [object, allowed] of Object.entries(TRANSITIONS)) {
        const states = history(steps, object)
        expect(states[0], object).toBe('pending')
        states.slice(1).forEach((next, i) => {
          expect(allowed[states[i] ?? ''], `${object}: ${String(states[i])} → ${next}`).toContain(
            next,
          )
        })
      }
    })

    it.each(SITUATIONS)('%s: ノンスは直前の応答のもので、1 回だけ使う（§6.5）', (situation) => {
      const steps = build(situation)
      const nonces = acmeRequests(steps).map((m) => field(m, 'protected.nonce'))
      expect(new Set(nonces).size).toBe(nonces.length)
      const given = messages(steps).flatMap((m) => field(m, 'Replay-Nonce') ?? [])
      expect(nonces.slice(1)).toEqual(given.slice(0, -1))
      expect([...nonces, ...given]).not.toContain('no-more-nonces')
    })

    it.each(SITUATIONS)(
      '%s: 公開鍵（jwk）は newAccount だけ。その後は kid（§6.2）',
      (situation) => {
        const [first, ...rest] = acmeRequests(build(situation))
        expect(field(first, 'protected.jwk')).toBeDefined()
        expect(field(first, 'protected.kid')).toBeUndefined()
        for (const request of rest) {
          expect(field(request, 'protected.jwk')).toBeUndefined()
          expect(field(request, 'protected.kid')).toBe(
            field(byId(build(situation), 'account-response'), 'Location'),
          )
        }
      },
    )

    it.each(ISSUED)('%s: CSR は注文が ready になってから送る（§7.4）', (situation) => {
      const labels = flow(build(situation))
      const ready = labels.indexOf('ca→server 200 OK (order: ready)')
      expect(ready).toBeGreaterThan(0)
      expect(labels.indexOf('server→ca finalize (CSR)')).toBe(ready + 1)
    })
  })

  describe('もしも', () => {
    it('ワイルドカード: dns-01 だけ。認可は example.com、CAA も example.com から', () => {
      const steps = build('wildcard')
      expect(field(byId(steps, 'order'), 'payload.identifiers')).toBe(
        '[{"type":"dns","value":"*.example.com"}]',
      )
      const authz = byId(steps, 'authz-response')
      expect(field(authz, 'identifier')).toBe('{"type":"dns","value":"example.com"}')
      expect(field(authz, 'wildcard')).toBe('true')
      expect(field(authz, 'challenges')).toBe('dns-01')
      const txt = dns01TxtValue(keyAuthorization(DNS_TOKEN, SERVER_KEY))
      expect(field(byId(steps, 'add-txt'), 'Value')).toBe(txt)
      expect(field(byId(steps, 'txt-answer'), 'Answer')).toBe(
        `_acme-challenge.example.com. IN TXT "${txt}"`,
      )
      expect(flow(steps).filter((label) => label.includes('Query'))).toEqual([
        'ca→dns Query TXT _acme-challenge.example.com',
        'ca→dns Query CAA example.com',
      ])
      expect(messages(steps).some((m) => m.id === 'http-get')).toBe(false)
      // 終わったら TXT レコードを片付ける（§8.4）
      expect(final(steps, 'dns', 'records')).toEqual([
        ['www.example.com', 'A', '192.0.2.10'],
        ['example.com', 'CAA', '0 issue "ca.example"'],
      ])
      expect(final(steps, 'server', 'cert')).toBe('*.example.com, until 2027-03-31')
    })

    it('ポート 80 がふさがれている: SYN が届かず connection', () => {
      const steps = build('port80')
      expect(flow(steps).filter((label) => label.endsWith('×'))).toEqual([
        'ca→server SYN (port 80) ×',
        'ca→server SYN (port 80) ×',
      ])
      expect(field(byId(steps, 'poll-response'), 'challenges[0].error.type')).toBe(
        'urn:ietf:params:acme:error:connection',
      )
    })

    it('CAA が別の CA だけ: http-01 には合格しても、発行されない', () => {
      const steps = build('caa')
      expect(final(steps, 'ca', 'checks')).toEqual([
        ['http-01', 'match'],
        ['CAA: may ca.example issue?', 'no (only other-ca.example)'],
      ])
      expect(field(byId(steps, 'poll-response'), 'challenges[0].error.type')).toBe(
        'urn:ietf:params:acme:error:caa',
      )
    })

    it('攻撃者: CA は本物のサーバーに尋ね、攻撃者の鍵の答えは見つからない', () => {
      const steps = build('attacker')
      expect(byId(steps, 'account')?.from).toBe('attacker')
      expect(byId(steps, 'http-get')?.to).toBe('server')
      const expected = field(byId(steps, 'http-not-found'), 'Expected body')
      expect(expected).toBe(keyAuthorization(HTTP_TOKEN, ATTACKER_KEY))
      expect(expected).not.toBe(keyAuthorization(HTTP_TOKEN, SERVER_KEY))
      expect(final(steps, 'attacker', 'cert')).toBe('(none)')
    })

    it.each(FAILED)('%s: 注文は invalid で終わり、CSR も証明書も CT の記録もない', (situation) => {
      const steps = build(situation)
      expect(final(steps, 'ca', 'objects')).toEqual([
        ['Account', 'valid'],
        ['Order', 'invalid'],
        ['Authorization', 'invalid'],
        ['Challenge', 'invalid'],
      ])
      expect(final(steps, 'log', 'entries')).toEqual([])
      expect(final(steps, 'server', 'cert')).toBe('(none)')
      expect(messages(steps).some((m) => m.id === 'finalize' || m.id === 'download')).toBe(false)
    })
  })
})

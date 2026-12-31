/**
 * ACME による証明書の発行（DV 証明書、http-01 と dns-01）
 *
 * 根拠:
 * - RFC 8555 §6.1（ACME は HTTPS で話す）、§6.2（要求は JWS で署名する。newAccount は jwk、その後は kid）、§6.3（POST-as-GET）、
 *   §6.5（Replay-Nonce。1 回だけ使える）、§6.7（エラーの型）、§7.1.3、§7.1.4（ワイルドカードの認可は「*.」を外した名前で、wildcard: true）、
 *   §7.1.6（状態の移り変わり）、§7.3（newAccount）、§7.4（newOrder、finalize、CSR）、§7.4.2（ダウンロード）、§7.5、§7.5.1（チャレンジに答える）、
 *   §8.1（key authorization）、§8.2（再試行）、§8.3（http-01。必ずポート 80）、§8.4（dns-01）、§11.1（証明書の鍵にアカウント鍵を使わない）
 * - RFC 7638（JWK サムプリント）、RFC 7515（JWS）、RFC 2986（CSR）、RFC 5280（証明書）、RFC 9525 §6.3（ワイルドカードは左端のラベル 1 つだけ）
 * - RFC 8659 §3、§4.2、§4.3（CAA）
 * - RFC 6962 §3.1（プレ証明書）、§3.2（SCT）、§3.3（証明書への埋め込み）、§4.2（add-pre-chain）
 * - CA/Browser Forum の Baseline Requirements 2.3.2（標準ではなく、公開の CA が従う業界の要件。版で変わる）: §3.2.2.4 の表（http-01 は
 *   ワイルドカードに使えない）、§3.2.2.4.7、§3.2.2.4.19、§3.2.2.9（複数の拠点からの検証。2026-12-15 から離れた 5 か所以上）、
 *   §4.2.2.1（CAA は必ず確かめ、TTL か 8 時間の長い方の中で発行する）、§6.3.2（有効期間の上限。2026-03-15 から 200 日）
 *
 * CA の実装で決まるもの: CAA を確かめる時点（この CA はチャレンジの検証の一部として確かめ、だめならチャレンジを invalid にする。
 * RFC 8555 は時点を決めていない）、再試行の回数と間隔、待つ時間（10 秒は例の値）、チャレンジの種類の並び
 *
 * 学習用の単純化: directory と newNonce（最初のノンス）は済んでいるものとする。TCP と TLS は描かない。CA は検証を 1 か所からだけ描き、DNS は
 * example.com の権威サーバーに直接問い合わせる形にする（DNSSEC の検証も省く）。CT ログは 1 本のレーンにまとめる。署名（JWS、CSR、証明書、
 * SCT）は計算せず「(signature)」などで示す。証明書の値は TLS のハンドシェイクのテーマのサーバー証明書と同じ
 */
import { z } from 'zod'
import type {
  Actor,
  ActorId,
  Message,
  PacketField,
  Scenario,
  StateKey,
  StateTable,
  Step,
  StepEvent,
} from '@/engine/types'
import type { LocalizedText } from '@/lib/i18n/locale'
import { caaText, checkCaa, type CaaRecord } from './caa'
import {
  dns01Name,
  dns01TxtValue,
  http01Url,
  jwkThumbprint,
  keyAuthorization,
  type PublicJwk,
} from './keyAuthorization'

const optionsSchema = z.object({
  situation: z.enum(['http01', 'wildcard', 'port80', 'caa', 'attacker']).catch('http01'),
})
export type AcmeOptions = z.infer<typeof optionsSchema>
type Situation = AcmeOptions['situation']

const SERVER: ActorId = 'server'
const CA: ActorId = 'ca'
const DNS: ActorId = 'dns'
const LOG: ActorId = 'log'
const ATTACKER: ActorId = 'attacker'

const KEYS: StateKey = 'keys'
const RESPONSE: StateKey = 'response'
const CERT: StateKey = 'cert'
const OBJECTS: StateKey = 'objects'
const CHECKS: StateKey = 'checks'
const RECORDS: StateKey = 'records'
const ENTRIES: StateKey = 'entries'

export const KEY_COLUMNS = ['Private key', 'Used to', 'Sent to the CA'] as const
export const OBJECT_COLUMNS = ['Object', 'Status'] as const
export const CHECK_COLUMNS = ['Check', 'Result'] as const
export const RECORD_COLUMNS = ['Name', 'Type', 'Value'] as const
export const ENTRY_COLUMNS = ['Entry', 'Names'] as const

export const HOST = 'www.example.com'
const WILDCARD = '*.example.com'
const SERVER_ADDRESS = '192.0.2.10'
const ACME_HOST = 'acme.ca.example'
/** CAA に書く CA の名前（issuer-domain-name） */
const ISSUER = 'ca.example'
const OTHER_ISSUER = 'other-ca.example'
const LOG_HOST = 'ct-log.example'
export const NOT_BEFORE = '2026-09-15'
export const NOT_AFTER = '2027-03-31'

/** サーバーのアカウント鍵（公開鍵の部分）。RFC 7517 付録 A.1 の例 */
export const SERVER_KEY: PublicJwk = {
  kty: 'EC',
  crv: 'P-256',
  x: 'MKBCTNIcKUSDii11ySs3526iDZ8AiTo7Tu6KPAqv7D4',
  y: '4Etl6SRW2YiLUrN5vfvVHuhp7x8PxltmWWlbbM4IFyM',
}
/** 攻撃者のアカウント鍵（公開鍵の部分）。RFC 7515 付録 A.3 の例 */
export const ATTACKER_KEY: PublicJwk = {
  kty: 'EC',
  crv: 'P-256',
  x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
  y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
}
/** チャレンジのトークン（RFC 8555 §8.3、§8.4 の例） */
export const HTTP_TOKEN = 'LoqXcYV8q5ONbJQxbmR7SCTNo3tiAXDfowyjxAjEuX0'
export const DNS_TOKEN = 'evaGxfADs6pSRb2LAv9IZf17Dt3juxGJ-PCt92wr-oA'

/** RFC 8555 の例に出てくるノンス。応答の Replay-Nonce を次の要求で使う */
const NONCES = [
  '6S8IqOGY7eL2lsGoTZYifg',
  'D8s4D2mLs8Vn-goWuPQeKA',
  'MYAuvOpaoIiywTezizk5vw',
  '5XJ1L3lEkMG7tR6pA00clA',
  'uQpSjlRb4vQVCjVYAyyUWg',
  'Q_s3MWoqT05TrdkM2MTDcw',
  'MSF2j2nawWHPxxkE3ZJtKQ',
  'CGf81JWBsq8QyIgPCi9Q9X',
  'UQI1PoRi5OuXzxuX7V7wL0',
] as const

const actors: readonly Actor[] = [
  {
    id: SERVER,
    kind: 'server',
    name: {
      en: `Web server and ACME client (${HOST}, ${SERVER_ADDRESS})`,
      ja: `Web サーバー兼 ACME クライアント（${HOST}、${SERVER_ADDRESS}）`,
    },
    shortName: { en: 'Web server', ja: 'Web サーバー' },
    stateSlots: [
      {
        key: KEYS,
        label: {
          en: 'Private keys (never leave this server)',
          ja: '秘密鍵（このサーバーから出ない）',
        },
        initial: { columns: KEY_COLUMNS, rows: [] },
      },
      {
        key: RESPONSE,
        label: { en: 'Response to the challenge', ja: 'チャレンジへの答え' },
        initial: '-',
      },
      {
        key: CERT,
        label: { en: 'Certificate in use', ja: '使っている証明書' },
        initial: '(none)',
      },
    ],
  },
  {
    id: CA,
    kind: 'server',
    name: { en: `CA, ACME server (${ACME_HOST})`, ja: `CA、ACME サーバー（${ACME_HOST}）` },
    shortName: { en: 'CA', ja: 'CA' },
    stateSlots: [
      {
        key: OBJECTS,
        label: { en: 'ACME objects', ja: 'ACME のオブジェクト' },
        initial: { columns: OBJECT_COLUMNS, rows: [] },
      },
      {
        key: CHECKS,
        label: { en: 'Checks', ja: '確かめたこと' },
        initial: { columns: CHECK_COLUMNS, rows: [] },
      },
    ],
  },
  {
    id: DNS,
    kind: 'nameServer',
    name: {
      en: 'DNS server for example.com',
      ja: 'example.com の権威 DNS サーバー',
    },
    shortName: { en: 'DNS', ja: 'DNS' },
    stateSlots: [
      {
        key: RECORDS,
        label: { en: 'Records', ja: 'レコード' },
        initial: { columns: RECORD_COLUMNS, rows: [] },
      },
    ],
  },
  {
    id: LOG,
    kind: 'server',
    name: { en: 'Certificate Transparency logs', ja: 'Certificate Transparency のログ' },
    shortName: { en: 'CT logs', ja: 'CT ログ' },
    stateSlots: [
      {
        key: ENTRIES,
        label: { en: 'Public entries', ja: '公開されている記録' },
        initial: { columns: ENTRY_COLUMNS, rows: [] },
      },
    ],
  },
  {
    id: ATTACKER,
    kind: 'client',
    name: {
      en: 'Attacker (only in one situation)',
      ja: '攻撃者（1 つの状況にだけ登場する）',
    },
    shortName: { en: 'Attacker', ja: '攻撃者' },
    stateSlots: [
      {
        key: CERT,
        label: { en: `Certificate for ${HOST}`, ja: `${HOST} の証明書` },
        initial: '(none)',
      },
    ],
  },
]

// ---------- 組み立ての部品 ----------

const set = (actorId: ActorId, key: StateKey, value: string | StateTable): StepEvent => ({
  kind: 'stateChange',
  actorId,
  key,
  value,
})
const send = (message: Message): StepEvent => ({ kind: 'message', message })

type StepBody = Omit<Step, 'section'>
const inSection = (section: LocalizedText, steps: readonly StepBody[]): Step[] =>
  steps.map((step) => ({ ...step, section }))

const SECTIONS = {
  order: { en: 'Account and order', ja: 'アカウントと注文' },
  proof: { en: 'Proving control of the domain', ja: 'ドメインの管理を示す' },
  issue: { en: 'Issuance', ja: '発行' },
  result: { en: 'Result', ja: '結果' },
} satisfies Record<string, LocalizedText>

/** ACME のオブジェクトの状態（RFC 8555 §7.1.6）。まだないものは省く */
export interface ObjectStatuses {
  readonly account: 'valid'
  readonly order?: 'pending' | 'ready' | 'processing' | 'valid' | 'invalid'
  readonly authorization?: 'pending' | 'valid' | 'invalid'
  readonly challenge?: 'pending' | 'processing' | 'valid' | 'invalid'
}
function objects(statuses: ObjectStatuses): StateTable {
  const rows = [
    ['Account', statuses.account],
    ['Order', statuses.order],
    ['Authorization', statuses.authorization],
    ['Challenge', statuses.challenge],
  ].flatMap(([name, status]) =>
    name === undefined || status === undefined ? [] : [[name, status]],
  )
  return { columns: OBJECT_COLUMNS, rows }
}
const checks = (...rows: (readonly [string, string])[]): StateTable => ({
  columns: CHECK_COLUMNS,
  rows,
})

const ACCOUNT_KEY_ROW = ['Account key', 'sign ACME requests', 'public key (jwk)'] as const
const certificateKeyRow = (identifier: string) =>
  ['Certificate key', `prove it is ${identifier} in TLS`, 'public key (in the CSR)'] as const
const keys = (...rows: (readonly [string, string, string])[]): StateTable => ({
  columns: KEY_COLUMNS,
  rows,
})

interface Applicant {
  readonly actor: ActorId
  readonly key: PublicJwk
  readonly accountUrl: string
  readonly identifier: string
  readonly token: string
}
const SERVER_ACCOUNT = `https://${ACME_HOST}/acme/acct/1`
const ATTACKER_ACCOUNT = `https://${ACME_HOST}/acme/acct/2`

/** 状況ごとの、証明書を求める側 */
function applicantOf(situation: Situation): Applicant {
  if (situation === 'attacker') {
    return {
      actor: ATTACKER,
      key: ATTACKER_KEY,
      accountUrl: ATTACKER_ACCOUNT,
      identifier: HOST,
      token: HTTP_TOKEN,
    }
  }
  const wildcard = situation === 'wildcard'
  return {
    actor: SERVER,
    key: SERVER_KEY,
    accountUrl: SERVER_ACCOUNT,
    identifier: wildcard ? WILDCARD : HOST,
    token: wildcard ? DNS_TOKEN : HTTP_TOKEN,
  }
}

function caaRecord(situation: Situation): CaaRecord {
  return {
    name: 'example.com',
    flags: 0,
    tag: 'issue',
    value: situation === 'caa' ? OTHER_ISSUER : ISSUER,
  }
}
function zone(situation: Situation, withTxt = false): StateTable {
  const caa = caaRecord(situation)
  const txt = withTxt
    ? [[dns01Name(WILDCARD), 'TXT', dns01TxtValue(keyAuthorization(DNS_TOKEN, SERVER_KEY))]]
    : []
  return {
    columns: RECORD_COLUMNS,
    rows: [[HOST, 'A', SERVER_ADDRESS], [caa.name, 'CAA', caaText(caa)], ...txt],
  }
}

const NONCE_TEXT: LocalizedText = {
  en: 'A one-time value from the CA’s previous response. A captured request cannot be sent again.',
  ja: 'CA の直前の応答でもらった、1 回だけ使える値です。盗み見た要求を送り直すことはできません。',
}
const JWS_TEXT: LocalizedText = {
  en: 'Made with the private account key over the whole request (JWS). Not computed here.',
  ja: 'アカウントの秘密鍵で、要求の全体に付ける署名（JWS）です。ここでは計算しません。',
}

interface AcmeExchange {
  readonly id: string
  readonly path: string
  readonly label: string
  readonly payload: readonly PacketField[]
  readonly status: string
  readonly answer: string
  readonly result: readonly PacketField[]
  /** newAccount だけ、kid の代わりに公開鍵（jwk）を入れる（RFC 8555 §6.2） */
  readonly withKey?: boolean
}

/** ACME の要求と応答の組。ノンスを順に使う（RFC 8555 §6.5） */
type Acme = (exchange: AcmeExchange) => {
  readonly request: StepEvent
  readonly response: StepEvent
}
function acmeClient(applicant: Applicant): Acme {
  let used = 0
  const nonce = () => NONCES[used] ?? 'no-more-nonces'
  return ({ id, path, label, payload, status, answer, result, withKey = false }) => {
    const request = send({
      id,
      from: applicant.actor,
      to: CA,
      label,
      status: 'delivered',
      encrypted: true,
      fields: [
        { name: 'Request line', value: `POST ${path} HTTP/1.1` },
        { name: 'Host', value: ACME_HOST },
        withKey
          ? {
              name: 'protected.jwk',
              value: JSON.stringify(applicant.key),
              description: {
                en: 'The public half of the account key. The CA remembers it, and from now on it recognizes this account by its signature.',
                ja: 'アカウント鍵の公開鍵です。CA はこれを覚え、これ以降は署名でこのアカウントだとわかります。',
              },
            }
          : { name: 'protected.kid', value: applicant.accountUrl },
        { name: 'protected.nonce', value: nonce(), description: NONCE_TEXT },
        ...payload,
        { name: 'signature', value: '(signature)', description: JWS_TEXT },
      ],
    })
    used += 1
    const response = send({
      id: `${id}-response`,
      from: CA,
      to: applicant.actor,
      label: answer,
      status: 'delivered',
      encrypted: true,
      fields: [
        { name: 'Status line', value: `HTTP/1.1 ${status}` },
        { name: 'Replay-Nonce', value: nonce() },
        ...result,
      ],
    })
    return { request, response }
  }
}

const AS_GET: PacketField = {
  name: 'payload',
  value: '(empty)',
  description: {
    en: 'POST-as-GET: a read is also a signed POST, with an empty payload.',
    ja: 'POST-as-GET です。読むだけのときも、中身が空の署名付きの POST で送ります。',
  },
}

// ---------- アカウントと注文 ----------

function accountStep(acme: Acme, situation: Situation): StepBody {
  const attack = situation === 'attacker'
  const { request, response } = acme({
    id: 'account',
    path: '/acme/new-account',
    label: 'newAccount',
    withKey: true,
    payload: [{ name: 'payload.termsOfServiceAgreed', value: 'true' }],
    status: '201 Created',
    answer: '201 Created (account)',
    result: [
      {
        name: 'Location',
        value: attack ? ATTACKER_ACCOUNT : SERVER_ACCOUNT,
        highlight: true,
        description: {
          en: 'The account URL. Later requests name it as kid instead of repeating the key.',
          ja: 'アカウントの URL です。この後の要求は、鍵の代わりにこれを kid に書きます。',
        },
      },
      { name: 'status', value: 'valid' },
    ],
  })
  return {
    id: 'account',
    title: attack
      ? { en: 'The attacker opens an account', ja: '攻撃者がアカウントを作る' }
      : { en: 'The server opens an account', ja: 'サーバーがアカウントを作る' },
    description: attack
      ? {
          en: 'An attacker makes a key pair and registers with the CA like anybody else. There is nothing to stop them: an account proves nothing about any domain. It is only a key that later requests are signed with.',
          ja: '攻撃者が鍵のペアを作り、ほかの人と同じように CA に登録します。止めるものはありません。アカウントは、どのドメインについても何も示しません。この後の要求に署名する鍵というだけです。',
        }
      : {
          en: `The software on the web server (the ACME client) makes a key pair, the account key, and registers the public half with the CA. Every later request is signed with the private half. All of this runs over HTTPS. An account alone proves nothing about ${HOST}.`,
          ja: `Web サーバーのソフトウェア（ACME クライアント）が鍵のペア（アカウント鍵）を作り、公開鍵を CA に登録します。この後の要求には、すべて秘密鍵で署名します。やり取りはどれも HTTPS の上です。アカウントだけでは、${HOST} について何も示していません。`,
        },
    events: [
      set(DNS, RECORDS, zone(situation)),
      ...(attack ? [] : [set(SERVER, KEYS, keys(ACCOUNT_KEY_ROW))]),
      request,
      set(CA, OBJECTS, objects({ account: 'valid' })),
      response,
    ],
  }
}

function orderStep(acme: Acme, situation: Situation): StepBody {
  const { identifier } = applicantOf(situation)
  const { request, response } = acme({
    id: 'order',
    path: '/acme/new-order',
    label: `newOrder ${identifier}`,
    payload: [
      {
        name: 'payload.identifiers',
        value: `[{"type":"dns","value":"${identifier}"}]`,
        highlight: true,
      },
    ],
    status: '201 Created',
    answer: '201 Created (order: pending)',
    result: [
      { name: 'Location', value: `https://${ACME_HOST}/acme/order/7` },
      { name: 'status', value: 'pending', highlight: true },
      {
        name: 'authorizations',
        value: `https://${ACME_HOST}/acme/authz/31`,
        description: {
          en: 'What must be proven first: one authorization for each name.',
          ja: '先に示さなければならないことです。名前ごとに 1 つの認可があります。',
        },
      },
      {
        name: 'finalize',
        value: `https://${ACME_HOST}/acme/order/7/finalize`,
        description: {
          en: 'Where the CSR goes, but only once the order is ready.',
          ja: 'CSR の送り先です。ただし、注文が ready になってからです。',
        },
      },
    ],
  })
  const description: LocalizedText =
    situation === 'attacker'
      ? {
          en: `The attacker orders a certificate for ${HOST}, a name they do not control. The CA accepts the order: asking is free. The order stays pending until its authorization is valid.`,
          ja: `攻撃者が、自分では管理していない ${HOST} の証明書を注文します。CA は注文を受け付けます。頼むだけならだれでもできます。注文は、その認可が valid になるまで pending のままです。`,
        }
      : situation === 'wildcard'
        ? {
            en: `The server orders a certificate for ${WILDCARD}: every name with exactly one label in front of example.com, such as ${HOST}. It covers neither example.com itself nor a.b.example.com. The order is pending until control of example.com is proven.`,
            ja: `サーバーが ${WILDCARD} の証明書を注文します。example.com の前にラベルがちょうど 1 つ付く名前（${HOST} など）のすべてに使えます。example.com そのものや a.b.example.com には使えません。注文は、example.com の管理を示すまで pending です。`,
          }
        : {
            en: `The server orders a certificate for ${HOST}. The CA answers with an order that is still pending, and points to an authorization: the proof it wants before it issues anything. No CSR and no certificate key are involved yet.`,
            ja: `サーバーが ${HOST} の証明書を注文します。CA は、まだ pending の注文を返し、認可（発行の前に求める証明）の場所を示します。CSR も証明書の鍵も、まだ出てきません。`,
          }
  return {
    id: 'order',
    title: {
      en: `An order for ${identifier}`,
      ja: `${identifier} の証明書を注文する`,
    },
    description,
    events: [
      request,
      set(CA, OBJECTS, objects({ account: 'valid', order: 'pending', authorization: 'pending' })),
      response,
    ],
  }
}

// ---------- ドメインの管理を示す ----------

const ALL_PENDING: ObjectStatuses = {
  account: 'valid',
  order: 'pending',
  authorization: 'pending',
  challenge: 'pending',
}
const PROCESSING: ObjectStatuses = { ...ALL_PENDING, challenge: 'processing' }
const REFUSED: ObjectStatuses = {
  account: 'valid',
  order: 'invalid',
  authorization: 'invalid',
  challenge: 'invalid',
}

function challengeStep(acme: Acme, situation: Situation): StepBody {
  const wildcard = situation === 'wildcard'
  const { token } = applicantOf(situation)
  const { request, response } = acme({
    id: 'authz',
    path: '/acme/authz/31',
    label: 'POST-as-GET authz',
    payload: [AS_GET],
    status: '200 OK',
    answer: wildcard ? '200 OK (dns-01)' : '200 OK (http-01, dns-01)',
    result: [
      {
        name: 'identifier',
        value: `{"type":"dns","value":"${wildcard ? 'example.com' : HOST}"}`,
      },
      ...(wildcard ? [{ name: 'wildcard', value: 'true' }] : []),
      { name: 'status', value: 'pending' },
      {
        name: 'challenges',
        value: wildcard ? 'dns-01' : 'http-01\ndns-01',
        description: {
          en: 'Ways to prove control. Passing any one of them is enough.',
          ja: '管理を示す方法です。どれか 1 つに合格すればよいです。',
        },
      },
      {
        name: wildcard ? 'dns-01 token' : 'http-01 token',
        value: token,
        highlight: true,
        description: {
          en: 'A random value chosen by the CA, so an old answer cannot be reused.',
          ja: 'CA が選んだ乱数です。前の答えを使い回せないようにします。',
        },
      },
    ],
  })
  return {
    id: 'challenge',
    title: { en: 'The CA offers challenges', ja: 'CA がチャレンジを出す' },
    description: wildcard
      ? {
          en: 'For a wildcard the CA offers only dns-01. A file on one web server says something about one host, not about every name under example.com, so the Baseline Requirements do not accept http-01 here. The authorization is for example.com, with wildcard set to true.',
          ja: 'ワイルドカードには、CA は dns-01 だけを出します。1 台の Web サーバーのファイルが示すのは 1 つのホストのことで、example.com の下のすべての名前のことではありません。だから Baseline Requirements は、ここで http-01 を認めません。認可は example.com に対するもので、wildcard が true になります。',
        }
      : {
          en: `The authorization lists challenges: tasks only someone who controls ${HOST} can do. http-01 means “put this on the web server at that name”, and dns-01 means “put this in its DNS”. One is enough. This run uses http-01.`,
          ja: `認可には、チャレンジが並んでいます。${HOST} を管理している人にしかできない課題のことです。http-01 は「その名前の Web サーバーにこれを置く」、dns-01 は「その DNS にこれを置く」という意味です。どれか 1 つでよいです。ここでは http-01 を使います。`,
        },
    events: [request, set(CA, OBJECTS, objects(ALL_PENDING)), response],
  }
}

/** チャレンジに答えられるようにしてから、CA に「確かめてよい」と伝える（RFC 8555 §7.5.1） */
function respondStep(acme: Acme, situation: Situation): StepBody {
  const applicant = applicantOf(situation)
  const wildcard = situation === 'wildcard'
  const keyAuth = keyAuthorization(applicant.token, applicant.key)
  const type = wildcard ? 'dns-01' : 'http-01'
  const { request, response } = acme({
    id: 'ready',
    path: '/acme/chall/52',
    label: `POST challenge (${type})`,
    payload: [
      {
        name: 'payload',
        value: '{}',
        description: {
          en: 'An empty object: “I am ready, please check”. The answer itself is not sent here; the CA goes and looks for it.',
          ja: '空のオブジェクトです。「用意できたので確かめてほしい」という意味です。答えそのものはここでは送らず、CA が見に行きます。',
        },
      },
    ],
    status: '200 OK',
    answer: '200 OK (processing)',
    result: [
      { name: 'type', value: type },
      { name: 'status', value: 'processing' },
    ],
  })
  const events: readonly StepEvent[] = [request, set(CA, OBJECTS, objects(PROCESSING)), response]
  if (situation === 'attacker') {
    return {
      id: 'respond',
      title: {
        en: 'The attacker cannot place the answer',
        ja: '攻撃者は答えを置けない',
      },
      description: {
        en: `To pass, the token joined with the attacker’s key thumbprint would have to appear on the web server at ${HOST}. The attacker can work out the value but has no way to put it there. They tell the CA to check anyway.`,
        ja: `合格するには、トークンと攻撃者の鍵のサムプリントをつないだ値が、${HOST} の Web サーバーになければなりません。攻撃者は、値は計算できても、そこに置く手段がありません。それでも、CA に「確かめてよい」と伝えます。`,
      },
      events,
    }
  }
  if (wildcard) {
    const name = dns01Name(WILDCARD)
    const value = dns01TxtValue(keyAuth)
    return {
      id: 'respond',
      title: { en: 'A TXT record holds the answer', ja: '答えを TXT レコードに置く' },
      description: {
        en: `The server joins the token and the thumbprint of its account key (the key authorization), hashes that with SHA-256, and publishes the result as a TXT record at ${name}. How the record gets there is not part of ACME; most clients call the DNS provider’s API. Then it tells the CA to check.`,
        ja: `サーバーは、トークンとアカウント鍵のサムプリントをつなぎ（key authorization）、SHA-256 のハッシュを取って、${name} の TXT レコードとして公開します。レコードの置き方は ACME の範囲外で、多くのクライアントは DNS 事業者の API を呼びます。それから CA に「確かめてよい」と伝えます。`,
      },
      events: [
        send({
          id: 'add-txt',
          from: SERVER,
          to: DNS,
          label: `Add TXT ${name}`,
          status: 'delivered',
          encrypted: true,
          fields: [
            { name: 'Name', value: name },
            {
              name: 'Value',
              value,
              highlight: true,
              description: {
                en: 'base64url(SHA-256(token.thumbprint)), computed from the values shown here.',
                ja: 'base64url(SHA-256(token.thumbprint)) です。ここに出ている値から計算したものです。',
              },
            },
          ],
          description: {
            en: 'A call to the DNS provider’s API. It differs from provider to provider.',
            ja: 'DNS 事業者の API の呼び出しです。形は事業者ごとに違います。',
          },
        }),
        set(DNS, RECORDS, zone(situation, true)),
        set(SERVER, RESPONSE, `TXT ${name}`),
        ...events,
      ],
    }
  }
  return {
    id: 'respond',
    title: { en: 'A file holds the answer', ja: '答えをファイルに置く' },
    description: {
      en: 'The server joins the token and the thumbprint (a hash) of its account key with a dot. This is the key authorization. It puts that text at /.well-known/acme-challenge/ followed by the token, then tells the CA to check. The thumbprint ties the answer to this account: the same file is useless to anybody else.',
      ja: 'サーバーは、トークンと、アカウント鍵のサムプリント（ハッシュ）を . でつなぎます。これが key authorization です。その文字列を /.well-known/acme-challenge/ の下のトークンの名前で置いてから、CA に「確かめてよい」と伝えます。サムプリントがあるので、答えはこのアカウントだけのものになり、ほかの人がこのファイルを使うことはできません。',
    },
    events: [
      set(SERVER, RESPONSE, `/.well-known/acme-challenge/${applicant.token}\n${keyAuth}`),
      ...events,
    ],
  }
}

function addressLookup(): readonly StepEvent[] {
  return [
    send({
      id: 'a-query',
      from: CA,
      to: DNS,
      label: `Query A ${HOST}`,
      status: 'delivered',
      fields: [{ name: 'Question', value: `${HOST}. IN A` }],
    }),
    send({
      id: 'a-answer',
      from: DNS,
      to: CA,
      label: `A ${SERVER_ADDRESS}`,
      status: 'delivered',
      fields: [{ name: 'Answer', value: `${HOST}. IN A ${SERVER_ADDRESS}` }],
    }),
  ]
}
function challengeGet(token: string): StepEvent {
  return send({
    id: 'http-get',
    from: CA,
    to: SERVER,
    label: 'GET /.well-known/acme-challenge/…',
    status: 'delivered',
    fields: [
      { name: 'URL', value: http01Url(HOST, token), highlight: true },
      {
        name: 'Destination port',
        value: '80',
        description: {
          en: 'The first request always goes to port 80 over plain HTTP: the server may not have a certificate yet. The CA may follow a redirect from there, even to HTTPS.',
          ja: '最初の要求は、必ずポート 80 への暗号化なしの HTTP です。サーバーには、まだ証明書がないかもしれないからです。そこからのリダイレクトは、HTTPS へのものでも、CA がたどってよいです。',
        },
      },
    ],
  })
}

function validateHttpStep(): StepBody {
  const keyAuth = keyAuthorization(HTTP_TOKEN, SERVER_KEY)
  return {
    id: 'validate',
    title: { en: 'The CA fetches the file itself', ja: 'CA が自分でファイルを取りに来る' },
    description: {
      en: `The CA looks up ${HOST} in DNS and asks that address for the file over plain HTTP. The body matches the key authorization the CA worked out itself, so whoever holds this account also controls what ${HOST} serves. Public CAs repeat the check from several distant places (drawn once here), so fooling one network path is not enough.`,
      ja: `CA は DNS で ${HOST} を引き、そのアドレスに、暗号化なしの HTTP でファイルを求めます。中身は、CA が自分で計算した key authorization と一致しました。つまり、このアカウントの持ち主は、${HOST} が返す内容も管理しています。公開の CA は、離れた複数の場所から同じことを確かめます（図では 1 回だけ描きます）。1 つの経路をだますだけでは足りません。`,
    },
    events: [
      ...addressLookup(),
      challengeGet(HTTP_TOKEN),
      send({
        id: 'http-ok',
        from: SERVER,
        to: CA,
        label: '200 OK (key authorization)',
        status: 'delivered',
        fields: [
          { name: 'Status line', value: 'HTTP/1.1 200 OK' },
          {
            name: 'Body',
            value: keyAuth,
            highlight: true,
            description: {
              en: 'token.thumbprint, computed from the token and the account key shown here.',
              ja: 'token.thumbprint です。ここに出ているトークンとアカウント鍵から計算したものです。',
            },
          },
        ],
      }),
      set(CA, CHECKS, checks(HTTP_OK_ROW)),
    ],
  }
}
const HTTP_OK_ROW = ['http-01', 'match'] as const
const DNS_OK_ROW = ['dns-01', 'match'] as const

function validateDnsStep(): StepBody {
  const name = dns01Name(WILDCARD)
  const value = dns01TxtValue(keyAuthorization(DNS_TOKEN, SERVER_KEY))
  return {
    id: 'validate',
    title: { en: 'The CA reads the TXT record', ja: 'CA が TXT レコードを読む' },
    description: {
      en: `The CA asks DNS for the TXT record at ${name} and compares it with the hash it worked out itself. They match, so whoever holds this account also controls the DNS of example.com. The CA never contacted a web server: dns-01 also works for hosts that cannot be reached from the Internet.`,
      ja: `CA は DNS に ${name} の TXT レコードを尋ね、自分で計算したハッシュと比べます。一致したので、このアカウントの持ち主は example.com の DNS も管理しています。CA は Web サーバーには一度も触れていません。dns-01 は、インターネットから届かないホストにも使えます。`,
    },
    events: [
      send({
        id: 'txt-query',
        from: CA,
        to: DNS,
        label: `Query TXT ${name}`,
        status: 'delivered',
        fields: [{ name: 'Question', value: `${name}. IN TXT` }],
      }),
      send({
        id: 'txt-answer',
        from: DNS,
        to: CA,
        label: 'TXT (hash of key authorization)',
        status: 'delivered',
        fields: [{ name: 'Answer', value: `${name}. IN TXT "${value}"`, highlight: true }],
      }),
      set(CA, CHECKS, checks(DNS_OK_ROW)),
    ],
  }
}

function caaStep(situation: 'http01' | 'wildcard' | 'caa'): StepBody {
  const { identifier } = applicantOf(situation)
  const record = caaRecord(situation)
  const decision = checkCaa(identifier, ISSUER, [record])
  const firstRow = situation === 'wildcard' ? DNS_OK_ROW : HTTP_OK_ROW
  const lookups = decision.lookups.flatMap((name, i): StepEvent[] => {
    const found = name === decision.foundAt
    const id = `caa-${String(i + 1)}`
    return [
      send({
        id: `${id}-query`,
        from: CA,
        to: DNS,
        label: `Query CAA ${name}`,
        status: 'delivered',
        fields: [{ name: 'Question', value: `${name}. IN CAA` }],
      }),
      send({
        id: `${id}-answer`,
        from: DNS,
        to: CA,
        label: found ? `CAA ${caaText(record)}` : 'NOERROR (no CAA)',
        status: 'delivered',
        fields: found
          ? [
              {
                name: 'Answer',
                value: `${name}. IN CAA ${caaText(record)}`,
                highlight: true,
                description: {
                  en: `Only the CA known as ${record.value} may issue for example.com and the names below it.`,
                  ja: `example.com とその下の名前に発行してよいのは、${record.value} という CA だけです。`,
                },
              },
            ]
          : [
              {
                name: 'Answer',
                value: '(empty)',
                description: {
                  en: 'No CAA record at this name, so the CA climbs to the parent.',
                  ja: 'この名前には CAA レコードがないので、CA は 1 つ上の名前へ進みます。',
                },
              },
            ],
      }),
    ]
  })
  const result = checks(firstRow, [
    `CAA: may ${ISSUER} issue?`,
    decision.allowed ? 'yes' : `no (only ${record.value})`,
  ])
  const path: LocalizedText =
    situation === 'wildcard'
      ? {
          en: 'For a wildcard the search starts at example.com.',
          ja: 'ワイルドカードの場合は、example.com から探し始めます。',
        }
      : {
          en: `There is no record at ${HOST}, so the CA climbs to example.com.`,
          ja: `${HOST} にはレコードがないので、CA は example.com に上がります。`,
        }
  if (!decision.allowed) {
    return {
      id: 'caa',
      title: { en: 'CAA names a different CA', ja: 'CAA には別の CA が書いてある' },
      description: {
        en: `Before issuing, a CA must check the domain’s CAA records. ${path.en} It finds that only ${OTHER_ISSUER} may issue. This CA is ${ISSUER}, so it must refuse, even though the server has just proven control of the domain. This CA reports it as a failed challenge.`,
        ja: `発行の前に、CA はドメインの CAA レコードを必ず確かめます。${path.ja}そこには、発行してよいのは ${OTHER_ISSUER} だけと書いてあります。この CA は ${ISSUER} なので、サーバーがドメインの管理を示したばかりでも、断らなければなりません。この CA は、チャレンジの失敗として知らせます。`,
      },
      events: [...lookups, set(CA, CHECKS, result), set(CA, OBJECTS, objects(REFUSED))],
    }
  }
  return {
    id: 'caa',
    title: { en: 'CAA: may this CA issue?', ja: 'CAA: この CA が発行してよいか' },
    description: {
      en: `Before issuing, a CA must check the domain’s CAA records, where the owner lists the CAs it uses. ${path.en} It finds its own name, ${ISSUER}, so it may go on. No record at all would also mean “any CA may issue”. The challenge and the authorization become valid, and the order becomes ready.`,
      ja: `発行の前に、CA はドメインの CAA レコードを必ず確かめます。所有者が、自分の使う CA を書いておく場所です。${path.ja}自分の名前 ${ISSUER} があったので、先に進めます。レコードがどこにもなければ「どの CA でもよい」になります。チャレンジと認可は valid に、注文は ready になります。`,
    },
    events: [
      ...lookups,
      set(CA, CHECKS, result),
      set(
        CA,
        OBJECTS,
        objects({
          account: 'valid',
          order: 'ready',
          authorization: 'valid',
          challenge: 'valid',
        }),
      ),
    ],
  }
}

/** ファイアウォールがポート 80 への SYN を捨てる */
function blockedStep(): StepBody {
  const syn = (id: string): StepEvent =>
    send({
      id,
      from: CA,
      to: SERVER,
      label: 'SYN (port 80)',
      status: 'lost',
      fields: [
        { name: 'Destination', value: `${SERVER_ADDRESS}:80` },
        {
          name: 'For',
          value: http01Url(HOST, HTTP_TOKEN),
          description: {
            en: 'The request the CA wants to send once the connection is open.',
            ja: '接続が開いたら CA が送りたい要求です。',
          },
        },
      ],
    })
  const wait: StepEvent = {
    kind: 'timer',
    actorId: CA,
    name: 'connect timeout',
    durationMs: 10_000,
  }
  return {
    id: 'validate',
    title: { en: 'The CA cannot reach port 80', ja: 'CA がポート 80 に届かない' },
    description: {
      en: 'The file is in place, but a firewall in front of the server drops connections to port 80. “We only use HTTPS” is a common reason to close it. http-01 cannot use another port, so the CA gets no answer, tries again, and gives up. How often and how long it tries is up to the CA (10 seconds is an example).',
      ja: 'ファイルは置いてありますが、サーバーの前のファイアウォールが、ポート 80 への接続を捨てています。「HTTPS しか使わないから」と閉じていることは多いです。http-01 はほかのポートを使えないので、CA には答えが返らず、もう一度試してからあきらめます。試す回数と待つ時間は CA が決めます（10 秒は例の値です）。',
    },
    events: [
      ...addressLookup(),
      syn('syn-1'),
      wait,
      syn('syn-2'),
      wait,
      set(CA, CHECKS, checks(['http-01', 'no answer from port 80'])),
      set(CA, OBJECTS, objects(REFUSED)),
    ],
  }
}

function attackFailsStep(): StepBody {
  return {
    id: 'validate',
    title: { en: 'The CA asks the real server', ja: 'CA は本物のサーバーに尋ねる' },
    description: {
      en: `The CA does not ask the attacker for the proof. It looks up ${HOST} in DNS and goes to the real server, which knows nothing about this order and answers 404. Even a file from the real server’s own order would not help: it ends in the thumbprint of a different account key.`,
      ja: `CA は、証拠を攻撃者に求めません。DNS で ${HOST} を引き、本物のサーバーに行きます。本物のサーバーはこの注文を知らないので、404 を返します。もし本物のサーバー自身の注文のファイルがあっても、役に立ちません。末尾のサムプリントが、別のアカウント鍵のものだからです。`,
    },
    events: [
      ...addressLookup(),
      challengeGet(HTTP_TOKEN),
      send({
        id: 'http-not-found',
        from: SERVER,
        to: CA,
        label: '404 Not Found',
        status: 'delivered',
        fields: [
          { name: 'Status line', value: 'HTTP/1.1 404 Not Found' },
          {
            name: 'Expected body',
            value: keyAuthorization(HTTP_TOKEN, ATTACKER_KEY),
            description: {
              en: `What the CA wanted to see: the token and the thumbprint of the attacker’s account key (${jwkThumbprint(ATTACKER_KEY)}).`,
              ja: `CA が期待していた中身です。トークンと、攻撃者のアカウント鍵のサムプリント（${jwkThumbprint(ATTACKER_KEY)}）です。`,
            },
          },
        ],
      }),
      set(CA, CHECKS, checks(['http-01', 'no match (404)'])),
      set(CA, OBJECTS, objects(REFUSED)),
    ],
  }
}

type Failure = 'port80' | 'caa' | 'attacker'
const ERRORS: Readonly<Record<Failure, { readonly type: string; readonly detail: string }>> = {
  port80: { type: 'connection', detail: `Timeout connecting to ${SERVER_ADDRESS}:80` },
  caa: { type: 'caa', detail: `CAA record for example.com prevents issuance by ${ISSUER}` },
  attacker: { type: 'incorrectResponse', detail: `404 from ${http01Url(HOST, HTTP_TOKEN)}` },
}
const FAILURE_TEXT: Readonly<
  Record<Failure, { readonly title: LocalizedText; readonly description: LocalizedText }>
> = {
  port80: {
    title: { en: 'The order fails', ja: '注文は失敗する' },
    description: {
      en: 'The client asks for the result and learns that the challenge is invalid (error type: connection). invalid is final: the server must open port 80, or switch to dns-01, and then place a new order. If this was a renewal, the old certificate keeps working until it expires, which is why clients renew well ahead of time.',
      ja: 'クライアントが結果を尋ねると、チャレンジは invalid でした（エラーの型は connection）。invalid は最後の状態なので、ポート 80 を開けるか dns-01 に切り替えてから、注文をやり直します。更新のときの失敗なら、古い証明書は期限まで使えます。だからクライアントは、期限よりかなり前に更新します。',
    },
  },
  caa: {
    title: { en: 'The order is refused', ja: '注文は断られる' },
    description: {
      en: `The client asks for the result and gets the error type caa. The fix is in DNS, not on the web server: the owner adds a CAA record for ${ISSUER}, or orders from ${OTHER_ISSUER} instead. If the owner did not place this order at all, CAA has just stopped a certificate nobody wanted.`,
      ja: `クライアントが結果を尋ねると、エラーの型は caa でした。直す場所は Web サーバーではなく DNS です。所有者が ${ISSUER} の CAA レコードを足すか、${OTHER_ISSUER} に注文します。もし所有者に注文した覚えがないなら、望んでいない証明書を CAA が止めたことになります。`,
    },
  },
  attacker: {
    title: { en: 'No certificate for the attacker', ja: '攻撃者に証明書は渡らない' },
    description: {
      en: `The attacker gets an invalid order and no certificate. Domain validation holds as long as the attacker controls neither the web server, nor the DNS, nor the network path to them. It says nothing about who runs a site: for a domain of their own, such as a look-alike name, the attacker would get a certificate like anyone else.`,
      ja: '攻撃者に残るのは invalid の注文だけで、証明書はありません。攻撃者が、Web サーバーも、DNS も、そこへの経路も握っていないかぎり、ドメインの検証は破れません。ただし、サイトをだれが運営しているかは何も示しません。見た目の似た名前など、攻撃者が自分で持っているドメインなら、ほかの人と同じように証明書を取れます。',
    },
  },
}
function failureStep(acme: Acme, failure: Failure): StepBody {
  const error = ERRORS[failure]
  const { request, response } = acme({
    id: 'poll',
    path: '/acme/authz/31',
    label: 'POST-as-GET authz',
    payload: [AS_GET],
    status: '200 OK',
    answer: `200 OK (invalid: ${error.type})`,
    result: [
      { name: 'status', value: 'invalid', highlight: true },
      {
        name: 'challenges[0].error.type',
        value: `urn:ietf:params:acme:error:${error.type}`,
        highlight: true,
      },
      { name: 'challenges[0].error.detail', value: error.detail },
    ],
  })
  return { id: 'failure', ...FAILURE_TEXT[failure], events: [request, response] }
}

// ---------- 発行 ----------

const VALIDATED = { account: 'valid', authorization: 'valid', challenge: 'valid' } as const

function finalizeStep(acme: Acme, situation: 'http01' | 'wildcard'): StepBody {
  const { identifier } = applicantOf(situation)
  const poll = acme({
    id: 'poll',
    path: '/acme/order/7',
    label: 'POST-as-GET order',
    payload: [AS_GET],
    status: '200 OK',
    answer: '200 OK (order: ready)',
    result: [{ name: 'status', value: 'ready', highlight: true }],
  })
  const finalize = acme({
    id: 'finalize',
    path: '/acme/order/7/finalize',
    label: 'finalize (CSR)',
    payload: [
      {
        name: 'payload.csr: public key',
        value: '(public half of the certificate key)',
        highlight: true,
        description: {
          en: 'A new key pair, not the account key. Only the public half is in the CSR.',
          ja: '新しい鍵のペアで、アカウント鍵とは別です。CSR に入るのは公開鍵だけです。',
        },
      },
      {
        name: 'payload.csr: subjectAltName',
        value: identifier,
        description: {
          en: 'Must be exactly the names in the order.',
          ja: '注文した名前とちょうど同じでなければなりません。',
        },
      },
      {
        name: 'payload.csr: signature',
        value: '(signature)',
        description: {
          en: 'Made with the private certificate key: it shows the server holds that key.',
          ja: '証明書の秘密鍵で付けた署名です。サーバーがその鍵を持っていることを示します。',
        },
      },
    ],
    status: '200 OK',
    answer: '200 OK (order: processing)',
    result: [{ name: 'status', value: 'processing', highlight: true }],
  })
  return {
    id: 'finalize',
    title: { en: 'Now the server sends a CSR', ja: 'ここで CSR を送る' },
    description: {
      en: 'The order is ready. Only now does the server send a certificate signing request (CSR): the names, the public half of a second key pair made for this certificate, and a signature. The private key stays on the server. The CA never sees it and never needs it.',
      ja: '注文が ready になりました。ここで初めて、サーバーは CSR（証明書署名要求）を送ります。中身は、名前と、この証明書のために作った 2 つ目の鍵のペアの公開鍵と、署名です。秘密鍵はサーバーから出ません。CA が見ることはなく、必要もありません。',
    },
    events: [
      poll.request,
      poll.response,
      set(SERVER, KEYS, keys(ACCOUNT_KEY_ROW, certificateKeyRow(identifier))),
      finalize.request,
      set(CA, OBJECTS, objects({ ...VALIDATED, order: 'processing' })),
      finalize.response,
    ],
  }
}

function precertStep(situation: 'http01' | 'wildcard'): StepBody {
  const { identifier } = applicantOf(situation)
  return {
    id: 'precert',
    title: {
      en: 'The certificate is announced in public first',
      ja: '証明書は、まず公の場に記録される',
    },
    description: {
      en: 'The CA signs a precertificate: the same contents plus a “poison” extension, so that nobody can use it as a certificate. It sends this to Certificate Transparency (CT) logs, public lists that can only grow, and each log returns a signed timestamp (SCT). Anyone can watch the logs, so the owner of example.com can notice a certificate they never asked for.',
      ja: 'CA はプレ証明書に署名します。中身は同じですが「毒」の拡張が入っていて、証明書としては使えません。これを Certificate Transparency（CT）のログに送ります。追記しかできない公開の一覧で、それぞれのログが署名付きのタイムスタンプ（SCT）を返します。ログはだれでも見張れるので、example.com の所有者は、頼んだ覚えのない証明書に気づけます。',
    },
    events: [
      send({
        id: 'add-pre-chain',
        from: CA,
        to: LOG,
        label: 'add-pre-chain (precertificate)',
        status: 'delivered',
        encrypted: true,
        fields: [
          { name: 'Request line', value: 'POST /ct/v1/add-pre-chain HTTP/1.1' },
          {
            name: 'Host',
            value: LOG_HOST,
            description: {
              en: 'One of several. Browsers want SCTs from more than one log.',
              ja: 'いくつかあるうちの 1 つです。ブラウザーは、複数のログの SCT を求めます。',
            },
          },
          { name: 'subjectAltName', value: identifier },
          {
            name: 'CT poison',
            value: '1.3.6.1.4.1.11129.2.4.3 (critical)',
            highlight: true,
            description: {
              en: 'A critical extension that no TLS client understands, so all of them reject it.',
              ja: 'どの TLS クライアントも知らない、critical の拡張です。だから必ず拒まれます。',
            },
          },
        ],
      }),
      set(LOG, ENTRIES, { columns: ENTRY_COLUMNS, rows: [['precertificate', identifier]] }),
      send({
        id: 'sct',
        from: LOG,
        to: CA,
        label: '200 OK (SCT)',
        status: 'delivered',
        encrypted: true,
        fields: [
          { name: 'Status line', value: 'HTTP/1.1 200 OK' },
          {
            name: 'timestamp',
            value: String(Date.parse(`${NOT_BEFORE}T00:00:00Z`)),
            description: {
              en: 'Milliseconds since 1970.',
              ja: '1970 年からのミリ秒です。',
            },
          },
          {
            name: 'signature',
            value: '(signature)',
            description: {
              en: 'The log’s promise to include this entry.',
              ja: 'この記録を必ず載せるという、ログの約束です。',
            },
          },
        ],
      }),
    ],
  }
}

function issueStep(acme: Acme, situation: 'http01' | 'wildcard'): StepBody {
  const { identifier } = applicantOf(situation)
  const poll = acme({
    id: 'poll-valid',
    path: '/acme/order/7',
    label: 'POST-as-GET order',
    payload: [AS_GET],
    status: '200 OK',
    answer: '200 OK (order: valid)',
    result: [
      { name: 'status', value: 'valid', highlight: true },
      { name: 'certificate', value: `https://${ACME_HOST}/acme/cert/99` },
    ],
  })
  const download = acme({
    id: 'download',
    path: '/acme/cert/99',
    label: 'POST-as-GET certificate',
    payload: [AS_GET],
    status: '200 OK',
    answer: '200 OK (certificate chain)',
    result: [
      { name: 'Content-Type', value: 'application/pem-certificate-chain' },
      { name: 'Subject Alternative Name', value: identifier, highlight: true },
      { name: 'Issuer', value: 'Example Intermediate CA' },
      {
        name: 'Validity',
        value: `${NOT_BEFORE} – ${NOT_AFTER}`,
        description: {
          en: '197 days. The limit is 200 days for certificates issued from 2026-03-15, then 100 days (from 2027-03-15) and 47 days (from 2029-03-15). Many ACME CAs issue for 90 days or less.',
          ja: '197 日です。上限は、2026-03-15 からの発行で 200 日です。その後は 100 日（2027-03-15 から）、47 日（2029-03-15 から）になります。ACME の CA の多くは、90 日以下で発行します。',
        },
      },
      {
        name: 'SCT list',
        value: '(SCTs from several logs)',
        description: {
          en: 'The signed timestamps, embedded in the certificate. Browsers check them.',
          ja: '署名付きのタイムスタンプです。証明書に埋め込まれていて、ブラウザーが確かめます。',
        },
      },
      {
        name: 'Second certificate',
        value: 'Example Intermediate CA',
        description: {
          en: 'The intermediate certificate comes along, so the server can send the whole chain.',
          ja: '中間証明書も付いてきます。サーバーがチェーンを送れるようにするためです。',
        },
      },
    ],
  })
  return {
    id: 'issue',
    title: { en: 'The certificate is issued', ja: '証明書が発行される' },
    description: {
      en: 'The CA puts the SCTs into the final certificate and signs it with the key of its intermediate CA. The order is now valid and points to the certificate. The client downloads the whole chain. It is not secret: the server will send it to every visitor.',
      ja: 'CA は SCT を入れた本物の証明書を作り、中間 CA の鍵で署名します。注文は valid になり、証明書の場所を示します。クライアントは、チェーンの全体をダウンロードします。これは秘密ではありません。サーバーが、訪れたすべての人に送るものだからです。',
    },
    events: [
      set(CA, OBJECTS, objects({ ...VALIDATED, order: 'valid' })),
      poll.request,
      poll.response,
      download.request,
      download.response,
    ],
  }
}

function installStep(situation: 'http01' | 'wildcard'): StepBody {
  const { identifier } = applicantOf(situation)
  const wildcard = situation === 'wildcard'
  return {
    id: 'install',
    title: { en: 'Installed, until the next renewal', ja: '設置して、次の更新まで使う' },
    description: {
      en: `The client removes the ${wildcard ? 'TXT record' : 'challenge file'} and gives the chain and the private key to the web server. From now on the TLS handshake works for ${wildcard ? `names such as ${HOST}` : HOST}. Nobody had to do anything by hand, so the client can repeat the whole run well before ${NOT_AFTER}. Short lifetimes are practical only because of this.`,
      ja: `クライアントは${wildcard ? ' TXT レコード' : 'チャレンジのファイル'}を片付け、チェーンと秘密鍵を Web サーバーに渡します。これで${wildcard ? `、${HOST} などの名前` : ` ${HOST} `}の TLS のハンドシェイクができます。人の手は一度も要りませんでした。だからクライアントは、${NOT_AFTER} よりかなり前に、同じことを繰り返せます。有効期間を短くできるのは、このおかげです。`,
    },
    events: [
      ...(wildcard
        ? [
            send({
              id: 'remove-txt',
              from: SERVER,
              to: DNS,
              label: `Delete TXT ${dns01Name(WILDCARD)}`,
              status: 'delivered',
              encrypted: true,
              fields: [{ name: 'Name', value: dns01Name(WILDCARD) }],
            }),
            set(DNS, RECORDS, zone(situation)),
          ]
        : []),
      set(SERVER, RESPONSE, '(removed)'),
      set(SERVER, CERT, `${identifier}, until ${NOT_AFTER}`),
    ],
  }
}

// ---------- 組み立て ----------

function buildSteps({ situation }: AcmeOptions): readonly Step[] {
  const acme = acmeClient(applicantOf(situation))
  const start = [
    ...inSection(SECTIONS.order, [accountStep(acme, situation), orderStep(acme, situation)]),
    ...inSection(SECTIONS.proof, [challengeStep(acme, situation), respondStep(acme, situation)]),
  ]
  const issue = (kind: 'http01' | 'wildcard') => [
    ...inSection(SECTIONS.issue, [
      finalizeStep(acme, kind),
      precertStep(kind),
      issueStep(acme, kind),
    ]),
    ...inSection(SECTIONS.result, [installStep(kind)]),
  ]
  const fail = (failure: Failure) => inSection(SECTIONS.result, [failureStep(acme, failure)])
  switch (situation) {
    case 'http01':
      return [
        ...start,
        ...inSection(SECTIONS.proof, [validateHttpStep(), caaStep(situation)]),
        ...issue(situation),
      ]
    case 'wildcard':
      return [
        ...start,
        ...inSection(SECTIONS.proof, [validateDnsStep(), caaStep(situation)]),
        ...issue(situation),
      ]
    case 'port80':
      return [...start, ...inSection(SECTIONS.proof, [blockedStep()]), ...fail(situation)]
    case 'caa':
      return [
        ...start,
        ...inSection(SECTIONS.proof, [validateHttpStep(), caaStep(situation)]),
        ...fail(situation),
      ]
    case 'attacker':
      return [...start, ...inSection(SECTIONS.proof, [attackFailsStep()]), ...fail(situation)]
  }
}

export const acmeScenario: Scenario<AcmeOptions> = {
  id: 'acme',
  title: {
    en: 'ACME: how a server gets its certificate',
    ja: 'ACME: サーバーが証明書を手に入れるまで',
  },
  actors,
  optionDefs: {
    situation: {
      kind: 'select',
      label: { en: 'Situation', ja: '状況' },
      choices: [
        {
          value: 'http01',
          label: { en: 'Issued after an http-01 check', ja: 'http-01 で確かめて発行' },
        },
        {
          value: 'wildcard',
          label: {
            en: 'A wildcard certificate with dns-01',
            ja: 'dns-01 でワイルドカード証明書',
          },
        },
        {
          value: 'port80',
          label: { en: 'Port 80 is blocked', ja: 'ポート 80 がふさがれている' },
        },
        {
          value: 'caa',
          label: { en: 'CAA allows only another CA', ja: 'CAA が別の CA だけを許している' },
        },
        {
          value: 'attacker',
          label: {
            en: 'An attacker orders someone else’s domain',
            ja: '攻撃者が他人のドメインを注文する',
          },
        },
      ],
      defaultValue: 'http01',
    },
  },
  parseOptions: (raw) => optionsSchema.parse(raw),
  buildSteps,
}

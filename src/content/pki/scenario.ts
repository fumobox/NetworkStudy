/**
 * PKI と X.509 証明書（発行、信頼の連鎖、プライベート CA、自己署名、OCSP/CRL による失効）
 *
 * 根拠:
 * - RFC 5280（X.509 証明書・CRL プロファイル）§3.1（証明書）、§4.1（基本フィールド: Issuer、Subject、SerialNumber、Validity、SubjectPublicKeyInfo）、
 *   §4.2.1.9（BasicConstraints: cA）、§4.2.1.3（KeyUsage）、§4.2.1.12（ExtendedKeyUsage）、§4.2.1.13（CRL Distribution Points）、
 *   §4.2.2.1（Authority Information Access: OCSP）、§5（CRL）、§6（証明書パスの検証）
 * - RFC 2986（PKCS #10: CSR / 証明書署名要求）§3（概要）、§4.1（CertificationRequest と自己署名による所持証明）
 * - RFC 6960（OCSP: Online Certificate Status Protocol）§2.1（要求・応答）、§2.2（good / revoked / unknown）、§4.1.1（CertID）
 * - RFC 9525 §6.1〜§6.3（TLS サーバーの識別は SAN の dNSName で行い、CN は使わない）
 *
 * 学習用の単純化:
 * - TCP と TLS のハンドシェイクの詳細は省き、証明書の提示・チェーンの検証・失効確認に焦点を当てる（TLS 自体は TLS 1.3 のテーマで扱う）。
 * - ルート CA（オフライン）と中間 CA（発行を担当）は図のレーンを 1 本の「CA」にまとめ、証明書チェーンと状態表で階層を示す。
 * - 署名やハッシュの値は教育用に要約表記（例: `sig(Intermediate CA)`）とする。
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

const optionsSchema = z.object({
  situation: z
    .enum(['normal', 'selfSigned', 'privateCa', 'privateCaTrusted', 'revokedOcsp', 'revokedCrl'])
    .catch('normal'),
})
export type PkiOptions = z.infer<typeof optionsSchema>
type Situation = PkiOptions['situation']

const SERVER: ActorId = 'server'
const CA: ActorId = 'ca'
const CLIENT: ActorId = 'client'
const RESPONDER: ActorId = 'responder'

const KEYS: StateKey = 'keys'
const CERT: StateKey = 'cert'
const LEDGER: StateKey = 'ledger'
const TRUST_STORE: StateKey = 'trustStore'
const VERIFICATION: StateKey = 'verification'
const REVOCATION_DB: StateKey = 'revocationDb'

export const KEY_COLUMNS = ['Key pair', 'Storage'] as const
export const LEDGER_COLUMNS = ['Serial', 'Subject', 'Status'] as const
export const TRUST_COLUMNS = ['Root CA', 'Trusted'] as const

const PUBLIC_HOST = 'www.example.com'
const INTERNAL_HOST = 'internal.corp.example'
const SERIAL = '0x04a1b2c3'
const PUBLIC_ROOT = 'Example Root CA'
const PUBLIC_INTERMEDIATE = 'Example Intermediate CA'
const PRIVATE_ROOT = 'Corp Internal Root CA'
const PRIVATE_INTERMEDIATE = 'Corp Issuing CA'

function table(columns: readonly string[], rows: readonly (readonly string[])[]): StateTable {
  return { columns, rows }
}

function messageEvent(message: Message): StepEvent {
  return { kind: 'message', message }
}

function stateChange(actorId: ActorId, key: StateKey, value: string | StateTable): StepEvent {
  return { kind: 'stateChange', actorId, key, value }
}

function inSection(section: LocalizedText, steps: readonly Step[]): readonly Step[] {
  return steps.map((step) => ({ ...step, section }))
}

const SECTIONS = {
  issuance: { en: 'Issuance', ja: '発行' },
  verification: { en: 'Verification and revocation check', ja: '検証と失効確認' },
} as const

function hostFor(situation: Situation): string {
  return situation === 'privateCa' || situation === 'privateCaTrusted' ? INTERNAL_HOST : PUBLIC_HOST
}

function rootFor(situation: Situation): string {
  return situation === 'privateCa' || situation === 'privateCaTrusted' ? PRIVATE_ROOT : PUBLIC_ROOT
}

function intermediateFor(situation: Situation): string {
  return situation === 'privateCa' || situation === 'privateCaTrusted'
    ? PRIVATE_INTERMEDIATE
    : PUBLIC_INTERMEDIATE
}

const actors: readonly Actor[] = [
  {
    id: SERVER,
    kind: 'server',
    name: { en: 'Web server', ja: 'Web サーバー' },
    shortName: { en: 'Server', ja: 'サーバー' },
    stateSlots: [
      {
        key: KEYS,
        label: { en: 'Key pairs', ja: '鍵ペア' },
        initial: table(KEY_COLUMNS, []),
      },
      {
        key: CERT,
        label: { en: 'Certificate', ja: '証明書' },
        initial: '(none)',
      },
    ],
  },
  {
    id: CA,
    kind: 'nameServer',
    name: { en: 'CA (Public / Private)', ja: 'CA（公開 / プライベート）' },
    shortName: { en: 'CA', ja: 'CA' },
    stateSlots: [
      {
        key: LEDGER,
        label: { en: 'CA ledger', ja: 'CA の台帳' },
        initial: table(LEDGER_COLUMNS, []),
      },
    ],
  },
  {
    id: CLIENT,
    kind: 'client',
    name: { en: 'Client (browser)', ja: 'クライアント（ブラウザー）' },
    shortName: { en: 'Client', ja: 'クライアント' },
    stateSlots: [
      {
        key: TRUST_STORE,
        label: { en: 'Trust store', ja: '信頼ストア' },
        initial: table(TRUST_COLUMNS, [[PUBLIC_ROOT, 'yes (OS / browser)']]),
      },
      {
        key: VERIFICATION,
        label: { en: 'Verification', ja: '検証結果' },
        initial: '(pending)',
      },
    ],
  },
  {
    id: RESPONDER,
    kind: 'resolver',
    name: { en: 'OCSP / CRL', ja: 'OCSP / CRL' },
    shortName: { en: 'OCSP/CRL', ja: 'OCSP/CRL' },
    stateSlots: [
      {
        key: REVOCATION_DB,
        label: { en: 'Revocation status', ja: '失効状態' },
        initial: '(none)',
      },
    ],
  },
]

function csrFields(host: string): readonly PacketField[] {
  return [
    {
      name: 'SubjectPublicKeyInfo',
      value: 'EC P-256 public key',
      highlight: true,
      description: {
        en: 'Only the public key goes into the CSR. The private key stays on the server.',
        ja: 'CSR に入るのは公開鍵だけです。秘密鍵はサーバーの手元から出ません。',
      },
    },
    {
      name: 'extensionRequest: SAN',
      value: `DNS:${host}`,
      highlight: true,
      description: {
        en: 'Requested Subject Alternative Name. Browsers match the hostname against SAN (RFC 9525).',
        ja: '希望する Subject Alternative Name（SAN）です。ブラウザーはホスト名を SAN と照合します（RFC 9525）。',
      },
    },
    {
      name: 'Signature',
      value: 'sig(server private key)',
      description: {
        en: 'Proof of possession: proves the requester holds the private key matching the public key (RFC 2986).',
        ja: '所持証明（Proof of Possession）です。公開鍵に対応する秘密鍵を申請者が持っていることを示します（RFC 2986）。',
      },
    },
  ]
}

function csrStep(situation: Situation): Step {
  const host = hostFor(situation)
  return {
    id: 'send-csr',
    title: { en: 'Server creates key pair and sends CSR', ja: 'サーバーが鍵ペアを作り CSR を送る' },
    description: {
      en: `The server generates an EC P-256 key pair, keeps the private key locally, and sends a PKCS #10 CSR for ${host} to the CA.`,
      ja: `サーバーが EC P-256 の鍵ペアを作り、秘密鍵を手元に残したまま、${host} 用の PKCS #10 CSR を CA へ送ります。`,
    },
    events: [
      ...(situation === 'privateCaTrusted'
        ? [
            stateChange(
              CLIENT,
              TRUST_STORE,
              table(TRUST_COLUMNS, [
                [PUBLIC_ROOT, 'yes (OS / browser)'],
                [PRIVATE_ROOT, 'yes (admin installed)'],
              ]),
            ),
          ]
        : []),
      stateChange(
        SERVER,
        KEYS,
        table(KEY_COLUMNS, [['server-cert-key (P-256)', 'private key on server']]),
      ),
      messageEvent({
        id: 'msg-csr',
        from: SERVER,
        to: CA,
        label: 'CSR (PKCS #10)',
        status: 'delivered',
        fields: csrFields(host),
        description: {
          en: 'Certificate Signing Request (RFC 2986)',
          ja: '証明書署名要求です（RFC 2986）。',
        },
      }),
    ],
  }
}

function issueCertStep(situation: Situation): Step {
  const host = hostFor(situation)
  const intermediate = intermediateFor(situation)
  const root = rootFor(situation)
  return {
    id: 'issue-cert',
    title: {
      en: 'CA signs and issues X.509 certificate',
      ja: 'CA が X.509 証明書に署名して発行する',
    },
    description: {
      en: `The CA verifies the CSR signature, builds an X.509 certificate signed by ${intermediate} (itself signed by ${root}), and returns the chain.`,
      ja: `CA は CSR の署名を確かめ、${intermediate}（${root} が署名）で署名した X.509 証明書を作り、中間証明書と一緒に返します。`,
    },
    events: [
      stateChange(CA, LEDGER, table(LEDGER_COLUMNS, [[SERIAL, host, 'valid']])),
      stateChange(RESPONDER, REVOCATION_DB, `${SERIAL}: good`),
      messageEvent({
        id: 'msg-issue',
        from: CA,
        to: SERVER,
        label: 'X.509 Certificate + Chain',
        status: 'delivered',
        fields: [
          {
            name: 'SerialNumber',
            value: SERIAL,
            highlight: true,
            description: {
              en: 'Unique identifier assigned by the CA, used later for OCSP and CRL lookups.',
              ja: 'CA が割り当てる一意な番号です。後の OCSP や CRL での失効確認に使います。',
            },
          },
          {
            name: 'Issuer',
            value: `CN=${intermediate}`,
          },
          {
            name: 'SubjectAltName',
            value: `DNS:${host}`,
            highlight: true,
          },
          {
            name: 'BasicConstraints / EKU',
            value: 'CA:FALSE / serverAuth',
            description: {
              en: 'Marks this as an end-entity TLS server certificate, not a CA certificate (RFC 5280).',
              ja: 'CA ではなく末端の TLS サーバー証明書であることを示します（RFC 5280）。',
            },
          },
          {
            name: 'AIA / CRLDP',
            value: 'ocsp.ca.example / crl.ca.example',
            description: {
              en: 'Where clients can check whether this certificate was revoked.',
              ja: 'クライアントが失効を確認するための問い合わせ先（OCSP / CRL）です。',
            },
          },
        ],
      }),
      stateChange(SERVER, CERT, `${host} (${SERIAL}) + ${intermediate}`),
    ],
  }
}

function selfSignedCreateStep(): Step {
  return {
    id: 'self-signed-create',
    title: { en: 'Server signs its own certificate', ja: 'サーバーが自分自身で証明書に署名する' },
    description: {
      en: 'Instead of sending a CSR to a CA, the server creates a self-signed certificate where Issuer equals Subject and signs it with its own private key.',
      ja: 'CA に CSR を送らず、サーバーが自分の秘密鍵で自分の証明書（Issuer と Subject が同じ自己署名証明書）に署名します。',
    },
    events: [
      stateChange(
        SERVER,
        KEYS,
        table(KEY_COLUMNS, [['server-cert-key (P-256)', 'private key on server']]),
      ),
      stateChange(SERVER, CERT, `${PUBLIC_HOST} (self-signed, Issuer=Subject)`),
    ],
  }
}

function revokeStep(situation: Situation): Step {
  const host = hostFor(situation)
  const mechanism = situation === 'revokedCrl' ? 'CRL' : 'OCSP'
  return {
    id: 'revoke-cert',
    title: {
      en: `Private key leaks; CA revokes via ${mechanism}`,
      ja: `秘密鍵が漏洩し、CA が ${mechanism} で失効させる`,
    },
    description: {
      en: `The server’s private key is compromised. The CA marks ${SERIAL} as revoked (reason: keyCompromise) and publishes the revocation to ${mechanism}.`,
      ja: `サーバーの秘密鍵が漏洩したため、CA は ${SERIAL} を失効（理由: keyCompromise）とし、${mechanism} に反映します。`,
    },
    events: [
      stateChange(CA, LEDGER, table(LEDGER_COLUMNS, [[SERIAL, host, 'revoked (keyCompromise)']])),
      stateChange(RESPONDER, REVOCATION_DB, `${SERIAL}: revoked (keyCompromise)`),
    ],
  }
}

function presentChainStep(situation: Situation): Step {
  const isSelfSigned = situation === 'selfSigned'
  const host = hostFor(situation)
  const intermediate = intermediateFor(situation)
  const issuer = isSelfSigned ? `CN=${PUBLIC_HOST} (self-signed)` : `CN=${intermediate}`
  const label = isSelfSigned ? 'Self-signed Certificate' : 'Server Cert + Intermediate Cert'

  return {
    id: 'present-chain',
    title: {
      en: 'Server presents certificate to client',
      ja: 'サーバーがクライアントに証明書を提示する',
    },
    description: {
      en: isSelfSigned
        ? 'When the client connects, the server sends its self-signed certificate.'
        : 'When the client connects, the server sends its leaf certificate along with the intermediate CA certificate.',
      ja: isSelfSigned
        ? 'クライアントが接続すると、サーバーは自己署名証明書を送ります。'
        : 'クライアントが接続すると、サーバーはサーバー証明書と中間 CA の証明書を送ります。',
    },
    events: [
      messageEvent({
        id: 'msg-present',
        from: SERVER,
        to: CLIENT,
        label,
        status: 'delivered',
        fields: [
          { name: 'SubjectAltName', value: `DNS:${host}` },
          { name: 'Issuer', value: issuer, highlight: true },
          ...(isSelfSigned ? [] : [{ name: 'Chain', value: intermediate }]),
        ],
      }),
    ],
  }
}

function chainFailureStep(situation: 'selfSigned' | 'privateCa'): Step {
  const isSelf = situation === 'selfSigned'
  return {
    id: 'verify-fail-trust',
    title: {
      en: isSelf
        ? 'Client rejects self-signed certificate'
        : 'Client rejects untrusted private CA root',
      ja: isSelf
        ? 'クライアントが自己署名証明書を拒否する'
        : '未登録のプライベート CA をクライアントが拒否する',
    },
    description: {
      en: isSelf
        ? `No CA in the client’s trust store signed ${PUBLIC_HOST}. Anyone can make a self-signed certificate for any name, so the client aborts.`
        : `The chain leads to ${PRIVATE_ROOT}, which is not in the client’s trust store. Without installing the root CA, the client cannot trust it.`,
      ja: isSelf
        ? `クライアントの信頼ストアに ${PUBLIC_HOST} を署名した CA がありません。自己署名証明書は誰でも作れるため、クライアントは接続を止めます。`
        : `チェーンの終端である ${PRIVATE_ROOT} がクライアントの信頼ストアに入っていません。ルート証明書を事前配布していないため拒否されます。`,
    },
    events: [
      stateChange(
        CLIENT,
        VERIFICATION,
        isSelf
          ? 'rejected: unknown CA (self-signed)'
          : `rejected: untrusted root (${PRIVATE_ROOT})`,
      ),
    ],
  }
}

function ocspSteps(revoked: boolean, situation: Situation): readonly Step[] {
  const root = rootFor(situation)
  return [
    {
      id: 'ocsp-query',
      title: {
        en: 'Client checks revocation via OCSP',
        ja: 'クライアントが OCSP で失効を問い合わせる',
      },
      description: {
        en: `The signature chain up to ${root} is valid. Next, the client sends an OCSP request for serial ${SERIAL} to check whether it is still valid.`,
        ja: `${root} までの署名チェーンは正しいです。続いてクライアントは、シリアル番号 ${SERIAL} が失効していないかを OCSP で問い合わせます。`,
      },
      events: [
        messageEvent({
          id: 'msg-ocsp-req',
          from: CLIENT,
          to: RESPONDER,
          label: 'OCSPRequest',
          status: 'delivered',
          fields: [
            { name: 'CertID.serialNumber', value: SERIAL, highlight: true },
            { name: 'CertID.issuerNameHash', value: 'SHA-256(Intermediate CA)' },
          ],
          description: {
            en: 'Online Certificate Status Protocol request (RFC 6960)',
            ja: 'OCSP による失効状態の問い合わせです（RFC 6960）。',
          },
        }),
      ],
    },
    {
      id: 'ocsp-response',
      title: {
        en: revoked
          ? 'OCSP returns revoked; client aborts'
          : 'OCSP returns good; certificate is valid',
        ja: revoked
          ? 'OCSP が revoked を返し、接続を止める'
          : 'OCSP が good を返し、検証に成功する',
      },
      description: {
        en: revoked
          ? 'The OCSP responder returns certStatus: revoked. Even though the signature and dates are valid, the client rejects the certificate.'
          : 'The OCSP responder returns certStatus: good (signed by the CA). The client accepts the certificate and proceeds.',
        ja: revoked
          ? 'OCSP レスポンダーが certStatus: revoked を返します。署名や有効期限が正しくても、クライアントはこの証明書を拒否します。'
          : 'OCSP レスポンダーが certStatus: good（CA の署名付き）を返します。クライアントは証明書を受け入れて通信を続けます。',
      },
      events: [
        messageEvent({
          id: 'msg-ocsp-res',
          from: RESPONDER,
          to: CLIENT,
          label: revoked ? 'OCSPResponse (revoked)' : 'OCSPResponse (good)',
          status: revoked ? 'rejected' : 'delivered',
          fields: [
            {
              name: 'certStatus',
              value: revoked ? 'revoked (keyCompromise)' : 'good',
              highlight: true,
            },
            { name: 'thisUpdate', value: '2026-09-16T00:00:00Z' },
            { name: 'Signature', value: 'sig(OCSP responder)' },
          ],
        }),
        stateChange(
          CLIENT,
          VERIFICATION,
          revoked ? `rejected: certificate revoked (${SERIAL})` : `valid (trusted via ${root})`,
        ),
      ],
    },
  ]
}

function crlSteps(): readonly Step[] {
  return [
    {
      id: 'crl-fetch',
      title: {
        en: 'Client downloads CRL from CRLDP',
        ja: 'クライアントが CRLDP から CRL を取得する',
      },
      description: {
        en: 'Following the CRLDistributionPoints URL in the certificate, the client downloads the signed Certificate Revocation List.',
        ja: '証明書の CRLDistributionPoints に書かれた URL から、CA が署名した失効リスト（CRL）をダウンロードします。',
      },
      events: [
        messageEvent({
          id: 'msg-crl-get',
          from: CLIENT,
          to: RESPONDER,
          label: 'GET /ca.crl',
          status: 'delivered',
          fields: [{ name: 'URL', value: 'http://crl.ca.example/ca.crl' }],
        }),
        messageEvent({
          id: 'msg-crl-res',
          from: RESPONDER,
          to: CLIENT,
          label: '200 OK (Signed CRL)',
          status: 'delivered',
          fields: [
            { name: 'Issuer', value: `CN=${PUBLIC_INTERMEDIATE}` },
            { name: 'revokedCertificates', value: `${SERIAL} (keyCompromise)`, highlight: true },
            { name: 'Signature', value: `sig(${PUBLIC_INTERMEDIATE})` },
          ],
        }),
      ],
    },
    {
      id: 'crl-reject',
      title: {
        en: 'Serial found in CRL; client aborts',
        ja: 'CRL にシリアル番号が見つかり接続を止める',
      },
      description: {
        en: `The client verifies the CRL signature, finds ${SERIAL} in the revoked list, and rejects the connection.`,
        ja: `クライアントは CRL の署名を確かめたうえで ${SERIAL} が含まれていることを見つけ、接続を拒否します。`,
      },
      events: [stateChange(CLIENT, VERIFICATION, `rejected: ${SERIAL} listed in CRL`)],
    },
  ]
}

function buildSteps(options: PkiOptions): readonly Step[] {
  const { situation } = options
  if (situation === 'selfSigned') {
    return [
      ...inSection(SECTIONS.issuance, [selfSignedCreateStep()]),
      ...inSection(SECTIONS.verification, [
        presentChainStep(situation),
        chainFailureStep('selfSigned'),
      ]),
    ]
  }

  const issuance: Step[] = [csrStep(situation), issueCertStep(situation)]
  if (situation === 'revokedOcsp' || situation === 'revokedCrl') {
    issuance.push(revokeStep(situation))
  }

  if (situation === 'privateCa') {
    return [
      ...inSection(SECTIONS.issuance, issuance),
      ...inSection(SECTIONS.verification, [
        presentChainStep(situation),
        chainFailureStep('privateCa'),
      ]),
    ]
  }

  if (situation === 'revokedCrl') {
    return [
      ...inSection(SECTIONS.issuance, issuance),
      ...inSection(SECTIONS.verification, [presentChainStep(situation), ...crlSteps()]),
    ]
  }

  return [
    ...inSection(SECTIONS.issuance, issuance),
    ...inSection(SECTIONS.verification, [
      presentChainStep(situation),
      ...ocspSteps(situation === 'revokedOcsp', situation),
    ]),
  ]
}

export const pkiScenario: Scenario<PkiOptions> = {
  id: 'pki',
  title: {
    en: 'PKI and X.509 certificates: trust chains, private CAs and revocation',
    ja: 'PKI と X.509 証明書: 信頼の連鎖、プライベート CA、失効',
  },
  actors,
  optionDefs: {
    situation: {
      kind: 'select',
      label: { en: 'Situation', ja: '状況' },
      choices: [
        {
          value: 'normal',
          label: {
            en: 'Public CA chain + OCSP good',
            ja: '公開 CA の信頼チェーンと OCSP（有効）',
          },
        },
        {
          value: 'selfSigned',
          label: {
            en: 'Self-signed certificate',
            ja: '自己署名証明書',
          },
        },
        {
          value: 'privateCa',
          label: {
            en: 'Private CA (root not in trust store)',
            ja: 'プライベート CA（ルート未登録）',
          },
        },
        {
          value: 'privateCaTrusted',
          label: {
            en: 'Private CA (root installed in trust store)',
            ja: 'プライベート CA（ルート登録済み）',
          },
        },
        {
          value: 'revokedOcsp',
          label: {
            en: 'Revoked certificate checked with OCSP',
            ja: '秘密鍵の漏洩で失効（OCSP で確認）',
          },
        },
        {
          value: 'revokedCrl',
          label: {
            en: 'Revoked certificate checked with CRL',
            ja: '秘密鍵の漏洩で失効（CRL を取得）',
          },
        },
      ],
      defaultValue: 'normal',
    },
  },
  parseOptions: (raw) => optionsSchema.parse(raw),
  buildSteps,
}

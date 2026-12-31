// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { deriveState } from '@/engine/derive'
import { toScenarioHandle } from '@/engine/scenario'
import { validateScenario } from '@/engine/validate'
import { pkiScenario, type PkiOptions } from './scenario'

const handle = toScenarioHandle(pkiScenario)

function finalState(situation: PkiOptions['situation'], actor: string, key: string) {
  const { steps } = handle.resolve({ situation })
  const value = deriveState(pkiScenario.actors, steps, steps.length - 1).actorStates[actor]?.values[
    key
  ]
  return typeof value === 'object' ? value.rows : value
}

describe('pkiScenario', () => {
  it('すべての状況でシナリオが整合している', () => {
    expect(validateScenario(handle)).toEqual([])
  })

  it('標準（normal）では CSR から発行・検証・OCSP まで通り、秘密鍵はサーバーから出ない', () => {
    const resolved = handle.resolve({ situation: 'normal' })
    const labels = resolved.steps.flatMap((step) =>
      step.events.flatMap((event) =>
        event.kind === 'message'
          ? [`${event.message.from}→${event.message.to} ${event.message.label}`]
          : [],
      ),
    )

    expect(labels).toEqual([
      'server→ca CSR (PKCS #10)',
      'ca→server X.509 Certificate + Chain',
      'server→client Server Cert + Intermediate Cert',
      'client→responder OCSPRequest',
      'responder→client OCSPResponse (good)',
    ])

    expect(finalState('normal', 'client', 'verification')).toBe(
      'valid (trusted via Example Root CA)',
    )
    expect(finalState('normal', 'server', 'keys')).toEqual([
      ['server-cert-key (P-256)', 'private key on server'],
    ])
  })

  it('自己署名証明書（selfSigned）は CA を使わず、クライアントで拒否される', () => {
    expect(finalState('selfSigned', 'client', 'verification')).toBe(
      'rejected: unknown CA (self-signed)',
    )
    expect(finalState('selfSigned', 'ca', 'ledger')).toEqual([])
  })

  it('プライベート CA は信頼ストアに未登録なら拒否され、登録済みなら成功する', () => {
    expect(finalState('privateCa', 'client', 'verification')).toBe(
      'rejected: untrusted root (Corp Internal Root CA)',
    )
    expect(finalState('privateCaTrusted', 'client', 'verification')).toBe(
      'valid (trusted via Corp Internal Root CA)',
    )
  })

  it('失効した証明書は OCSP でも CRL でも拒否される', () => {
    expect(finalState('revokedOcsp', 'client', 'verification')).toBe(
      'rejected: certificate revoked (0x04a1b2c3)',
    )
    expect(finalState('revokedCrl', 'client', 'verification')).toBe(
      'rejected: 0x04a1b2c3 listed in CRL',
    )
  })
})

/**
 * CAA レコード（RFC 8659）で、CA がその名前の証明書を発行してよいかを決める
 */
export interface CaaRecord {
  readonly name: string
  readonly flags: number
  readonly tag: string
  readonly value: string
}

export interface CaaDecision {
  readonly allowed: boolean
  /** CAA を引いた名前（下から順に。見つかったところで止まる） */
  readonly lookups: readonly string[]
  /** レコードが見つかった名前（どこにもなければ null） */
  readonly foundAt: string | null
}

const KNOWN_TAGS = ['issue', 'issuewild', 'iodef']
/** Issuer Critical Flag（最上位のビット。RFC 8659 §4.1） */
const CRITICAL = 128
/** issuer-domain-name（RFC 8659 §4.2） */
const ISSUER_DOMAIN = /^[a-z0-9]+(?:-+[a-z0-9]+)*(?:\.[a-z0-9]+(?:-+[a-z0-9]+)*)*$/

/** issue の値の発行者の名前。空、または書式が違うときは null（だれにも許可しない。§4.2） */
function issuerDomain(value: string): string | null {
  const domain = (value.split(';')[0] ?? '').trim().toLowerCase()
  return ISSUER_DOMAIN.test(domain) ? domain : null
}

/** 名前の木を上へたどる（www.example.com → example.com → com。ルートは含めない） */
function climb(name: string): readonly string[] {
  const labels = name.split('.')
  return labels.map((_, i) => labels.slice(i).join('.'))
}

/** identifier（*.example.com でもよい）の証明書を、issuer が発行してよいか（RFC 8659 §3、§4） */
export function checkCaa(
  identifier: string,
  issuer: string,
  zone: readonly CaaRecord[],
): CaaDecision {
  const wildcard = identifier.startsWith('*.')
  const names = climb(wildcard ? identifier.slice(2) : identifier)
  const recordsAt = (name: string) => zone.filter((record) => record.name === name)
  const index = names.findIndex((name) => recordsAt(name).length > 0)
  const foundAt = names[index]
  if (foundAt === undefined) {
    return { allowed: true, lookups: names, foundAt: null }
  }
  const relevant = recordsAt(foundAt).map((record) => ({
    ...record,
    tag: record.tag.toLowerCase(),
  }))
  const issuewild = relevant.filter((record) => record.tag === 'issuewild')
  const issue = relevant.filter((record) => record.tag === 'issue')
  // issuewild はワイルドカードだけに効き、あれば issue より優先する（§4.3）
  const applicable = wildcard && issuewild.length > 0 ? issuewild : issue
  const unknownCritical = relevant.some(
    (record) => (record.flags & CRITICAL) !== 0 && !KNOWN_TAGS.includes(record.tag),
  )
  const permitted =
    applicable.length === 0 || applicable.some((record) => issuerDomain(record.value) === issuer)
  return {
    allowed: !unknownCritical && permitted,
    lookups: names.slice(0, index + 1),
    foundAt,
  }
}

/** レコードの値の表記（RFC 8659 §4.1.1） */
export const caaText = (record: CaaRecord): string =>
  `${String(record.flags)} ${record.tag} "${record.value}"`

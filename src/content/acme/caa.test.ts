// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { caaText, checkCaa, type CaaRecord } from './caa'

const record = (name: string, tag: string, value: string, flags = 0): CaaRecord => ({
  name,
  flags,
  tag,
  value,
})
const allowed = (identifier: string, issuer: string, zone: readonly CaaRecord[]) =>
  checkCaa(identifier, issuer, zone).allowed

describe('CAA（RFC 8659）', () => {
  it('どこにもなければ、どの CA も発行できる。ルートの手前まで引く（§3）', () => {
    expect(checkCaa('www.example.com', 'ca.example', [])).toEqual({
      allowed: true,
      lookups: ['www.example.com', 'example.com', 'com'],
      foundAt: null,
    })
  })

  it('見つかったところで止まり、それより上は見ない（§3）', () => {
    const zone = [
      record('b.c', 'issue', 'ca1.example.net'),
      record('c', 'issue', 'ca2.example.org'),
    ]
    expect(checkCaa('a.b.c', 'ca1.example.net', zone)).toEqual({
      allowed: true,
      lookups: ['a.b.c', 'b.c'],
      foundAt: 'b.c',
    })
    expect(allowed('a.b.c', 'ca2.example.org', zone)).toBe(false)
  })

  it('issue: 書かれた CA だけ。複数あればどれでもよい。引数は無視して名前を比べる（§4.2）', () => {
    const zone = [
      record('certs.example.com', 'issue', 'ca1.example.net; account=230123'),
      record('certs.example.com', 'issue', 'ca2.example.org'),
    ]
    expect(allowed('certs.example.com', 'ca1.example.net', zone)).toBe(true)
    expect(allowed('certs.example.com', 'ca2.example.org', zone)).toBe(true)
    expect(allowed('certs.example.com', 'ca3.example.net', zone)).toBe(false)
  })

  it('issue ";" と書式の誤りは、だれにも許可しない（§4.2）', () => {
    for (const value of [';', '', '%%%%%']) {
      const zone = [record('nocerts.example.com', 'issue', value)]
      expect(allowed('nocerts.example.com', 'ca1.example.net', zone), value).toBe(false)
    }
  })

  it('issuewild はワイルドカードだけに効き、issue より優先する（§4.3 の例）', () => {
    const wild = [
      record('wild.example.com', 'issue', 'ca1.example.net'),
      record('wild.example.com', 'issuewild', 'ca2.example.org'),
    ]
    expect(allowed('wild.example.com', 'ca1.example.net', wild)).toBe(true)
    expect(allowed('wild.example.com', 'ca2.example.org', wild)).toBe(false)
    expect(allowed('*.wild.example.com', 'ca1.example.net', wild)).toBe(false)
    expect(allowed('*.wild.example.com', 'ca2.example.org', wild)).toBe(true)
    // issuewild がなければ、issue がワイルドカードにも効く
    const wild2 = [record('wild2.example.com', 'issue', 'ca1.example.net')]
    expect(allowed('*.sub.wild2.example.com', 'ca1.example.net', wild2)).toBe(true)
    // issuewild だけなら、ワイルドカードでない名前は制限しない
    const wild3 = [record('wild3.example.com', 'issuewild', 'ca2.example.org')]
    expect(allowed('wild3.example.com', 'ca1.example.net', wild3)).toBe(true)
  })

  it('iodef だけなら制限しない。知らないタグに critical が付いていれば発行しない（§3、§4.1）', () => {
    const name = 'www.example.com'
    expect(
      allowed(name, 'ca.example', [record(name, 'iodef', 'mailto:security@example.com')]),
    ).toBe(true)
    const issue = record(name, 'issue', 'ca.example')
    expect(allowed(name, 'ca.example', [issue, record(name, 'tbs', 'Unknown')])).toBe(true)
    expect(allowed(name, 'ca.example', [issue, record(name, 'tbs', 'Unknown', 128)])).toBe(false)
  })

  it('表記（§4.1.1）', () => {
    expect(caaText(record('example.com', 'issue', 'ca.example'))).toBe('0 issue "ca.example"')
  })
})

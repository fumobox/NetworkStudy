// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  dns01Name,
  dns01TxtValue,
  http01Url,
  jwkThumbprint,
  keyAuthorization,
  type PublicJwk,
} from './keyAuthorization'

/** RFC 7638 §3.1 の例 */
const RSA_KEY: PublicJwk = {
  kty: 'RSA',
  n: '0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw',
  e: 'AQAB',
}
/** RFC 7517 付録 A.1 の P-256 の鍵 */
const EC_KEY: PublicJwk = {
  kty: 'EC',
  crv: 'P-256',
  x: 'MKBCTNIcKUSDii11ySs3526iDZ8AiTo7Tu6KPAqv7D4',
  y: '4Etl6SRW2YiLUrN5vfvVHuhp7x8PxltmWWlbbM4IFyM',
}

const webCryptoSha256 = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

describe('JWK サムプリント（RFC 7638）', () => {
  it('§3.1 の例と一致する', () => {
    expect(jwkThumbprint(RSA_KEY)).toBe('NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs')
  })

  it('EC の鍵は crv、kty、x、y の順の JSON から作る', async () => {
    expect(jwkThumbprint(EC_KEY)).toBe(
      await webCryptoSha256(`{"crv":"P-256","kty":"EC","x":"${EC_KEY.x}","y":"${EC_KEY.y}"}`),
    )
  })
})

describe('チャレンジの値（RFC 8555 §8）', () => {
  const token = 'evaGxfADs6pSRb2LAv9IZf17Dt3juxGJ-PCt92wr-oA'

  it('key authorization は、トークンとサムプリントを . でつなぐ', () => {
    expect(keyAuthorization(token, RSA_KEY)).toBe(
      `${token}.NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs`,
    )
  })

  it('鍵が違えば、同じトークンでも key authorization は違う', () => {
    expect(keyAuthorization(token, EC_KEY)).not.toBe(keyAuthorization(token, RSA_KEY))
  })

  it('dns-01 の TXT の値は、key authorization の SHA-256（base64url、43 文字）', async () => {
    const keyAuth = keyAuthorization(token, EC_KEY)
    expect(dns01TxtValue(keyAuth)).toBe(await webCryptoSha256(keyAuth))
    expect(dns01TxtValue(keyAuth)).toMatch(/^[\w-]{43}$/)
  })

  it('確かめる場所', () => {
    expect(http01Url('www.example.com', 'abc')).toBe(
      'http://www.example.com/.well-known/acme-challenge/abc',
    )
    expect(dns01Name('www.example.com')).toBe('_acme-challenge.www.example.com')
    expect(dns01Name('*.example.com')).toBe('_acme-challenge.example.com')
  })
})

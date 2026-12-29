/**
 * ACME のチャレンジに置く値（RFC 8555 §8.1、§8.3、§8.4）。アカウント鍵の JWK サムプリント（RFC 7638、SHA-256）から作る
 */
import { base64url, utf8 } from '../oauth/encoding'
import { sha256 } from '../oauth/sha256'

export interface EcPublicJwk {
  readonly kty: 'EC'
  readonly crv: string
  readonly x: string
  readonly y: string
}
export interface RsaPublicJwk {
  readonly kty: 'RSA'
  readonly n: string
  readonly e: string
}
export type PublicJwk = EcPublicJwk | RsaPublicJwk

/** 必須のメンバーだけを、名前の辞書順に、空白なしの JSON にする（RFC 7638 §3.2、§3.3） */
function canonicalJson(jwk: PublicJwk): string {
  return jwk.kty === 'EC'
    ? JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })
    : JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n })
}

export const jwkThumbprint = (jwk: PublicJwk): string => base64url(sha256(utf8(canonicalJson(jwk))))

/** keyAuthorization = token || '.' || base64url(Thumbprint(accountKey))（RFC 8555 §8.1） */
export const keyAuthorization = (token: string, accountKey: PublicJwk): string =>
  `${token}.${jwkThumbprint(accountKey)}`

/** http-01 のファイルの URL（RFC 8555 §8.3）。必ず http で、ポート 80 */
export const http01Url = (domain: string, token: string): string =>
  `http://${domain}/.well-known/acme-challenge/${token}`

/** dns-01 の TXT レコードの名前（RFC 8555 §8.4）。ワイルドカードは「*.」を外した名前で確かめる（§7.1.4） */
export const dns01Name = (identifier: string): string =>
  `_acme-challenge.${identifier.replace(/^\*\./, '')}`

/** dns-01 の TXT レコードの値: key authorization の SHA-256 を base64url にしたもの（RFC 8555 §8.4） */
export const dns01TxtValue = (keyAuth: string): string => base64url(sha256(utf8(keyAuth)))

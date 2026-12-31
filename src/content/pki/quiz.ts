import type { Quiz } from '@/components/features/quiz/types'

/** PKI と X.509 証明書の理解度クイズ（根拠は scenario.ts の RFC 5280・RFC 2986・RFC 6960・RFC 9525） */
export const pkiQuiz: Quiz = {
  id: 'pki',
  questions: [
    {
      id: 'csr-signature',
      prompt: {
        en: 'Why does a PKCS #10 CSR include a signature made with the applicant’s private key?',
        ja: 'PKCS #10 の CSR に、申請者の秘密鍵による署名が入るのはなぜですか？',
      },
      choices: [
        {
          id: 'domain',
          text: {
            en: 'To prove to the CA that the applicant controls the domain name',
            ja: 'そのドメイン名を申請者が管理していることを CA に示すためです',
          },
        },
        {
          id: 'pop',
          text: {
            en: 'To prove that the applicant actually holds the private key matching the public key in the CSR',
            ja: 'CSR に入れた公開鍵に対応する秘密鍵を、申請者が本当に持っていることを示すためです',
          },
        },
        {
          id: 'encrypt',
          text: {
            en: 'To encrypt the private key so only the CA can read it',
            ja: 'CA だけが秘密鍵を読めるように暗号化するためです',
          },
        },
      ],
      answerId: 'pop',
      explanation: {
        en: 'The signature in a CSR is proof of possession (RFC 2986): it shows you hold the matching private key, without ever sending the private key. Domain control is proved separately (for example via ACME).',
        ja: 'CSR の署名は「秘密鍵を実際に持っていること」の証明（RFC 2986）であり、秘密鍵そのものは送りません。ドメインの管理確認は ACME のチャレンジなど別の手順で行います。',
      },
    },
    {
      id: 'private-ca-trust',
      prompt: {
        en: 'A company runs its own private CA and issues a certificate for an internal server. What must happen for an employee’s browser to accept it without a warning?',
        ja: '社内専用のプライベート CA で発行した証明書を、社員のブラウザーが警告なしで信頼するには何が必要ですか？',
      },
      choices: [
        {
          id: 'install-root',
          text: {
            en: 'The private root CA certificate must be installed in the device or browser trust store',
            ja: 'プライベート CA のルート証明書を、端末またはブラウザーの信頼ストアに登録しておきます',
          },
        },
        {
          id: 'crl-only',
          text: {
            en: 'Only publishing an OCSP responder or CRL on the internal network',
            ja: '社内ネットワークに OCSP レスポンダーか CRL を置くだけでよいです',
          },
        },
        {
          id: 'self-sign',
          text: {
            en: 'Setting Issuer equal to Subject on the server certificate',
            ja: 'サーバー証明書の Issuer と Subject を同じ値にしておきます',
          },
        },
      ],
      answerId: 'install-root',
      explanation: {
        en: 'A browser only trusts a certificate chain that ends at a root CA in its trust store. A private root CA is not pre-installed, so an administrator distributes and installs it on managed devices.',
        ja: 'ブラウザーは、信頼ストアに入っているルート CA までたどれる証明書チェーンだけを信頼します。プライベート CA のルートは最初から入っていないため、管理者が端末に配布して登録します。',
      },
    },
    {
      id: 'ocsp-vs-crl',
      prompt: {
        en: 'How does OCSP differ from a CRL when checking whether a certificate was revoked?',
        ja: '証明書の失効を確かめるとき、OCSP は CRL とどう違いますか？',
      },
      choices: [
        {
          id: 'crl-no-sig',
          text: {
            en: 'A CRL is unsigned plain text, whereas OCSP responses are signed',
            ja: 'CRL は署名のない平文で、OCSP の応答だけに署名があります',
          },
        },
        {
          id: 'ocsp-replaces-chain',
          text: {
            en: 'OCSP checks replace verifying the certificate’s signature chain',
            ja: 'OCSP で確かめれば、証明書の署名チェーンの検証は不要になります',
          },
        },
        {
          id: 'per-cert-query',
          text: {
            en: 'A CRL is a full signed list of revoked serial numbers to download, while OCSP queries the status of one certificate',
            ja: 'CRL は失効したシリアル番号の一覧をダウンロードするしくみで、OCSP は特定の 1 枚の証明書の状態を問い合わせます',
          },
        },
      ],
      answerId: 'per-cert-query',
      explanation: {
        en: 'Both CRLs (RFC 5280) and OCSP responses (RFC 6960) are signed by the CA. A CRL distributes the whole list of revoked serials, whereas OCSP lets a client ask about a single certificate.',
        ja: 'CRL（RFC 5280）も OCSP 応答（RFC 6960）も CA の署名が付きます。CRL は失効済みシリアル番号の一覧全体を配るのに対し、OCSP は 1 枚の証明書の状態を個別に尋ねます。',
      },
    },
    {
      id: 'self-signed-limit',
      prompt: {
        en: 'Why does a browser show a warning for a self-signed certificate on a public website?',
        ja: '公開サイトの自己署名証明書に対して、ブラウザーが警告を出すのはなぜですか？',
      },
      choices: [
        {
          id: 'no-encryption',
          text: {
            en: 'Self-signed certificates cannot encrypt TLS traffic',
            ja: '自己署名証明書では TLS の通信を暗号化できないからです',
          },
        },
        {
          id: 'no-third-party',
          text: {
            en: 'Anyone can generate a self-signed certificate for any domain name, so there is no trusted CA vouching for it',
            ja: '誰でも任意のドメイン名で自己署名証明書を作れるため、信頼できる第三者（CA）の裏付けがないからです',
          },
        },
        {
          id: 'expired',
          text: {
            en: 'Self-signed certificates always have an expired validity period',
            ja: '自己署名証明書は有効期限が常に切れているからです',
          },
        },
      ],
      answerId: 'no-third-party',
      explanation: {
        en: 'Encryption works mathematically with any key pair, including self-signed ones. What is missing is authentication: no root CA in the trust store vouches that the key belongs to that domain.',
        ja: '暗号化自体はどの鍵ペアでもできますが、「その鍵が本当にそのドメインのものか」を保証する信頼ストアの CA がないため、中間者攻撃と区別できません。',
      },
    },
  ],
}

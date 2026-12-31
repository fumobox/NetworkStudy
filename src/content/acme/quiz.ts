import type { Quiz } from '@/components/features/quiz/types'

/** ACME による証明書の発行の理解度クイズ（根拠は scenario.ts の RFC 8555・RFC 8659・Baseline Requirements などの参照と同じ） */
export const acmeQuiz: Quiz = {
  id: 'acme',
  questions: [
    {
      id: 'private-key',
      prompt: {
        en: 'What does the CA learn about the private key of the certificate?',
        ja: 'CA は、証明書の秘密鍵について何を知りますか？',
      },
      choices: [
        {
          id: 'receives',
          text: {
            en: 'It receives the key in the CSR and sends it back with the certificate',
            ja: 'CSR で秘密鍵を受け取り、証明書と一緒に送り返します',
          },
        },
        {
          id: 'never',
          text: {
            en: 'It never sees the key. The CSR has the public key and a signature made with the private one',
            ja: '見ることはありません。CSR に入るのは、公開鍵と、秘密鍵で付けた署名です',
          },
        },
        {
          id: 'account',
          text: {
            en: 'It already has the key, because it is the account key',
            ja: 'アカウント鍵と同じものなので、もう持っています',
          },
        },
      ],
      answerId: 'never',
      explanation: {
        en: 'The server makes the key pair and keeps the private half. The signature in the CSR shows that it holds the key. The account key is a separate pair: it only signs ACME requests, and RFC 8555 forbids putting it in a certificate.',
        ja: '鍵のペアはサーバーが作り、秘密鍵は手元に残します。CSR の署名が、鍵を持っていることを示します。アカウント鍵は別のペアで、ACME の要求に署名するだけです。RFC 8555 は、証明書に入れることを禁じています。',
      },
    },
    {
      id: 'dv-meaning',
      prompt: {
        en: 'A site you have never heard of has a valid certificate issued through ACME. What did the CA check?',
        ja: '聞いたことのないサイトに、ACME で発行された有効な証明書があります。CA は何を確かめましたか？',
      },
      choices: [
        {
          id: 'control',
          text: {
            en: 'That whoever asked controls the domain name',
            ja: '頼んだ人が、そのドメイン名を管理していること',
          },
        },
        {
          id: 'company',
          text: {
            en: 'That the site belongs to a registered company',
            ja: 'サイトが、登記された会社のものであること',
          },
        },
        {
          id: 'safe',
          text: {
            en: 'That the site is honest and free of malware',
            ja: 'サイトが誠実で、マルウェアがないこと',
          },
        },
      ],
      answerId: 'control',
      explanation: {
        en: 'Domain validation answers one question: does this account control this name? A phishing site on its own look-alike domain passes as easily as anyone else. The certificate tells you that you reached that name, not that its owner deserves your trust.',
        ja: 'ドメインの検証が答えるのは「このアカウントは、この名前を管理しているか」だけです。似た名前のドメインを自分で取ったフィッシングサイトも、同じように合格します。証明書でわかるのは、その名前のサーバーにつながったことだけです。持ち主を信頼してよいかはわかりません。',
      },
    },
    {
      id: 'port-80',
      prompt: {
        en: 'A site serves only HTTPS, and its firewall drops port 80. Its http-01 orders fail. What fixes it?',
        ja: 'HTTPS だけのサイトで、ファイアウォールがポート 80 を捨てています。http-01 の注文が失敗します。どうすれば直りますか？',
      },
      choices: [
        {
          id: 'https',
          text: {
            en: 'Ask the CA to fetch the file from port 443 instead',
            ja: '代わりにポート 443 からファイルを取ってもらうよう、CA に頼みます',
          },
        },
        {
          id: 'csr',
          text: {
            en: 'Send the CSR before the challenge',
            ja: 'チャレンジの前に CSR を送ります',
          },
        },
        {
          id: 'open-or-dns',
          text: {
            en: 'Open port 80, or use dns-01, and place a new order',
            ja: 'ポート 80 を開けるか dns-01 を使い、注文をやり直します',
          },
        },
      ],
      answerId: 'open-or-dns',
      explanation: {
        en: 'The first http-01 request must go to port 80 (RFC 8555 §8.3). The CA may follow a redirect to HTTPS from there, so a server that only redirects is fine, but a closed port is not. dns-01 needs no connection to the server at all. An invalid order cannot be revived.',
        ja: 'http-01 の最初の要求は、必ずポート 80 に送ります（RFC 8555 §8.3）。そこから HTTPS へのリダイレクトは CA がたどってよいので、リダイレクトするだけのサーバーならよいのですが、閉じたポートではだめです。dns-01 なら、サーバーへの接続は要りません。invalid になった注文は、元に戻せません。',
      },
    },
    {
      id: 'stolen-token',
      prompt: {
        en: 'An attacker orders a certificate for your domain. Your server happens to publish the same token, joined with your own account key’s thumbprint. Does the attacker’s order pass?',
        ja: '攻撃者が、あなたのドメインの証明書を注文しました。あなたのサーバーは、たまたま同じトークンを、自分のアカウント鍵のサムプリントとつないで公開しています。攻撃者の注文は通りますか？',
      },
      choices: [
        {
          id: 'yes',
          text: {
            en: 'Yes: the token is what the CA looks for',
            ja: '通ります。CA が探しているのはトークンだからです',
          },
        },
        {
          id: 'no',
          text: {
            en: 'No: the CA expects the thumbprint of the attacker’s key, and finds yours',
            ja: '通りません。CA が期待するのは攻撃者の鍵のサムプリントで、見つかるのはあなたのものです',
          },
        },
        {
          id: 'caa',
          text: {
            en: 'Only if the domain has no CAA record',
            ja: 'ドメインに CAA レコードがないときだけ通ります',
          },
        },
      ],
      answerId: 'no',
      explanation: {
        en: 'The key authorization is token.thumbprint, and the CA computes the expected value from the key of the account that placed the order. That binds the answer to one account. CAA limits which CA may issue. It does not tell accounts at the same CA apart, unless the record also names an account (accounturi, RFC 8657).',
        ja: 'key authorization は token.thumbprint で、CA は注文したアカウントの鍵から、期待する値を計算します。だから答えは 1 つのアカウントに結びつきます。CAA が絞るのは、どの CA が発行してよいかです。同じ CA の中のアカウントは区別しません（レコードにアカウントも書けば別です。accounturi、RFC 8657）。',
      },
    },
  ],
}

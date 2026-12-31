import type { Quiz } from '@/components/features/quiz/types'

/** メールの送信ドメイン認証の理解度クイズ（根拠は scenario.ts の RFC 7208・RFC 6376・RFC 9989 などの参照と同じ） */
export const mailAuthQuiz: Quiz = {
  id: 'mail-auth',
  questions: [
    {
      id: 'spf-identity',
      prompt: {
        en: 'Which domain does SPF check?',
        ja: 'SPF が確かめるのは、どのドメインですか？',
      },
      choices: [
        {
          id: 'from',
          text: {
            en: 'The domain in the From: line the reader sees',
            ja: '読む人が見る From: の行のドメイン',
          },
        },
        {
          id: 'mail-from',
          text: {
            en: 'The domain of the envelope sender (MAIL FROM), against the connecting IP address',
            ja: 'エンベロープの送信者（MAIL FROM）のドメインを、接続元の IP アドレスに照らして確かめます',
          },
        },
        {
          id: 'reply-to',
          text: { en: 'The domain in Reply-To:', ja: 'Reply-To: のドメイン' },
        },
      ],
      answerId: 'mail-from',
      explanation: {
        en: 'SPF looks up the SPF record of the MAIL FROM domain (and can also check the HELO name) and asks whether the connecting address is listed. It never looks at From:, which is why DMARC adds the alignment check.',
        ja: 'SPF は MAIL FROM のドメインの SPF のレコードを引き（HELO の名前も確かめられます）、接続元のアドレスが載っているかを問います。From: は見ません。だから DMARC がアライメントの確認を加えます。',
      },
    },
    {
      id: 'dkim-key',
      prompt: {
        en: 'A message is signed with d=example.com; s=s1. Where does the receiver find the public key?',
        ja: 'メッセージは d=example.com; s=s1 で署名されています。受信サーバーは公開鍵をどこで見つけますか？',
      },
      choices: [
        {
          id: 'domainkey',
          text: {
            en: 'In the TXT record at s1._domainkey.example.com',
            ja: 's1._domainkey.example.com の TXT レコード',
          },
        },
        {
          id: 'dmarc',
          text: {
            en: 'In the TXT record at _dmarc.example.com',
            ja: '_dmarc.example.com の TXT レコード',
          },
        },
        {
          id: 'mx',
          text: { en: 'In the MX record of example.com', ja: 'example.com の MX レコード' },
        },
      ],
      answerId: 'domainkey',
      explanation: {
        en: 'The key’s name is the selector, then _domainkey, then the signing domain from d=. Selectors let a domain publish several keys and rotate them.',
        ja: '鍵の名前は、セレクター、_domainkey、d= の署名したドメインの順につなげたものです。セレクターがあるので、ドメインは複数の鍵を公開し、入れ替えられます。',
      },
    },
    {
      id: 'forwarding',
      prompt: {
        en: 'A server forwards a message without changing it or its envelope sender. The sender’s SPF record ends in -all. What happens at the final receiver?',
        ja: 'サーバーが、メッセージもエンベロープの送信者も変えずに転送しました。送信元の SPF のレコードは -all で終わります。最終的な受信サーバーではどうなりますか？',
      },
      choices: [
        {
          id: 'dkim-fails',
          text: { en: 'DKIM fails, SPF passes', ja: 'DKIM は fail、SPF は pass になります' },
        },
        { id: 'both-fail', text: { en: 'Both fail', ja: 'どちらも fail になります' } },
        {
          id: 'spf-fails',
          text: {
            en: 'SPF fails, because the forwarder is not in the sender’s record; DKIM still passes',
            ja: '転送サーバーが送信元のレコードに載っていないので SPF は fail になり、DKIM は pass のままです',
          },
        },
      ],
      answerId: 'spf-fails',
      explanation: {
        en: 'SPF is about the connecting server, and that is now the forwarder. DKIM is about the message itself, which did not change. With an aligned DKIM pass, DMARC still passes.',
        ja: 'SPF は接続してきたサーバーについての確認で、それは今や転送サーバーです。DKIM はメッセージそのものについての確認で、メッセージは変わっていません。アラインした DKIM の pass があるので、DMARC も pass します。',
      },
    },
    {
      id: 'alignment',
      prompt: {
        en: 'SPF passed for list-bounces@example.org, the From: is alice@example.com, and DKIM failed. What is the DMARC result for example.com?',
        ja: 'SPF は list-bounces@example.org で pass、From: は alice@example.com、DKIM は fail でした。example.com の DMARC の結果はどうなりますか？',
      },
      choices: [
        {
          id: 'pass',
          text: { en: 'pass, because SPF passed', ja: 'SPF が pass したので pass になります' },
        },
        {
          id: 'fail',
          text: {
            en: 'fail: the passing identifier is not aligned with the From domain',
            ja: 'fail です。pass した識別子が From のドメインとアラインしていません',
          },
        },
        {
          id: 'none',
          text: {
            en: 'pass if the policy is p=none',
            ja: 'ポリシーが p=none なら pass になります',
          },
        },
      ],
      answerId: 'fail',
      explanation: {
        en: 'DMARC needs an SPF or DKIM pass for a domain aligned with the From domain. example.org has nothing to do with example.com, so its SPF pass counts for nothing. The policy (p=) only says what to do after the result is fail; it does not change the result.',
        ja: 'DMARC には、From のドメインとアラインしたドメインでの SPF か DKIM の pass が必要です。example.org は example.com と関係がないので、その SPF の pass は何の役にも立ちません。ポリシー（p=）は、結果が fail になった後どうするかを決めるだけで、結果は変えません。',
      },
    },
  ],
}

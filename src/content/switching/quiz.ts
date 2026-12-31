import type { Quiz } from '@/components/features/quiz/types'

/** スイッチの理解度クイズ（根拠: IEEE Std 802.1Q-2022 clause 8.6、8.7、8.8.3、RFC 4188） */
export const switchingQuiz: Quiz = {
  id: 'switching',
  questions: [
    {
      id: 'learn',
      prompt: {
        en: 'A frame from 00:00:5e:00:53:0a to 00:00:5e:00:53:01 enters a switch on port 1. What does the switch add to its MAC address table?',
        ja: '00:00:5e:00:53:0a から 00:00:5e:00:53:01 へのフレームが、スイッチのポート 1 に入りました。スイッチが MAC アドレステーブルに加えるのはどれですか？',
      },
      choices: [
        {
          id: 'src',
          text: {
            en: '00:00:5e:00:53:0a is behind port 1',
            ja: '00:00:5e:00:53:0a はポート 1 の先にある',
          },
        },
        {
          id: 'dst',
          text: {
            en: '00:00:5e:00:53:01 is behind port 1',
            ja: '00:00:5e:00:53:01 はポート 1 の先にある',
          },
        },
        {
          id: 'both',
          text: {
            en: 'Both addresses are behind port 1',
            ja: '両方のアドレスがポート 1 の先にある',
          },
        },
      ],
      answerId: 'src',
      explanation: {
        en: 'A switch learns only from the source address: the sender is certainly behind the port the frame came in on. Where the destination is, the frame does not tell.',
        ja: 'スイッチが学習するのは送信元のアドレスだけです。送った機器は、フレームが入ってきたポートの先に必ずいます。宛先がどこにいるかは、フレームからはわかりません。',
      },
    },
    {
      id: 'unknown',
      prompt: {
        en: 'The destination MAC address of a frame is not in the table. What does the switch do?',
        ja: 'フレームの宛先の MAC アドレスが表にありません。スイッチはどうしますか？',
      },
      choices: [
        { id: 'drop', text: { en: 'It drops the frame', ja: 'フレームを捨てます' } },
        {
          id: 'arp',
          text: {
            en: 'It sends an ARP request to find the destination',
            ja: '宛先を探すため ARP の要求を送ります',
          },
        },
        {
          id: 'flood',
          text: {
            en: 'It sends the frame out of every port except the one it came in on',
            ja: '入ってきたポート以外のすべてのポートにフレームを送ります',
          },
        },
      ],
      answerId: 'flood',
      explanation: {
        en: 'This is flooding. The right device receives the frame and the others drop it. When the destination answers, the switch learns its port from the answer’s source address. A switch does not use ARP to find the destination.',
        ja: 'これがフラッディングです。正しい機器はフレームを受け取り、ほかの機器は捨てます。宛先が答えれば、スイッチはその答えの送信元のアドレスからポートを学習します。スイッチは宛先を探すのに ARP を使いません。',
      },
    },
    {
      id: 'broadcast',
      prompt: {
        en: 'The switch knows the ports of all devices. Where does it send a frame to ff:ff:ff:ff:ff:ff?',
        ja: 'スイッチはすべての機器のポートを知っています。ff:ff:ff:ff:ff:ff 宛てのフレームはどこに送りますか？',
      },
      choices: [
        {
          id: 'all',
          text: {
            en: 'Every port except the one it came in on',
            ja: '入ってきたポート以外のすべてのポート',
          },
        },
        {
          id: 'none',
          text: {
            en: 'Nowhere: nobody has that address',
            ja: 'どこにも送りません（そのアドレスの機器はいないため）',
          },
        },
        {
          id: 'router',
          text: { en: 'Only the port of the router', ja: 'ルーターのポートだけ' },
        },
      ],
      answerId: 'all',
      explanation: {
        en: 'ff:ff:ff:ff:ff:ff is the broadcast address: the frame is meant for every device, so the switch always floods it, whatever its table says. This is how ARP requests reach everyone.',
        ja: 'ff:ff:ff:ff:ff:ff はブロードキャストのアドレスで、すべての機器に宛てたものです。スイッチは表の内容に関係なく、いつも入ってきたポート以外の全ポートに流します。ARP の要求がみんなに届くのはこのためです。',
      },
    },
    {
      id: 'ageing',
      prompt: {
        en: 'Why does a switch remove entries that have not been used for a while (ageing)?',
        ja: 'スイッチが、しばらく使われない行を消す（エージング）のはなぜですか？',
      },
      choices: [
        {
          id: 'move',
          text: {
            en: 'So that a device that moved to another port is not sent frames on its old port forever',
            ja: '別のポートに移った機器に、古いポートでフレームを送り続けないように',
          },
        },
        {
          id: 'lease',
          text: {
            en: 'Because entries expire like a DHCP lease and each device has to renew its own',
            ja: 'DHCP のリースのように期限があり、機器が自分の行を更新する必要があるから',
          },
        },
        {
          id: 'speed',
          text: { en: 'To make frames travel faster', ja: 'フレームを速く届けるため' },
        },
      ],
      answerId: 'move',
      explanation: {
        en: 'After an entry ages out (300 seconds by default), frames to that device are flooded again, so they reach it wherever it is now, and the switch learns its new port when it sends. It also keeps the table from filling up.',
        ja: '行が消える（既定では 300 秒）と、その機器宛てのフレームはまた流されるので、今どこにいても届き、その機器が送ったときに新しいポートを学習します。表がいっぱいになるのも防ぎます。',
      },
    },
  ],
}

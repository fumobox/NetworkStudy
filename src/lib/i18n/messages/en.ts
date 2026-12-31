import type { DeepReadonly } from '@/types/utility'

/**
 * UI 文言の辞書（英語）。この辞書を正とし、型 `Messages` はここから導出する。
 * 値は文字列、または引数に型を付けた関数で持つ。
 * `as const` を付けると値がリテラル型になり他言語の辞書が代入できなくなるため、付けない。
 * 代わりに `Messages` を DeepReadonly にして、辞書の書き換えを型で禁止する。
 */
export const en = {
  common: {
    siteName: 'NetworkStudy',
    tagline: 'Learn how network protocols work, one packet at a time.',
    pageTitle: (p: { page: string; site: string }) => `${p.page} | ${p.site}`,
  },
  nav: {
    home: 'Home',
    themes: 'Themes',
    menu: 'Menu',
    close: 'Close',
  },
  colorScheme: {
    system: 'System',
    light: 'Light',
    dark: 'Dark',
    toggle: (p: { current: string; next: string }) =>
      `Color theme: ${p.current}. Switch to ${p.next}`,
  },
  language: {
    label: 'Language',
  },
  layout: {
    skipToContent: 'Skip to content',
    loadErrorTitle: 'This page could not be loaded',
    loadErrorDescription:
      'The site may have been updated since you opened it, or the connection was interrupted. Reloading usually fixes it.',
    reload: 'Reload the page',
  },
  footer: {
    license: 'MIT License',
    source: 'Source code',
  },
  stepper: {
    counter: (p: { current: number; total: number }) =>
      `Step ${String(p.current)} of ${String(p.total)}`,
    prev: 'Back',
    next: 'Next',
    play: 'Play',
    pause: 'Pause',
    reset: 'Back to start',
    controls: 'Playback controls',
    position: 'Step',
    speed: 'Playback speed',
    speedValue: (p: { speed: number }) => `${String(p.speed)}×`,
    keyboardHint: 'Keyboard: ← → to move, Space to play or pause',
  },
  diagram: {
    label: 'Sequence diagram',
    empty: 'No messages have been sent yet.',
    status: {
      delivered: 'delivered',
      lost: 'lost',
      rejected: 'rejected',
    },
    message: (p: {
      label: string
      from: string
      to: string
      status: string
      retransmission: boolean
      encrypted: boolean
    }) =>
      `${p.label}, from ${p.from} to ${p.to}, ${p.status}${p.retransmission ? ', retransmission' : ''}${p.encrypted ? ', encrypted' : ''}`,
    timer: (p: { name: string; duration: string }) => `${p.name} (${p.duration})`,
    timerLabel: (p: { actor: string; name: string; duration: string }) =>
      `${p.actor}: ${p.name} timer expired after ${p.duration}`,
    elapsed: (p: { time: string }) => `t = ${p.time}`,
  },
  options: {
    title: 'What if…',
  },
  inspector: {
    title: 'Packet details',
    empty: 'No message to show yet.',
    route: (p: { from: string; to: string }) => `${p.from} → ${p.to}`,
    highlighted: 'Key field in this step',
    layers: 'Fields by protocol layer',
    layerHighlighted: 'Contains a key field in this step',
    retransmitOf: (p: { label: string }) => `Retransmission of ${p.label}`,
    encrypted:
      'In reality this message is encrypted. Its contents are shown here for learning purposes.',
  },
  actorState: {
    title: 'State of each participant',
    changed: 'Changed in this step',
    added: 'Added in this step',
    emptyTable: 'Empty',
  },
  quiz: {
    title: 'Check your understanding',
    question: (p: { n: number; total: number }) => `Question ${String(p.n)} of ${String(p.total)}`,
    correct: 'Correct!',
    incorrect: 'Not quite.',
    answerIs: (p: { answer: string }) => `The answer is: ${p.answer}`,
    // 選択肢の文言に続けて読み上げるので、区切りを含める
    yourAnswer: ' — your answer',
    correctAnswer: ' — correct answer',
    score: (p: { correct: number; total: number }) =>
      `${String(p.correct)} of ${String(p.total)} correct`,
    reset: 'Try again',
    retryIncorrect: (p: { count: number }) =>
      p.count === 1
        ? 'Retry the question you missed'
        : `Retry the ${String(p.count)} questions you missed`,
  },
  home: {
    orderTitle: 'Where to start',
    orderLead:
      'Start with the basics, see how your PC gets on the network and what happens inside the LAN, then follow a web page on its way to your browser. Then look at TCP in more depth, look at the HTTP features you meet as a web developer, and finish with network security.',
    howToTitle: 'How to use this site',
    howTo: [
      'Read the short overview at the top of each theme.',
      'Step through the diagram with the buttons or the ← → keys, and select a message to see its fields.',
      'Try the “What if…” options to see what happens when something goes wrong.',
      'Check your understanding with the quiz at the end.',
    ],
    notStarted: 'Quiz not taken yet',
    overallTitle: 'Your progress',
    overall: (p: { finished: number; themes: number; correct: number; questions: number }) =>
      `Quizzes completed in ${String(p.finished)} of ${String(p.themes)} themes. Correct answers: ${String(p.correct)} of ${String(p.questions)}.`,
    progress: (p: { correct: number; total: number }) =>
      `Quiz: ${String(p.correct)} of ${String(p.total)} correct`,
  },
  paths: {
    title: 'Learning paths',
    lead: 'Not sure where to start? Pick the path that matches your work. Each one puts the themes in the order to read them.',
    pageTitle: (p: { path: string }) => `Learning path: ${p.path}`,
    themesTitle: 'Themes in this path',
    themeCount: (p: { count: number }) => `${String(p.count)} themes`,
    progressTitle: 'Your progress on this path',
    progress: (p: { finished: number; themes: number }) =>
      `Quizzes completed in ${String(p.finished)} of ${String(p.themes)} themes`,
    start: 'Start with the first theme',
    continue: (p: { title: string }) => `Continue with: ${p.title}`,
  },
  pathNav: {
    label: (p: { path: string }) => `Learning path: ${p.path}`,
    // 「Step n of m」はステップ実行の表示と紛れる（e2e もその文言で探す）ので使わない
    position: (p: { current: number; total: number }) =>
      `Theme ${String(p.current)} of ${String(p.total)}`,
    previous: 'Previous theme',
    next: 'Next theme',
    // 複数の道筋の行の中の短いリンク（1 つの道筋のときはカードで「Previous theme」と名前を分けて出す）
    previousTo: (p: { title: string }) => `Previous: ${p.title}`,
    nextTo: (p: { title: string }) => `Next: ${p.title}`,
    finished: 'This is the last theme in this path.',
    backToPath: 'All themes in this path',
    showAll: 'Show all themes in this path',
    inPathsTitle: 'Learning paths with this theme',
  },
  categories: {
    basics: {
      title: 'Network basics',
      lead: 'How the work of sending data is split into layers, how IPv4 addresses are divided into networks, and how IPv6 addresses are written.',
    },
    ip: {
      title: 'Getting on the network',
      lead: 'How your PC gets an address (DHCP), finds its neighbors (ARP), tests the path (ICMP), learns how big a packet can be (path MTU), shares one public address (NAT), how two PCs behind NATs still reach each other (STUN, TURN and ICE), how a router picks the next hop, and how networks exchange routes with BGP, so that one anycast address can be served from many places.',
    },
    lan: {
      title: 'Inside the LAN',
      lead: 'What a switch does with each frame, how VLANs split one switch into separate networks, how containers on one host share a virtual LAN and the host’s address, how VXLAN stretches a LAN across hosts over an IP network, how a device joins a Wi-Fi network and shares the air, and how IPv6 hosts find their neighbors and configure their own addresses.',
    },
    web: {
      title: 'How a web page reaches you',
      lead: 'The browser looks up the server’s address (DNS), opens a connection (TCP), secures it (TLS), and then gets the page (HTTPS).',
    },
    tcp: {
      title: 'More about TCP',
      lead: 'How a connection is closed, how TCP avoids overloading the network and the receiver, and how it recovers lost segments.',
    },
    http: {
      title: 'HTTP for web developers',
      lead: 'Things you meet as soon as you build for the web: how the browser caches responses and checks whether they are still valid, why the browser may not let a page read a response from another origin, how HTTP/2 and HTTP/3 (QUIC) make one connection fast, how WebSocket keeps one connection open for messages in both directions, how Server-Sent Events stream updates over one long HTTP response, what a reverse proxy or load balancer does in front of the servers, and how “Log in with …” gives a client a limited token with OAuth 2.0 and OpenID Connect.',
    },
    security: {
      title: 'Network security',
      lead: 'How one forged ARP reply puts an attacker in the middle of a LAN and how switches stop it, how a firewall remembers the connections you opened and keeps out everything else, how WireGuard connects a laptop to an office network with public keys, how DNSSEC lets a resolver prove that a DNS answer is genuine, how a CA makes sure you control a domain before it issues a certificate (ACME), how PKI manages X.509 trust chains, private CAs and revocation (OCSP and CRLs), how mail servers tell forged mail from real mail with SPF, DKIM and DMARC, how HSTS keeps an attacker on public Wi-Fi from stripping https, and how SameSite cookies and CSRF tokens stop requests that other sites start from acting in your name.',
    },
  },
  theme: {
    difficulty: {
      beginner: 'Beginner',
      intermediate: 'Intermediate',
    },
    minutes: (p: { minutes: number }) => `About ${String(p.minutes)} min`,
    player: 'Interactive walkthrough',
    overview: 'Overview',
    loading: 'Loading…',
  },
  notFound: {
    title: 'Page not found',
    description: 'The page you are looking for does not exist.',
    backHome: 'Back to home',
  },
}

export type Messages = DeepReadonly<typeof en>

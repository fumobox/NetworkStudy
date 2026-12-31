import { arpQuiz } from './arp/quiz'
import { corsQuiz } from './cors/quiz'
import { csrfQuiz } from './csrf/quiz'
import { dhcpQuiz } from './dhcp/quiz'
import { dnsResolutionQuiz } from './dns-resolution/quiz'
import { acmeQuiz } from './acme/quiz'
import { pkiQuiz } from './pki/quiz'
import { dnssecQuiz } from './dnssec/quiz'
import { arpSpoofingQuiz } from './arp-spoofing/quiz'
import { firewallQuiz } from './firewall/quiz'
import { wireguardQuiz } from './wireguard/quiz'
import { hstsQuiz } from './hsts/quiz'
import { httpCachingQuiz } from './http-caching/quiz'
import { http2Quiz } from './http2/quiz'
import { httpsOverviewQuiz } from './https-overview/quiz'
import { icmpQuiz } from './icmp/quiz'
import { ipv6AddressQuiz } from './ipv6-address/quiz'
import { ipv6NdQuiz } from './ipv6-nd/quiz'
import { mailAuthQuiz } from './mail-auth/quiz'
import { natQuiz } from './nat/quiz'
import { natTraversalQuiz } from './nat-traversal/quiz'
import { osiModelQuiz } from './osi-model/quiz'
import { pmtudQuiz } from './pmtud/quiz'
import { quicQuiz } from './quic/quiz'
import { oauthQuiz } from './oauth/quiz'
import { reverseProxyQuiz } from './reverse-proxy/quiz'
import { routeLookupQuiz } from './route-lookup/quiz'
import { bgpAnycastQuiz } from './bgp-anycast/quiz'
import { sseQuiz } from './server-sent-events/quiz'
import { subnetCalculatorQuiz } from './subnet-calculator/quiz'
import { switchingQuiz } from './switching/quiz'
import { tcpCloseQuiz } from './tcp-close/quiz'
import { tcpCongestionQuiz } from './tcp-congestion/quiz'
import { tcpFlowControlQuiz } from './tcp-flow-control/quiz'
import { tcpHandshakeQuiz } from './tcp-handshake/quiz'
import { tcpSackQuiz } from './tcp-sack/quiz'
import {
  ARP_META,
  CORS_META,
  CSRF_META,
  DHCP_META,
  DNS_RESOLUTION_META,
  ACME_META,
  PKI_META,
  DNSSEC_META,
  ARP_SPOOFING_META,
  FIREWALL_META,
  WIREGUARD_META,
  HSTS_META,
  HTTP_CACHING_META,
  HTTP2_META,
  HTTPS_OVERVIEW_META,
  ICMP_META,
  IPV6_ADDRESS_META,
  IPV6_ND_META,
  MAIL_AUTH_META,
  NAT_META,
  NAT_TRAVERSAL_META,
  OSI_MODEL_META,
  PMTUD_META,
  QUIC_META,
  REVERSE_PROXY_META,
  OAUTH_META,
  ROUTE_LOOKUP_META,
  BGP_ANYCAST_META,
  SERVER_SENT_EVENTS_META,
  SUBNET_CALCULATOR_META,
  SWITCHING_META,
  TCP_CLOSE_META,
  TCP_CONGESTION_META,
  TCP_FLOW_CONTROL_META,
  TCP_HANDSHAKE_META,
  TCP_SACK_META,
  TLS_HANDSHAKE_META,
  VLAN_META,
  CONTAINER_NETWORKING_META,
  VXLAN_META,
  WEBSOCKET_META,
  WIFI_META,
} from './themeMeta'
import { tlsHandshakeQuiz } from './tls-handshake/quiz'
import { vlanQuiz } from './vlan/quiz'
import { containerNetworkingQuiz } from './container-networking/quiz'
import { vxlanQuiz } from './vxlan/quiz'
import { webSocketQuiz } from './websocket/quiz'
import { wifiQuiz } from './wifi/quiz'
import type { ThemeModule } from './types'

/**
 * メタ情報とクイズだけの軽い一覧（ホームでクイズの進捗を出すため）。
 * シナリオやパネルを含む registry を import すると、ホームの初回ロードにテーマのページが入ってしまう。
 * 並び順と内容が registry と一致することは registry.test.ts で確かめる
 */
export const THEME_QUIZZES: readonly Pick<ThemeModule, 'meta' | 'quiz'>[] = [
  { meta: OSI_MODEL_META, quiz: osiModelQuiz },
  { meta: SUBNET_CALCULATOR_META, quiz: subnetCalculatorQuiz },
  { meta: IPV6_ADDRESS_META, quiz: ipv6AddressQuiz },
  { meta: ARP_META, quiz: arpQuiz },
  { meta: DHCP_META, quiz: dhcpQuiz },
  { meta: ICMP_META, quiz: icmpQuiz },
  { meta: PMTUD_META, quiz: pmtudQuiz },
  { meta: NAT_META, quiz: natQuiz },
  { meta: NAT_TRAVERSAL_META, quiz: natTraversalQuiz },
  { meta: ROUTE_LOOKUP_META, quiz: routeLookupQuiz },
  { meta: BGP_ANYCAST_META, quiz: bgpAnycastQuiz },
  { meta: SWITCHING_META, quiz: switchingQuiz },
  { meta: VLAN_META, quiz: vlanQuiz },
  { meta: CONTAINER_NETWORKING_META, quiz: containerNetworkingQuiz },
  { meta: VXLAN_META, quiz: vxlanQuiz },
  { meta: WIFI_META, quiz: wifiQuiz },
  { meta: IPV6_ND_META, quiz: ipv6NdQuiz },
  { meta: DNS_RESOLUTION_META, quiz: dnsResolutionQuiz },
  { meta: TCP_HANDSHAKE_META, quiz: tcpHandshakeQuiz },
  { meta: TLS_HANDSHAKE_META, quiz: tlsHandshakeQuiz },
  { meta: HTTPS_OVERVIEW_META, quiz: httpsOverviewQuiz },
  { meta: TCP_CLOSE_META, quiz: tcpCloseQuiz },
  { meta: TCP_CONGESTION_META, quiz: tcpCongestionQuiz },
  { meta: TCP_FLOW_CONTROL_META, quiz: tcpFlowControlQuiz },
  { meta: TCP_SACK_META, quiz: tcpSackQuiz },
  { meta: HTTP_CACHING_META, quiz: httpCachingQuiz },
  { meta: CORS_META, quiz: corsQuiz },
  { meta: HTTP2_META, quiz: http2Quiz },
  { meta: QUIC_META, quiz: quicQuiz },
  { meta: WEBSOCKET_META, quiz: webSocketQuiz },
  { meta: SERVER_SENT_EVENTS_META, quiz: sseQuiz },
  { meta: REVERSE_PROXY_META, quiz: reverseProxyQuiz },
  { meta: OAUTH_META, quiz: oauthQuiz },
  { meta: ARP_SPOOFING_META, quiz: arpSpoofingQuiz },
  { meta: FIREWALL_META, quiz: firewallQuiz },
  { meta: WIREGUARD_META, quiz: wireguardQuiz },
  { meta: DNSSEC_META, quiz: dnssecQuiz },
  { meta: ACME_META, quiz: acmeQuiz },
  { meta: PKI_META, quiz: pkiQuiz },
  { meta: MAIL_AUTH_META, quiz: mailAuthQuiz },
  { meta: HSTS_META, quiz: hstsQuiz },
  { meta: CSRF_META, quiz: csrfQuiz },
]

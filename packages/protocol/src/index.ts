import type { RtcIncomingSignal, RtcSignalError } from './rtc';

import type { RtcConfig, RtcConfigError } from './rtc-config';

export * from './rtc';
export * from './rtc-config';

// Server -> Client messages

export interface ConnectionsMessage {
  type: 'connections';
  count: number;
}

export interface ChallengeMessage {
  type: 'challenge';
  nonce: string;
}

export interface AuthenticatedMessage {
  type: 'authenticated';
  peerId: string;
}

export interface ErrorMessage {
  type: 'error';
  message: 'chat_not_found' | 'expected_challenge_response' | 'auth_failed';
}

export interface IncomingChatMessage {
  type: 'message';
  name: string;
  text: string;
  ts: number;
}

export interface Peer {
  peerId: string;
  profile?: string;
}

export type PresenceMessage =
  | { type: 'peers_snapshot'; peers: Peer[] }
  | { type: 'peer_joined'; peer: Peer }
  | { type: 'peer_left'; peerId: string }
  | { type: 'peer_profile'; peerId: string; profile: string };

export type ServerMessage =
  | ChallengeMessage
  | AuthenticatedMessage
  | ErrorMessage
  | IncomingChatMessage
  | ConnectionsMessage
  | PresenceMessage
  | RtcIncomingSignal
  | RtcSignalError
  | RtcConfig
  | RtcConfigError;

export const RTC_SIGNAL_MAX_BYTES = 16_384;
export const RTC_SIGNAL_WINDOW_MS = 60_000;
export const RTC_ID_PATTERN = '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
export const RTC_PEER_ID_PATTERN = '^[A-Za-z0-9_-]{1,128}$';
export const RTC_CIPHERTEXT_PATTERN = '^(?:[0-9a-f]{2})+(?![\\s\\S])';

export type RtcSignal = {
  type: 'rtc_signal';
  version: 1;
  to: string;
  callId: string;
  messageId: string;
  iv: string;
  ciphertext: string;
};

export type RtcIncomingSignal = RtcSignal & { from: string };

export type RtcSignalError = {
  type: 'rtc_signal_error';
  messageId: string;
  reason: 'peer_unavailable' | 'rate_limited';
};

export type RtcPayload =
  | { type: 'invite'; expiresAt: number }
  | { type: 'accept' | 'cancel' | 'hangup' }
  | { type: 'reject'; reason?: 'busy' | 'microphone' }
  | { type: 'offer' | 'answer'; sdp: string }
  | { type: 'ice_candidate'; candidate: {
      candidate: string;
      sdpMid: string | null;
      sdpMLineIndex: number | null;
      usernameFragment: string | null;
    } | null };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function isRtcIncomingSignal(value: unknown): value is RtcIncomingSignal {
  if (!isObject(value) || value.type !== 'rtc_signal' || value.version !== 1) return false;

  const peerId = new RegExp(RTC_PEER_ID_PATTERN);
  const eventId = new RegExp(RTC_ID_PATTERN);
  return typeof value.from === 'string' && peerId.test(value.from) &&
    typeof value.to === 'string' && peerId.test(value.to) &&
    typeof value.callId === 'string' && eventId.test(value.callId) &&
    typeof value.messageId === 'string' && eventId.test(value.messageId) &&
    typeof value.iv === 'string' && /^[0-9a-f]{24}$/.test(value.iv) &&
    typeof value.ciphertext === 'string' && value.ciphertext.length >= 32 &&
    value.ciphertext.length <= RTC_SIGNAL_MAX_BYTES * 2 &&
    new RegExp(RTC_CIPHERTEXT_PATTERN).test(value.ciphertext);
}

export function isRtcPayload(value: unknown): value is RtcPayload {
  if (!isObject(value)) return false;

  switch (value.type) {
    case 'invite':
      return Number.isSafeInteger(value.expiresAt);
    case 'accept':
    case 'cancel':
    case 'hangup':
      return true;
    case 'reject':
      return value.reason === undefined || value.reason === 'busy' || value.reason === 'microphone';
    case 'offer':
    case 'answer':
      return typeof value.sdp === 'string' && value.sdp.length > 0;
    case 'ice_candidate': {
      const candidate = value.candidate;
      return candidate === null || (isObject(candidate) &&
        typeof candidate.candidate === 'string' &&
        (candidate.sdpMid === null || typeof candidate.sdpMid === 'string') &&
        (candidate.sdpMLineIndex === null || (typeof candidate.sdpMLineIndex === 'number' &&
          Number.isInteger(candidate.sdpMLineIndex) && candidate.sdpMLineIndex >= 0 &&
          candidate.sdpMLineIndex <= 65535)) &&
        (candidate.usernameFragment === null || typeof candidate.usernameFragment === 'string'));
    }
    default:
      return false;
  }
}

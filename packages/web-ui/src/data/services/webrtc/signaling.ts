import { createRtcCipher } from '@b_chat/crypto';
import {
  isRtcIncomingSignal, isRtcPayload, RTC_ID_PATTERN, RTC_PEER_ID_PATTERN,
  RTC_SIGNAL_MAX_BYTES, RTC_SIGNAL_WINDOW_MS,
} from '@b_chat/protocol';
import type { RtcPayload, RtcSignal } from '@b_chat/protocol';

export type ReceivedRtcSignal = { from: string; callId: string; payload: RtcPayload };

const maxReplayEntries = 4096;
const maxPendingSignals = 128;
const eventId = new RegExp(RTC_ID_PATTERN);
const peerId = new RegExp(RTC_PEER_ID_PATTERN);
const encoder = new TextEncoder();
const isFresh = (expiry: unknown, now: number): expiry is number =>
  typeof expiry === 'number' && Number.isSafeInteger(expiry) &&
  expiry > now && expiry <= now + RTC_SIGNAL_WINDOW_MS;

export function createRtcSignaling(seed: string, chatId: string) {
  const cipher = createRtcCipher(seed, chatId);
  const seen = new Map<string, number>();
  let queue = Promise.resolve();
  let pending = 0;

  const seal = async (from: string, to: string, callId: string, payload: RtcPayload): Promise<RtcSignal> => {
    const now = Date.now();
    const expiresAt = payload.type === 'invite' ? payload.expiresAt : now + RTC_SIGNAL_WINDOW_MS;

    if (!isRtcPayload(payload) || !isFresh(expiresAt, now) || !eventId.test(callId) ||
        !peerId.test(from) || !peerId.test(to) || from === to) {
      throw new Error('Invalid RTC signal');
    }

    const plaintext = JSON.stringify({ expiresAt, payload });
    if (encoder.encode(plaintext).byteLength + 16 > RTC_SIGNAL_MAX_BYTES) {
      throw new Error('RTC signal is too large');
    }

    const header = { version: 1, to, callId, messageId: crypto.randomUUID() } as const;
    const encrypted = await cipher.encrypt({ ...header, from }, plaintext);
    return { type: 'rtc_signal', ...header, ...encrypted };
  };

  const receive = (
    value: unknown,
    canReceive: (from: string, to: string) => boolean,
    deliver: (signal: ReceivedRtcSignal) => void,
  ) => {
    if (!isRtcIncomingSignal(value) || pending >= maxPendingSignals ||
        !canReceive(value.from, value.to)) return;

    pending += 1;
    const process = async () => {
      if (!canReceive(value.from, value.to)) return;

      const key = JSON.stringify([value.from, value.messageId]);
      const now = Date.now();
      for (const [id, expiry] of seen) {
        if (expiry <= now) seen.delete(id);
      }
      if (seen.has(key) || seen.size >= maxReplayEntries) return;

      let envelope: unknown;
      try {
        envelope = JSON.parse(await cipher.decrypt(value));
      } catch {
        return;
      }

      if (!canReceive(value.from, value.to) || typeof envelope !== 'object' ||
          envelope === null || !('expiresAt' in envelope) || !('payload' in envelope) ||
          !isFresh(envelope.expiresAt, Date.now()) || !isRtcPayload(envelope.payload)) return;

      const { payload, expiresAt } = envelope;
      if (payload.type === 'invite' && payload.expiresAt !== expiresAt) return;

      seen.set(key, expiresAt);
      deliver({ from: value.from, callId: value.callId, payload });
    };

    const next = queue.then(process).finally(() => { pending -= 1; });
    queue = next.catch(() => {});
    return next;
  };

  return { seal, receive };
}

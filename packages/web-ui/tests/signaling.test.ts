import { expect, test } from 'bun:test';
import type { RtcIncomingSignal } from '@b_chat/protocol';
import { createRtcSignaling } from '../src/data/services/webrtc/signaling';
import type { ReceivedRtcSignal } from '../src/data/services/webrtc/signaling';

const seed = 'fixture seed';
const chatId = 'a'.repeat(64);

function fixture() {
  const sender = createRtcSignaling(seed, chatId);
  const receiver = createRtcSignaling(seed, chatId);
  const callId = crypto.randomUUID();
  const delivered: ReceivedRtcSignal[] = [];
  const seal = async () => ({ ...await sender.seal('alice', 'bob', callId, { type: 'accept' }), from: 'alice' });
  const receive = (message: RtcIncomingSignal, signaling = receiver) => signaling.receive(
    message,
    (from, to) => from === 'alice' && to === 'bob',
    (signal) => { delivered.push(signal); },
  );
  return { sender, callId, delivered, seal, receive };
}

test('delivers valid signals in order and suppresses a replay', async () => {
  const { sender, callId, delivered, seal, receive } = fixture();
  const accept = await seal();
  const offer = await sender.seal('alice', 'bob', callId, { type: 'offer', sdp: 'fixture SDP' });
  await Promise.all([receive(accept), receive(accept), receive({ ...offer, from: 'alice' })]);
  expect(delivered.map(({ payload }) => payload.type)).toEqual(['accept', 'offer']);
});

test('rejects altered ciphertext, altered headers and a different chat key', async () => {
  const { delivered, seal, receive } = fixture();
  const message = await seal();
  const lastDigit = message.ciphertext.endsWith('0') ? '1' : '0';
  await receive({ ...message, ciphertext: message.ciphertext.slice(0, -1) + lastDigit });
  await receive({ ...message, callId: crypto.randomUUID() });
  await receive({ ...message, messageId: crypto.randomUUID() });
  await receive(message, createRtcSignaling(seed, 'b'.repeat(64)));
  await receive(message, createRtcSignaling('other seed', chatId));
  expect(delivered).toHaveLength(0);

  await receive(message);
  expect(delivered).toHaveLength(1);
});

test('rejects expired invites and oversized payloads before sending', async () => {
  const { sender, callId } = fixture();
  await expect(sender.seal('alice', 'bob', callId, {
    type: 'invite', expiresAt: Date.now() - 1,
  })).rejects.toThrow('Invalid RTC signal');
  await expect(sender.seal('alice', 'bob', callId, {
    type: 'answer', sdp: 'a'.repeat(20_000),
  })).rejects.toThrow('RTC signal is too large');
});

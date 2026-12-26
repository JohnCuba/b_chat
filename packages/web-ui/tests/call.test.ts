import { expect, test } from 'bun:test';
import { signal } from '@preact/signals';
import type { RtcPayload, RtcSignalError } from '@b_chat/protocol';
import { createCallModel } from '../src/hooks/use_call.hook';
import type { ReceivedRtcSignal } from '../src/data/services/webrtc/signaling';

function fixture() {
  const localId = 'alice';
  const selfPeerId = signal<string | undefined>(localId);
  const connected = signal(true);
  const peers = signal([{ peerId: 'bob' }, { peerId: 'carol' }]);
  const sent: { to: string; callId: string; payload: RtcPayload }[] = [];
  let receive: (message: ReceivedRtcSignal) => void = () => {};

  const call = createCallModel({
    connected, selfPeerId, peers,
    rtcError: signal<RtcSignalError>(),
    async getRtcConfiguration() { return {}; },
    async sendRtcSignal(to, callId, payload) {
      sent.push({ to, callId, payload });
      return crypto.randomUUID();
    },
    subscribeRtcSignals(listener) {
      receive = listener;
      return () => { receive = () => {}; };
    },
  });
  const unbind = call.bind();

  const deliver = (from: string, callId: string, payload: RtcPayload) => receive({ from, callId, payload });
  return { call, unbind, connected, peers, sent, deliver };
}

const invite = () => ({ type: 'invite' as const, expiresAt: Date.now() + 30_000 });

test('resolves simultaneous invitations by call ID and ignores the losing call', async () => {
  const { call, unbind, sent, deliver } = fixture();
  try {
    await call.invite('bob');
    const outgoing = sent[0].callId;
    const incoming = '00000000-0000-4000-8000-000000000000';
    deliver('bob', incoming, invite());
    expect(call.status.value).toBe('incoming');

    deliver('bob', outgoing, { type: 'cancel' });
    expect(call.status.value).toBe('incoming');
    deliver('bob', incoming, { type: 'cancel' });
    expect(call.status.value).toBe('idle');

    deliver('bob', incoming, invite());
    expect(call.status.value).toBe('idle');
  } finally {
    unbind();
  }
});

test('rejects a second caller as busy and ignores terminal signals from a different peer', async () => {
  const { call, unbind, sent, deliver, peers } = fixture();
  try {
    const callId = crypto.randomUUID();
    const other = crypto.randomUUID();
    deliver('bob', callId, invite());
    deliver('carol', other, invite());
    expect(sent[0]).toEqual({ to: 'carol', callId: other, payload: { type: 'reject', reason: 'busy' } });

    deliver('carol', callId, { type: 'cancel' });
    expect(call.status.value).toBe('incoming');

    peers.value = [{ peerId: 'carol' }];
    expect(call.status.value).toBe('idle');
    expect(call.error.value).toBe('Участник вышел из чата');
  } finally {
    unbind();
  }
});

test('ends an outgoing call when the chat disconnects', async () => {
  const { call, connected, unbind, sent, deliver } = fixture();
  try {
    await call.invite('bob');
    connected.value = false;
    deliver('bob', sent[0].callId, { type: 'accept' });
    expect(call.status.value).toBe('idle');
    expect(call.peerId.value).toBeNull();
    expect(call.error.value).toBe('Соединение с чатом потеряно');
  } finally {
    unbind();
  }
});

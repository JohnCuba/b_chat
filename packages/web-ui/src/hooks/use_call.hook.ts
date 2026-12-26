import { batch, effect, signal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { RTC_MAX_CALL_MS, RTC_SIGNAL_WINDOW_MS } from '@b_chat/protocol';
import type { RtcPayload } from '@b_chat/protocol';
import { createPeerConnection } from '../data/services/webrtc/peer-connection';
import type { ReceivedRtcSignal } from '../data/services/webrtc/signaling';
import type { useChat } from '../domain/models/use_chat.model';

export type CallStatus = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active';

type ChatTransport = Pick<ReturnType<typeof useChat>,
  'connected' | 'selfPeerId' | 'peers' | 'rtcError' | 'getRtcConfiguration' | 'sendRtcSignal' | 'subscribeRtcSignals'>;

type Session = {
  callId: string;
  peerId: string;
  selfId: string;
  role: 'caller' | 'callee';
  expiresAt: number;
  timer?: ReturnType<typeof setTimeout>;
  media?: ReturnType<typeof createPeerConnection>;
  sending: Promise<void>;
  negotiating: Promise<void>;
  pendingNegotiation: number;
  expectsRemoteDescription: boolean;
  sentIds: Set<string>;
};

const maxTombstones = 4096;
const maxPendingNegotiation = 128;

export function createCallModel(
  chat: ChatTransport,
  { inviteTimeoutMs = 30_000, connectTimeoutMs = 25_000 }: {
    inviteTimeoutMs?: number;
    connectTimeoutMs?: number;
  } = {},
) {
  const status = signal<CallStatus>('idle');
  const peerId = signal<string | null>(null);
  const muted = signal(false);
  const startedAt = signal<number | null>(null);
  const remoteStream = signal<MediaStream | null>(null);
  const error = signal<string | null>(null);
  const finishedCalls = new Map<string, number>();
  let current: Session | undefined;
  let stopListening: (() => void) | undefined;

  const callKey = (from: string, callId: string) => JSON.stringify([from, callId]);
  const pruneFinishedCalls = () => {
    const now = Date.now();
    for (const [key, expiresAt] of finishedCalls) {
      if (expiresAt <= now) finishedCalls.delete(key);
    }
  };

  const setTimer = (call: Session, delay: number, expired: () => void) => {
    clearTimeout(call.timer);
    call.timer = setTimeout(() => {
      if (current === call) expired();
    }, delay);
  };

  const send = async (call: Session, payload: RtcPayload) => {
    if (chat.selfPeerId.peek() !== call.selfId) return;
    const messageId = await chat.sendRtcSignal(call.peerId, call.callId, payload);
    if (current !== call) return;

    if (call.sentIds.size >= maxPendingNegotiation) {
      const oldest = call.sentIds.values().next().value;
      if (oldest) call.sentIds.delete(oldest);
    }
    call.sentIds.add(messageId);
  };

  const finish = (message: string | null = null, terminal?: RtcPayload) => {
    const call = current;
    if (!call) return;
    current = undefined;
    clearTimeout(call.timer);
    call.media?.dispose();
    finishedCalls.set(callKey(call.peerId, call.callId), Math.max(call.expiresAt, Date.now() + RTC_SIGNAL_WINDOW_MS));

    batch(() => {
      status.value = 'idle';
      peerId.value = null;
      muted.value = false;
      startedAt.value = null;
      remoteStream.value = null;
      error.value = message;
    });

    if (terminal) void call.sending.then(() => send(call, terminal)).catch(() => {});
  };

  const terminalSignal = (): RtcPayload => {
    if (status.peek() === 'outgoing') return { type: 'cancel' };
    if (status.peek() === 'incoming') return { type: 'reject' };
    return { type: 'hangup' };
  };

  const networkError = () => finish('Не удалось передать сигнал звонка', terminalSignal());

  const sendWhileCurrent = (call: Session, payload: RtcPayload) => {
    call.sending = call.sending.then(async () => {
      if (current === call) await send(call, payload);
    }).catch(() => {
      if (current === call) networkError();
    });
    return call.sending;
  };

  const start = (id: string, target: string, selfId: string, role: Session['role'], expiresAt: number) => {
    const call: Session = {
      callId: id, peerId: target, selfId, role, expiresAt,
      sending: Promise.resolve(), negotiating: Promise.resolve(), pendingNegotiation: 0,
      expectsRemoteDescription: false, sentIds: new Set(),
    };
    current = call;
    batch(() => {
      status.value = role === 'caller' ? 'outgoing' : 'incoming';
      peerId.value = target;
      error.value = null;
    });
    setTimer(call, expiresAt - Date.now(), () => finish('Время ожидания звонка истекло', terminalSignal()));
    return call;
  };

  const invite = async (target: string) => {
    const selfId = chat.selfPeerId.peek();
    if (current || !selfId || !chat.connected.peek()) return;
    pruneFinishedCalls();
    if (finishedCalls.size >= maxTombstones) {
      error.value = 'Слишком много звонков. Попробуйте чуть позже.';
      return;
    }

    const expiresAt = Date.now() + Math.min(inviteTimeoutMs, RTC_SIGNAL_WINDOW_MS);
    const call = start(crypto.randomUUID(), target, selfId, 'caller', expiresAt);
    await sendWhileCurrent(call, { type: 'invite', expiresAt });
  };

  const beginMedia = async (call: Session) => {
    if (current !== call) return;
    status.value = 'connecting';
    setTimer(call, connectTimeoutMs, () => finish('Не удалось установить голосовое соединение', { type: 'hangup' }));

    let configuration: RTCConfiguration;
    try {
      configuration = await chat.getRtcConfiguration();
      if (current !== call) return;
    } catch (reason) {
      if (current === call) {
        finish(reason instanceof Error ? reason.message : 'Не удалось получить настройки звонка', { type: 'hangup' });
      }
      return;
    }

    try {
      call.media = createPeerConnection({
        configuration,
        onCandidate: (candidate) => {
          if (current === call) void sendWhileCurrent(call, { type: 'ice_candidate', candidate });
        },
        onStream: (stream) => {
          if (current === call) remoteStream.value = stream;
        },
        onConnected: () => {
          if (current !== call || status.peek() !== 'connecting') return;
          setTimer(call, RTC_MAX_CALL_MS, () => finish('Достигнут лимит длительности звонка', { type: 'hangup' }));
          batch(() => {
            startedAt.value = Date.now();
            status.value = 'active';
          });
        },
        onFailure: () => {
          if (current === call) finish('Голосовое соединение прервано', { type: 'hangup' });
        },
      });
    } catch {
      finish('WebRTC недоступен в этом браузере', { type: 'hangup' });
      return;
    }

    try {
      if (!await call.media.acquireMicrophone() || current !== call) return;
    } catch {
      if (current !== call) return;
      finish('Не удалось получить доступ к микрофону', call.role === 'callee'
        ? { type: 'reject', reason: 'microphone' }
        : { type: 'hangup' });
      return;
    }

    if (call.role === 'callee') {
      call.expectsRemoteDescription = true;
      await sendWhileCurrent(call, { type: 'accept' });
    } else {
      call.media.addLocalTracks();
      const sdp = await call.media.localDescription('offer');
      if (sdp) {
        call.expectsRemoteDescription = true;
        await sendWhileCurrent(call, { type: 'offer', sdp });
      }
    }
  };

  const negotiate = (call: Session, run: () => Promise<void>) => {
    if (call.pendingNegotiation >= maxPendingNegotiation) {
      finish('Слишком много сигналов подключения', { type: 'hangup' });
      return Promise.resolve();
    }
    call.pendingNegotiation += 1;
    call.negotiating = call.negotiating.then(async () => {
      if (current === call) await run();
    }).catch(() => {
      if (current === call) finish('Ошибка настройки голосового соединения', { type: 'hangup' });
    }).finally(() => { call.pendingNegotiation -= 1; });
    return call.negotiating;
  };

  const accept = async () => {
    const call = current;
    if (!call || status.peek() !== 'incoming') return;
    if (Date.now() >= call.expiresAt) {
      finish('Время ожидания звонка истекло', { type: 'reject' });
      return;
    }
    // Lock the transition before the asynchronous microphone permission prompt.
    status.value = 'connecting';
    await negotiate(call, () => beginMedia(call));
  };

  const handleInvite = ({ from, callId }: ReceivedRtcSignal, expiresAt: number) => {
    pruneFinishedCalls();
    const selfId = chat.selfPeerId.peek();
    const key = callKey(from, callId);
    if (!selfId || expiresAt <= Date.now() || finishedCalls.has(key) ||
        finishedCalls.size >= maxTombstones || (current?.callId === callId && current.peerId === from)) return;

    if (current) {
      if (status.peek() === 'outgoing' && current.peerId === from && callId < current.callId) {
        finish(null, { type: 'cancel' });
      } else {
        // Reserve room for the active call's tombstone.
        if (finishedCalls.size < maxTombstones - 1) finishedCalls.set(key, expiresAt);
        void chat.sendRtcSignal(from, callId, { type: 'reject', reason: 'busy' }).catch(() => {});
        return;
      }
    }

    if (finishedCalls.size < maxTombstones) start(callId, from, selfId, 'callee', expiresAt);
  };

  const receive = (message: ReceivedRtcSignal) => {
    const { from, callId, payload } = message;
    if (payload.type === 'invite') {
      handleInvite(message, payload.expiresAt);
      return;
    }

    const call = current;
    if (!call || call.callId !== callId || call.peerId !== from) return;
    const state = status.peek();
    switch (payload.type) {
      case 'accept':
        if (state === 'outgoing' && Date.now() < call.expiresAt) {
          status.value = 'connecting';
          void negotiate(call, () => beginMedia(call));
        }
        break;
      case 'reject':
        if (state === 'outgoing') {
          finish(payload.reason === 'busy' ? 'Участник занят' :
            payload.reason === 'microphone' ? 'Участник не смог включить микрофон' : 'Вызов отклонён');
        }
        break;
      case 'cancel':
        if (call.role === 'callee' && (state === 'incoming' || state === 'connecting')) finish();
        break;
      case 'hangup':
        if (state === 'connecting' || state === 'active' || state === 'outgoing') finish();
        break;
      case 'offer':
      case 'answer': {
        const expected = call.role === 'callee' ? 'offer' : 'answer';
        if (state !== 'connecting' || payload.type !== expected || !call.expectsRemoteDescription) return;
        call.expectsRemoteDescription = false;
        void negotiate(call, async () => {
          const media = call.media;
          if (!media) return;
          await media.setRemoteDescription(expected, payload.sdp);
          if (expected !== 'offer' || current !== call) return;
          media.addLocalTracks();
          const sdp = await media.localDescription('answer');
          if (sdp) await sendWhileCurrent(call, { type: 'answer', sdp });
        });
        break;
      }
      case 'ice_candidate':
        if (state === 'connecting' || state === 'active') {
          void negotiate(call, async () => { await call.media?.addCandidate(payload.candidate); });
        }
        break;
    }
  };

  const toggleMute = () => {
    if (status.peek() !== 'active') return;
    const next = !muted.peek();
    current?.media?.setMuted(next);
    muted.value = next;
  };

  const dispose = () => {
    stopListening?.();
    stopListening = undefined;
    finish();
  };

  const bind = () => {
    if (stopListening) return dispose;
    const unsubscribe = chat.subscribeRtcSignals(receive);
    const stopPresence = effect(() => {
      const online = chat.connected.value;
      const selfId = chat.selfPeerId.value;
      const peers = chat.peers.value;
      const call = current;
      if (!call) return;
      if (!online || selfId !== call.selfId) {
        finish('Соединение с чатом потеряно');
      } else if (!peers.some((peer) => peer.peerId === call.peerId)) {
        finish('Участник вышел из чата');
      }
    });
    const stopErrors = effect(() => {
      const event = chat.rtcError.value;
      if (event && current?.sentIds.has(event.messageId)) {
        finish(event.reason === 'peer_unavailable' ? 'Участник недоступен' : 'Превышена частота сигналов звонка', terminalSignal());
      }
    });

    stopListening = () => {
      unsubscribe();
      stopPresence();
      stopErrors();
    };
    return dispose;
  };

  return {
    status, peerId, muted, startedAt, remoteStream, error,
    invite, accept, toggleMute, bind,
    reject: () => { if (status.peek() === 'incoming') finish(null, { type: 'reject' }); },
    hangup: () => finish(null, terminalSignal()),
    dispose,
  };
}

export function useCall(chat: ChatTransport, chatId: string) {
  const model = useMemo(() => createCallModel(chat), [chat, chatId]);
  useEffect(() => model.bind(), [model]);
  return model;
}

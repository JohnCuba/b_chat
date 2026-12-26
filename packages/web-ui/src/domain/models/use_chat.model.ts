import { signal, createModel, useModel } from '@preact/signals';
import type { ServerMessage, ErrorMessage, Peer, RtcPayload, RtcSignalError } from '@b_chat/protocol';
import { createMessageCipher, deriveAuthKey, solveChallenge } from '@b_chat/crypto';
import type { Treaty } from '@elysiajs/eden';
import { createRtcSignaling } from '../../data/services/webrtc/signaling';
import type { ReceivedRtcSignal } from '../../data/services/webrtc/signaling';
import { backend } from '../../data/services/backend.service';
import type { Chat } from '../../data/models/chat.model';

export type Message = {
	name: string;
	text: string;
	ts: number;
	own: boolean;
};

type OnlinePeer = Peer & { name?: string };

type Connection = {
	socket: ReturnType<typeof backend.api.chat.subscribe>;
	chat: Chat;
	cipher: ReturnType<typeof createMessageCipher>;
	rtc: ReturnType<typeof createRtcSignaling>;
};

const ChatModel = createModel(() => {
	const meta = signal<Chat>();
	const messages = signal<Message[]>([]);
	const connected = signal(false);
	const connectionsCount = signal(0);
	const selfPeerId = signal<string>();
	const peers = signal<OnlinePeer[]>([]);
	const error = signal<Treaty.OnMessage<ErrorMessage>>();

	const rtcError = signal<RtcSignalError>();
	const rtcListeners = new Set<(signal: ReceivedRtcSignal) => void>();

	let connection: Connection | undefined;

	const appendMessage = (message: Message) => {
		messages.value = [...messages.peek(), message];
	};

	const readProfile = async (current: Connection, peer: OnlinePeer) => {
		if (!peer.profile) return;

		try {
			const profile = JSON.parse(await current.cipher.decrypt(peer.profile));
			if (connection !== current || profile?.peerId !== peer.peerId ||
				typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 128) return;

			peers.value = peers.peek().map((entry) => entry === peer ? { ...peer, name: profile.name } : entry);
		} catch {
			// Keep the short peer ID if the profile cannot be decoded.
		}
	};

	const clearPresence = () => {
		connected.value = false;
		connectionsCount.value = 0;
		selfPeerId.value = undefined;
		peers.value = [];
		rtcError.value = undefined;
	};

	const handleMessage = async (current: Connection, event: Treaty.OnMessage<ServerMessage>) => {
		const { socket, chat, cipher } = current;
		const { data } = event;

		switch (data.type) {
			case 'challenge': {
				const authKey = await deriveAuthKey(chat.seed);
				const proof = await solveChallenge(authKey, data.nonce);
				if (connection === current && socket.ws.readyState === WebSocket.OPEN) {
					socket.send({ type: 'challenge_response', proof });
				}
				break;
			}
			case 'authenticated': {
				selfPeerId.value = data.peerId;
				connected.value = true;
				const profile = await cipher.encrypt(JSON.stringify({
					peerId: data.peerId,
					name: chat.name.trim().slice(0, 128),
				}));
				if (connection === current && socket.ws.readyState === WebSocket.OPEN) {
					socket.send({ type: 'peer_profile', profile });
				}
				break;
			}
			case 'peers_snapshot':
				peers.value = data.peers;
				for (const peer of data.peers) void readProfile(current, peer);
				break;
			case 'peer_joined':
				peers.value = [...peers.peek(), data.peer];
				void readProfile(current, data.peer);
				break;
			case 'peer_left':
				peers.value = peers.peek().filter((peer) => peer.peerId !== data.peerId);
				break;
			case 'peer_profile': {
				const peer = peers.peek().find((entry) => entry.peerId === data.peerId);
				if (!peer) break;

				const updated = { peerId: data.peerId, profile: data.profile };
				peers.value = peers.peek().map((entry) => entry === peer ? updated : entry);
				void readProfile(current, updated);
				break;
			}
			case 'rtc_signal':
				await current.rtc.receive(
					data,
					(from, to) => connection === current && to === selfPeerId.peek() &&
						peers.peek().some((peer) => peer.peerId === from),
					(signal) => {
						for (const listener of rtcListeners) listener(signal);
					},
				);
				break;
			case 'rtc_signal_error':
				rtcError.value = data;
				break;
			case 'error':
				error.value = event as Treaty.OnMessage<ErrorMessage>;
				break;
			case 'connections':
				connectionsCount.value = data.count;
				break;
			case 'message': {
				const text = await cipher.decrypt(data.text);
				if (connection === current) {
					appendMessage({ name: data.name, text, ts: data.ts, own: false });
				}
				break;
			}
		}
	};

	const disconnect = () => {
		const current = connection;
		connection = undefined;

		if (current) {
			const { socket } = current;
			if (socket.ws.readyState === WebSocket.CONNECTING) {
				socket.ws.addEventListener('open', () => socket.close(), { once: true });
			} else {
				socket.close();
			}
		}

		clearPresence();
		error.value = undefined;
		messages.value = [];
		meta.value = undefined;
	};

	const connect = (chat: Chat) => {
		if (meta.peek()) disconnect();

		const socket = backend.api.chat.subscribe({ query: { id: chat.id } });
		const current = {
			socket, chat,
			cipher: createMessageCipher(chat.seed),
			rtc: createRtcSignaling(chat.seed, chat.id),
		};
		connection = current;
		meta.value = chat;

		socket.on('message', (event) => {
			if (connection !== current) return;
			void handleMessage(current, event as Treaty.OnMessage<ServerMessage>).catch((error) => {
				if (connection === current) console.error('Не удалось обработать сообщение чата', error);
			});
		});
		socket.on('close', () => {
			if (connection !== current) return;
			connection = undefined;
			clearPresence();
		});
	};

	const send = async (text: string) => {
		const current = connection;
		if (!current || !connected.peek()) return;

		const { socket, chat, cipher } = current;
		const encrypted = await cipher.encrypt(text);
		if (connection !== current || socket.ws.readyState !== WebSocket.OPEN) return;

		socket.send({ type: 'message', name: chat.name, text: encrypted });
		appendMessage({ name: chat.name, text, ts: Date.now(), own: true });
	};

	const sendRtcSignal = async (to: string, callId: string, payload: RtcPayload) => {
		const current = connection;
		const from = selfPeerId.peek();
		const available = () => current && connection === current &&
			current.socket.ws.readyState === WebSocket.OPEN &&
			peers.peek().some((peer) => peer.peerId === to);

		if (!current || !from || !available()) throw new Error('Участник недоступен');
		const message = await current.rtc.seal(from, to, callId, payload);
		if (!available()) throw new Error('Участник недоступен');

		current.socket.send(message);
		return message.messageId;
	};

	const subscribeRtcSignals = (listener: (signal: ReceivedRtcSignal) => void) => {
		rtcListeners.add(listener);
		return () => { rtcListeners.delete(listener); };
	};

	return {
		meta,
		messages,
		connected,
		connectionsCount,
		selfPeerId,
		peers,
		error,
		rtcError,
		sendRtcSignal,
		subscribeRtcSignals,
		connect,
		send,
		disconnect,
	};
});

export const useChat = () => useModel(ChatModel);

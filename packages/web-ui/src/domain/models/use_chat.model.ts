import { signal, createModel, useModel } from '@preact/signals';
import type { ServerMessage, ErrorMessage } from '@b_chat/protocol';
import { createMessageCipher, deriveAuthKey, solveChallenge } from '@b_chat/crypto';
import type { Treaty } from '@elysiajs/eden';
import { backend } from '../../data/services/backend.service';
import type { Chat } from '../../data/models/chat.model';

export type Message = {
	name: string;
	text: string;
	ts: number;
	own: boolean;
};

type Connection = {
	socket: ReturnType<typeof backend.api.chat.subscribe>;
	chat: Chat;
	cipher: ReturnType<typeof createMessageCipher>;
};

const ChatModel = createModel(() => {
	const meta = signal<Chat>();
	const messages = signal<Message[]>([]);
	const connected = signal(false);
	const connectionsCount = signal(0);
	const error = signal<Treaty.OnMessage<ErrorMessage>>();

	let connection: Connection | undefined;

	const appendMessage = (message: Message) => {
		messages.value = [...messages.peek(), message];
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
			case 'authenticated':
				connected.value = true;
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

		connected.value = false;
		connectionsCount.value = 0;
		error.value = undefined;
		messages.value = [];
		meta.value = undefined;
	};

	const connect = (chat: Chat) => {
		if (connection) disconnect();

		const socket = backend.api.chat.subscribe({ query: { id: chat.id } });
		const current = { socket, chat, cipher: createMessageCipher(chat.seed) };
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
			connected.value = false;
			connectionsCount.value = 0;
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

	return {
		meta,
		messages,
		connected,
		connectionsCount,
		error,
		connect,
		send,
		disconnect,
	};
});

export const useChat = () => useModel(ChatModel);

import { useEffect } from 'preact/hooks';
import type { Chat } from '../../data/models/chat.model';
import type { useChat } from '../models/use_chat.model';
import type { useChatManager } from '../models/use_chat_manager.model';

type Props = {
	chatId: Chat['id'];
	chat: ReturnType<typeof useChat>;
	chatManager: ReturnType<typeof useChatManager>;
};

export const useChatConnection = ({ chatId, chat, chatManager }: Props) => {
	useEffect(() => {
		let active = true;
		let unsubscribe: (() => void) | undefined;

		const restoreChat = async (chatInfo: Chat) => {
			await chatManager.create(chatInfo.name, chatInfo.seed);
			if (active) chat.connect(chatInfo);
		};

		const openChat = async () => {
			const chatInfo = await chatManager.get(chatId);
			if (!active || !chatInfo) return;

			let restoreAttempted = false;
			chat.connect(chatInfo);
			unsubscribe = chat.error.subscribe((error) => {
				switch (error?.data.message) {
					case 'chat_not_found':
						if (restoreAttempted) return;
						restoreAttempted = true;
						chat.disconnect();
						void restoreChat(chatInfo).catch((error) => {
							if (active) console.error('Не удалось восстановить чат', error);
						});
						break;
					case 'auth_failed':
						alert('Неверная seed фраза');
						globalThis.location.replace('/');
						break;
				}
			});
		};

		void openChat().catch((error) => {
			if (active) console.error('Не удалось открыть чат', error);
		});

		return () => {
			active = false;
			unsubscribe?.();
			chat.disconnect();
		};
	}, [chatId, chat, chatManager]);
};

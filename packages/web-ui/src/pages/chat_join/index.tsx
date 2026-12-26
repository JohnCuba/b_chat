import { useLocation } from 'preact-iso';
import { useEffect, useState } from 'preact/hooks';
import { deriveChatId } from '@b_chat/crypto';
import { AppLayout } from '../../components/app_layout';
import { useChatManager } from '../../domain/models/use_chat_manager.model';

import './style.css';

const ChatJoinPage = () => {
	const { route } = useLocation();
	const chatManager = useChatManager();
	const seed = new URLSearchParams(globalThis.location.hash.slice(1)).get('seed');
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		if (!seed) return;
		let active = true;

		const join = async () => {
			const id = await deriveChatId(seed);
			const existingChat = await chatManager.get(id);
			if (!active) return;

			if (!existingChat) {
				try {
					await chatManager.save({ id, name: 'Кто-то', seed });
				} catch (error) {
					if (!(error instanceof DOMException) || error.name !== 'ConstraintError') throw error;
				}
			}

			if (active) route(`/chat/${id}`, true);
		};

		void join().catch(() => {
			if (active) setFailed(true);
		});

		return () => {
			active = false;
		};
	}, [seed, chatManager, route]);

	const invalid = !seed;
	return (
		<AppLayout>
			<div class="grid flex-1 place-content-center gap-4 px-4">
				<p role={failed || invalid ? 'alert' : 'status'}>
					{invalid ? 'Ссылка-приглашение недействительна.' : failed ? 'Не удалось добавить чат.' : 'Добавляем чат…'}
				</p>
				{(invalid || failed) && <a class="btn" href="/chat/list">К списку чатов</a>}
			</div>
		</AppLayout>
	);
};

export default ChatJoinPage;

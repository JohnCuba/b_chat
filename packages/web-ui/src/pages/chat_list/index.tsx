import type { ComponentProps } from 'preact';
import { useLocation } from 'preact-iso';
import { useEffect, useRef } from 'preact/hooks';
import { useChatManager } from '../../domain/models/use_chat_manager.model';
import { Modal } from '../../components/modal';
import { NewChatForm } from '../../components/new_chat_form';

import './style.css';
import { AppLayout } from '../../components/app_layout';
import { AppTitle } from '../../components/app_title';

export const ChatListPage = () => {
	const location = useLocation();
  const newChatRef = useRef<HTMLDialogElement>(null)
	const chatManager = useChatManager();

	const handleClickRemove = (id: string) => () => {
		chatManager.remove(id)
  }

  const handleOpenNewChatForm = () => {
    newChatRef.current?.showModal()
  }

	const handleSubmitNewChatForm: ComponentProps<typeof NewChatForm>['onSubmit'] = async (data) => {
		const result = await chatManager.create(data.name, data.seed);
		await chatManager.save({
			id: result.chatId,
			name: result.name,
			seed: result.seed,
		});

		const target = new URL(`/chat/${result.chatId}`, globalThis.location.origin);

		location.route(target.toString());
	};

  useEffect(() => {
    chatManager.fetch()
	}, []);

	const chats = chatManager.list.value;

	return (
		<AppLayout>
			<nav class="navbar justify-between gap-4 bg-base-100 px-4 shadow-sm">
			  <span>
					<AppTitle />
				</span>
				<button
					type="button"
					class="btn btn-square btn-success"
					aria-label="Создать чат"
					onClick={handleOpenNewChatForm}
				>
					<svg
						aria-hidden="true"
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						class="size-5"
					>
						<path d="M12 5v14M5 12h14" />
					</svg>
				</button>
			</nav>
			{chats?.length === 0 ? (
				<div class="grid flex-1 place-items-center px-4">
					<div class="flex flex-col items-center gap-4">
						<p class="text-base-content/70">Чатов пока нет. Создайте первый чат.</p>
						<button type="button" class="btn btn-success" onClick={handleOpenNewChatForm}>
							Создать чат
						</button>
					</div>
				</div>
			) : chats && (
				<ul class="list bg-base-100 rounded-box shadow-md">
					{chats.map((chat) => (
						<li class="list-row flex items-center justify-between">
							<a class="absolute w-full h-full top-0 left-0" href={`/chat/${chat.id}`}></a>
							<div>
								<span>{chat.name}</span>
							</div>
							<button
								class="relative btn btn-square btn-error btn-ghost"
								onClick={handleClickRemove(chat.id)}
							>
								<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
									<path fill="currentColor" d="M12 4c-4.419 0-8 3.582-8 8s3.581 8 8 8s8-3.582 8-8s-3.581-8-8-8m3.707 10.293a.999.999 0 1 1-1.414 1.414L12 13.414l-2.293 2.293a.997.997 0 0 1-1.414 0a1 1 0 0 1 0-1.414L10.586 12L8.293 9.707a.999.999 0 1 1 1.414-1.414L12 10.586l2.293-2.293a.999.999 0 1 1 1.414 1.414L13.414 12z" />
								</svg>
							</button>
						</li>
					))}
				</ul>
			)}
      <Modal modalRef={newChatRef}>
        <h3 class="text-lg font-bold">Новый чат</h3>
        <NewChatForm onSubmit={handleSubmitNewChatForm} />
      </Modal>
		</AppLayout>
	);
};

export default ChatListPage;

import { useRef, useEffect, useState } from 'preact/hooks';
import { lazy, Suspense } from 'preact/compat';
import type { RoutePropsForPath } from 'preact-iso';
import cn from 'classnames';
import { useChat } from '../../domain/models/use_chat.model';
import { useCall } from '../../hooks/use_call.hook';
import { CallControls } from '../../components/call/call_controls';
import { ChatStatus } from '../../components/chat_status';
import { useChatManager } from '../../domain/models/use_chat_manager.model';

import './style.css';
import { AppLayout } from '../../components/app_layout';
import { useChatConnection } from '../../domain/use_cases/use_chat_connection.use_case';

type Props = RoutePropsForPath<'/:id'>;

const ShareChatModal = lazy(() => import('./share_chat_modal'));

const ChatPage = (props: Props) => {
	const chatManager = useChatManager();
	const chat = useChat();
	const call = useCall(chat, props.id);
	useChatConnection({
	  chatId: props.id,
	  chat,
		chatManager,
	});

	const [shareChatId, setShareChatId] = useState<string>();
	const currentChat = chat.meta.value;
	const targetId = call.peerId.value;
	const target = chat.peers.value.find((peer) => peer.peerId === targetId);
	const callName = target?.name ?? targetId?.slice(0, 8) ?? '';
	const sharing = currentChat?.id === props.id && shareChatId === props.id;

	useEffect(() => {
		setShareChatId(undefined);
	}, [props.id]);

	const messageInputRef = useRef<HTMLInputElement>(null);
	const messagesEndRef = useRef<HTMLDivElement>(null);

	const scrollToBottom = () => {
		messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
	};

	const handleSendMessage = () => {
		if (!messageInputRef.current?.value) return;

		chat.send(messageInputRef.current.value);
		messageInputRef.current.value = '';

		scrollToBottom();
	};

	const handleKeyDown = (e: KeyboardEvent) => {
		if (e.key === 'Enter') handleSendMessage();
  };

	useEffect(() => {
		scrollToBottom();
	}, [chat.messages.value]);

	return (
		<AppLayout>
			<nav class="navbar gap-3 bg-base-100 px-4 shadow-sm">
				<span class="flex-1 truncate text-left text-md font-bold">
					{chat.meta.value?.name}
				</span>
				<ChatStatus
					key={props.id}
					connected={chat.connected}
					connectionsCount={chat.connectionsCount}
					peers={chat.peers}
					canCall={currentChat?.id === props.id && call.status.value === 'idle'}
					onCall={(peerId) => void call.invite(peerId)}
				/>
				<button
					type="button"
					class="btn btn-square btn-ghost"
					aria-label="Поделиться чатом"
					disabled={currentChat?.id !== props.id}
					onClick={() => setShareChatId(props.id)}
				>
					<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2" class="size-5">
						<circle cx="18" cy="5" r="3" />
						<circle cx="6" cy="12" r="3" />
						<circle cx="18" cy="19" r="3" />
						<path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4" />
					</svg>
				</button>
			</nav>
			{currentChat?.id === props.id && <CallControls call={call} name={callName} />}
			{sharing && currentChat && (
				<Suspense fallback={<p role="status" class="sr-only">Загружаем QR-код…</p>}>
					<ShareChatModal seed={currentChat.seed} onClose={() => setShareChatId(undefined)} />
				</Suspense>
			)}
			<div class="flex flex-col flex-1 overflow-y-auto p-4 gap-1">
				<div class="flex flex-1 flex-col justify-end">
					{chat.messages.value.map((msg) => (
						<div class={cn('chat', { 'chat-end': msg.own, 'chat-start': !msg.own })}>
							<div class="chat-header opacity-70 text-xs">{msg.name}</div>
							<div class={cn('chat-bubble text-left', { 'chat-bubble-success': msg.own })}>
								{msg.text}
							</div>
						</div>
					))}
					<div ref={messagesEndRef} />
				</div>
			</div>

			<div class="join w-full">
				<input
					ref={messageInputRef}
					type="text"
					placeholder="Type your message"
					class="join-item input input-lg w-full"
					onKeyDown={handleKeyDown}
					disabled={!chat.connected.value}
				/>
				<button
					class="join-item btn btn-neutral btn-lg"
					onClick={handleSendMessage}
					disabled={!chat.connected.value}
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						width="24"
						height="24"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<path d="m15 17 5-5-5-5" />
						<path d="M4 18v-2a4 4 0 0 1 4-4h12" />
					</svg>
				</button>
			</div>
		</AppLayout>
	);
};

export default ChatPage;

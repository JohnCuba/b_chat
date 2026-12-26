import { useRef, useEffect } from 'preact/hooks';
import type { RoutePropsForPath } from 'preact-iso';
import cn from 'classnames';
import { useChat } from '../../domain/models/use_chat.model';
import { ChatStatus } from '../../components/chat_status';
import { useChatManager } from '../../domain/models/use_chat_manager.model';

import './style.css';
import { AppLayout } from '../../components/app_layout';
import { useChatConnection } from '../../domain/use_cases/use_chat_connection.use_case';

type Props = RoutePropsForPath<'/:id'>;

const ChatPage = (props: Props) => {
	const chatManager = useChatManager();
	const chat = useChat();
	useChatConnection({
	  chatId: props.id,
	  chat,
		chatManager,
	});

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
  		<div class="navbar bg-base-100 shadow-sm px-4">
        <span class="text-md font-bold">
          {chat.meta?.value?.name}
        </span>
        <div class="flex-1" />
        <ChatStatus connected={chat.connected} connectionsCount={chat.connectionsCount} />
  		</div>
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

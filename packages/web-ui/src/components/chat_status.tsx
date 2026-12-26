import { useEffect, useId, useRef, useState } from 'preact/hooks';
import cn from 'classnames';
import type { useChat } from '../domain/models/use_chat.model';

type Props = Pick<ReturnType<typeof useChat>, 'connected' | 'connectionsCount' | 'peers'> & {
	canCall: boolean;
	onCall(peerId: string): void;
};

export const ChatStatus = ({ connected, connectionsCount, peers, canCall, onCall }: Props) => {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const listId = useId();
	const online = connected.value;

	useEffect(() => {
		if (!online) setOpen(false);
	}, [online]);

	useEffect(() => {
		if (!open) return;

		const closeOutside = (event: PointerEvent) => {
			if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
		};
		document.addEventListener('pointerdown', closeOutside);
		return () => document.removeEventListener('pointerdown', closeOutside);
	}, [open]);

	const closeAndFocus = () => {
		setOpen(false);
		trigger.current?.focus();
	};

	return (
		<div
			ref={root}
			class="relative"
			onFocusOut={(event) => {
				if (event.relatedTarget instanceof Node && !root.current?.contains(event.relatedTarget)) setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key !== 'Escape' || !open) return;
				event.stopPropagation();
				closeAndFocus();
			}}
		>
			<button
				ref={trigger}
				type="button"
				class="btn btn-ghost gap-2"
				aria-label={online ? `Участники онлайн: ${connectionsCount.value}` : 'Подключение к чату'}
				aria-expanded={online && open}
				aria-controls={listId}
				disabled={!online}
				onClick={() => setOpen(!open)}
			>
				<span>{connectionsCount.value}</span>
				<span
					aria-hidden="true"
					class={cn('status animate-ping', {
						'status-warning': !online,
						'status-success': online,
					})}
				/>
			</button>
			<div
				id={listId}
				hidden={!online || !open}
				class="absolute top-full right-0 z-30 mt-2 max-h-64 w-56 max-w-[calc(100vw-5rem)] overflow-y-auto rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
			>
				{peers.value.length ? (
					<ul aria-label="Участники онлайн" class="space-y-1">
						{peers.value.map((peer) => {
							const name = peer.name ?? peer.peerId.slice(0, 8);
							return (
								<li key={peer.peerId} class="flex items-center justify-between gap-2 px-2 py-1 text-sm">
									<span class="min-w-0 truncate" title={name}>{name}</span>
									<button
										type="button"
										class="btn btn-xs btn-ghost shrink-0"
										aria-label={`Позвонить: ${name}`}
										disabled={!canCall}
										onClick={() => {
											closeAndFocus();
											onCall(peer.peerId);
										}}
									>
										Позвонить
									</button>
								</li>
							);
						})}
					</ul>
				) : (
					<p class="px-2 py-1 text-sm">Кроме вас, никого нет</p>
				)}
			</div>
		</div>
	);
};

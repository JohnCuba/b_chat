import cn from 'classnames';
import type { useChat } from '../domain/models/use_chat.model';

type Props = Pick<ReturnType<typeof useChat>, 'connected' | 'connectionsCount'>;

export const ChatStatus = ({ connected, connectionsCount }: Props) => {
	return (
		<div class="flex items-center gap-4">
			<span>{connectionsCount}</span>
			<span
				class={cn('status animate-ping', {
					'status-warning': !connected.value,
					'status-success': connected.value,
				})}
			/>
		</div>
	);
};

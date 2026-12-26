import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { renderSVG } from 'uqr';
import { Modal } from '../../components/modal';

type Props = {
	seed: string;
	onClose: () => void;
};

const ShareChatModal = ({ seed, onClose }: Props) => {
	const modalRef = useRef<HTMLDialogElement>(null);
	const [copyStatus, setCopyStatus] = useState('');

	const { url, qrSrc } = useMemo(() => {
		const url = new URL('/chat/join', globalThis.location.origin);
		url.hash = new URLSearchParams({ seed }).toString();

		let qrSrc: string | undefined;
		try {
			const svg = renderSVG(url.href, { border: 4, pixelSize: 1 });
			qrSrc = `data:image/svg+xml,${encodeURIComponent(svg)}`;
		} catch {
			// A long seed phrase can exceed the capacity of a QR code.
		}

		return { url: url.href, qrSrc };
	}, [seed]);

	useLayoutEffect(() => {
		modalRef.current?.showModal();
	}, []);

	const handleCopyInvite = async () => {
		try {
			await navigator.clipboard.writeText(url);
			setCopyStatus('Ссылка скопирована.');
		} catch {
			setCopyStatus('Выделите ссылку и скопируйте её вручную.');
		}
	};

	return (
		<Modal modalRef={modalRef} onClose={onClose}>
			<div class="flex flex-col items-center gap-4">
				<h2 class="text-lg font-bold">Поделиться чатом</h2>
				{qrSrc ? (
					<img
						class="size-64 max-w-full object-contain"
						src={qrSrc}
						alt="QR-код для присоединения к чату"
					/>
				) : (
					<p>Ссылка слишком длинная для QR-кода. Её можно скопировать ниже.</p>
				)}
				<p>У любого, кто получит ссылку или QR-код, будет доступ к чату.</p>
				<div class="join flex w-full">
					<input class="input join-item min-w-0 flex-1" aria-label="Ссылка-приглашение" readOnly value={url} />
					<button type="button" class="btn btn-primary join-item shrink-0" onClick={handleCopyInvite}>
						Скопировать ссылку
					</button>
				</div>
				{copyStatus && <p role="status">{copyStatus}</p>}
				<form method="dialog">
					<button class="btn btn-ghost">Закрыть</button>
				</form>
			</div>
		</Modal>
	);
};

export default ShareChatModal;

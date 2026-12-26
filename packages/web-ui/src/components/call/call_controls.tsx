import { useEffect, useRef, useState } from 'preact/hooks';
import type { useCall } from '../../hooks/use_call.hook';

type Props = {
  call: ReturnType<typeof useCall>;
  name: string;
};

const statusLabel = {
  outgoing: 'Ожидание ответа',
  incoming: 'Входящий звонок',
  connecting: 'Подключение',
  active: 'Голосовой звонок',
};

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    let active = true;
    setBlocked(false);
    element.srcObject = stream;
    void element.play().catch(() => { if (active) setBlocked(true); });

    return () => {
      active = false;
      element.pause();
      element.srcObject = null;
    };
  }, [stream]);

  return (
    <>
      <audio ref={audio} />
      {blocked && (
        <button type="button" class="btn btn-sm" onClick={() => {
          void audio.current?.play().then(() => setBlocked(false)).catch(() => {});
        }}>
          Воспроизвести звук
        </button>
      )}
    </>
  );
}

function CallDuration({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const seconds = Math.max(0, Math.floor((now - startedAt) / 1_000));
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  return <span aria-label="Длительность разговора">{minutes}:{(seconds % 60).toString().padStart(2, '0')}</span>;
}

export function CallControls({ call, name }: Props) {
  const status = call.status.value;
  const stream = call.remoteStream.value;
  const startedAt = call.startedAt.value;
  const error = call.error.value;

  if (status === 'idle') {
    return error ? <p role="alert" class="px-4 py-2 text-sm text-error">{error}</p> : null;
  }

  return (
    <section aria-label="Управление звонком" class="flex flex-wrap items-center gap-2 bg-base-200 px-4 py-2">
      <div role="status" class="mr-auto flex min-w-0 items-center gap-2 text-sm">
        {status === 'connecting' && <span aria-hidden="true" class="loading loading-spinner loading-xs" />}
        <span>{statusLabel[status]}</span>
        <strong class="truncate">{name}</strong>
      </div>
      {status === 'active' && startedAt !== null && <CallDuration startedAt={startedAt} />}
      {status === 'incoming' ? (
        <>
          <button type="button" class="btn btn-sm btn-success" onClick={() => void call.accept()}>Принять</button>
          <button type="button" class="btn btn-sm" onClick={call.reject}>Отклонить</button>
        </>
      ) : (
        <>
          {status === 'active' && (
            <button type="button" class="btn btn-sm" onClick={call.toggleMute}>
              {call.muted.value ? 'Включить микрофон' : 'Выключить микрофон'}
            </button>
          )}
          <button type="button" class="btn btn-sm btn-error" onClick={call.hangup}>
            {status === 'active' ? 'Завершить' : 'Отменить'}
          </button>
        </>
      )}
      {stream && <RemoteAudio stream={stream} />}
    </section>
  );
}

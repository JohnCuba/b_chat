import type { RtcPayload } from '@b_chat/protocol';

type IceCandidate = Extract<RtcPayload, { type: 'ice_candidate' }>['candidate'];

type Options = {
  onCandidate(candidate: IceCandidate): void;
  onStream(stream: MediaStream): void;
  onConnected(): void;
  onFailure(): void;
  configuration?: RTCConfiguration;
};

const maxCandidates = 128;
const disconnectGraceMs = 5_000;

export function createPeerConnection(options: Options) {
  const pc = new RTCPeerConnection(options.configuration);
  const candidates: IceCandidate[] = [];
  let localStream: MediaStream | undefined;
  let disconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const updateState = () => {
    if (disposed) return;
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed' ||
        pc.iceConnectionState === 'failed') {
      options.onFailure();
      return;
    }

    if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
      disconnectTimer ??= setTimeout(options.onFailure, disconnectGraceMs);
      return;
    }

    clearTimeout(disconnectTimer);
    disconnectTimer = undefined;
    if (pc.connectionState === 'connected') options.onConnected();
  };

  pc.onconnectionstatechange = updateState;
  pc.oniceconnectionstatechange = updateState;
  pc.onicecandidate = ({ candidate }) => {
    if (disposed) return;
    options.onCandidate(candidate ? {
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid,
      sdpMLineIndex: candidate.sdpMLineIndex,
      usernameFragment: candidate.usernameFragment ?? null,
    } : null);
  };
  pc.ontrack = ({ streams, track }) => {
    if (!disposed && track.kind === 'audio') {
      options.onStream(streams[0] ?? new MediaStream([track]));
    }
  };

  const acquireMicrophone = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (disposed) {
      for (const track of stream.getTracks()) track.stop();
      return false;
    }
    localStream = stream;
    return true;
  };

  const addLocalTracks = () => {
    if (disposed || !localStream) return;
    for (const track of localStream.getAudioTracks()) pc.addTrack(track, localStream);
  };

  const localDescription = async (type: 'offer' | 'answer') => {
    const description = type === 'offer' ? await pc.createOffer() : await pc.createAnswer();
    if (disposed) return;
    await pc.setLocalDescription(description);
    return pc.localDescription?.sdp;
  };

  const applyCandidate = (candidate: IceCandidate) =>
    pc.addIceCandidate(candidate ?? undefined);

  const setRemoteDescription = async (type: 'offer' | 'answer', sdp: string) => {
    if (disposed) return;
    await pc.setRemoteDescription({ type, sdp });
    for (const candidate of candidates.splice(0)) {
      if (disposed) return;
      await applyCandidate(candidate);
    }
  };

  const addCandidate = async (candidate: IceCandidate) => {
    if (disposed) return;
    if (pc.remoteDescription) {
      await applyCandidate(candidate);
      return;
    }
    if (candidates.length >= maxCandidates) throw new Error('Too many queued ICE candidates');
    candidates.push(candidate);
  };

  const setMuted = (muted: boolean) => {
    for (const track of localStream?.getAudioTracks() ?? []) track.enabled = !muted;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(disconnectTimer);
    candidates.length = 0;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.close();
    for (const track of localStream?.getTracks() ?? []) track.stop();
    localStream = undefined;
  };

  return {
    acquireMicrophone, addLocalTracks, localDescription,
    setRemoteDescription, addCandidate, setMuted, dispose,
  };
}

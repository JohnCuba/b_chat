import { afterEach, expect, test } from 'bun:test';
import { createPeerConnection } from '../src/data/services/webrtc/peer-connection';

const savedPeerConnection = Object.getOwnPropertyDescriptor(globalThis, 'RTCPeerConnection');
const savedMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

afterEach(() => {
  if (savedPeerConnection) {
    Object.defineProperty(globalThis, 'RTCPeerConnection', savedPeerConnection);
  } else {
    Reflect.deleteProperty(globalThis, 'RTCPeerConnection');
  }
  if (savedMediaDevices) {
    Object.defineProperty(navigator, 'mediaDevices', savedMediaDevices);
  } else {
    Reflect.deleteProperty(navigator, 'mediaDevices');
  }
});

function setup() {
  const calls: unknown[] = [];
  class Peer {
    remoteDescription: RTCSessionDescriptionInit | null = null;
    async setRemoteDescription(description: RTCSessionDescriptionInit) {
      this.remoteDescription = description;
      calls.push(description.type);
    }
    async addIceCandidate(candidate?: RTCIceCandidateInit) { calls.push(candidate); }
    close() { calls.push('close'); }
  }

  Object.defineProperty(globalThis, 'RTCPeerConnection', { configurable: true, value: Peer });
  const media = createPeerConnection({
    onCandidate() {}, onConnected() {}, onFailure() {}, onStream() {},
  });
  return { calls, media };
}

test('queues early ICE candidates and applies the end marker after the remote description', async () => {
  const { calls, media } = setup();
  const candidate = { candidate: 'fixture', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: null };
  await media.addCandidate(candidate);
  await media.addCandidate(null);
  expect(calls).toEqual([]);

  await media.setRemoteDescription('offer', 'fixture SDP');
  expect(calls).toEqual(['offer', candidate, undefined]);
  media.dispose();
  media.dispose();
  expect(calls).toEqual(['offer', candidate, undefined, 'close']);
});

test('stops microphone tracks when permission resolves after cancellation', async () => {
  const { calls, media } = setup();
  let resolve!: (stream: MediaStream) => void;
  const stream = new Promise<MediaStream>((done) => { resolve = done; });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => stream },
  });

  const pending = media.acquireMicrophone();
  media.dispose();
  const track = { stop: () => calls.push('stop') };
  resolve({ getTracks: () => [track] } as unknown as MediaStream);
  expect(await pending).toBe(false);
  expect(calls).toEqual(['close', 'stop']);
});

import { expect, test } from 'bun:test';
import { createRtcConfigProvider } from '../src/modules/chat/turn-credentials';

const turnUrl = 'turn:turn.example.org:3478?transport=udp';

test('issues a coturn REST credential tied to the authenticated peer and expiration', () => {
  const provider = createRtcConfigProvider({
    RTC_TURN_URLS: turnUrl,
    RTC_STUN_URLS: 'stun:turn.example.org:3478',
    TURN_SHARED_SECRET: 'fixture-turn-secret-32-characters',
  });

  expect(provider('alice', 'request', 1_700_000_000_000)).toEqual({
    type: 'rtc_config',
    requestId: 'request',
    iceTransportPolicy: 'all',
    cacheForMs: 1_800_000,
    iceServers: [
      { urls: ['stun:turn.example.org:3478'] },
      {
        urls: [turnUrl],
        username: '1700007200:alice',
        credential: 'NGUu712PtPqYxcZ0Xb3n1AP3Beg=',
      },
    ],
  });
});

test('allows direct-only development and rejects incomplete TURN configuration', () => {
  expect(createRtcConfigProvider({})('alice', 'request').iceServers).toEqual([]);
  expect(() => createRtcConfigProvider({ RTC_TURN_URLS: turnUrl })).toThrow('TURN_SHARED_SECRET');
  expect(() => createRtcConfigProvider({ RTC_ICE_TRANSPORT_POLICY: 'relay' })).toThrow('RTC_ICE_TRANSPORT_POLICY');
});

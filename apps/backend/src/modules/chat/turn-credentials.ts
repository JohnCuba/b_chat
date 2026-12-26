import { createHmac } from 'node:crypto';
import { RTC_MAX_CALL_MS } from '@b_chat/protocol';
import type { RtcConfig, RtcIceServer } from '@b_chat/protocol';

// Leave an hour for connection setup, clock skew and TURN refreshes.
const credentialTtlSeconds = RTC_MAX_CALL_MS / 1_000 + 3_600;

type TurnEnv = {
  RTC_STUN_URLS?: string;
  RTC_TURN_URLS?: string;
  TURN_SHARED_SECRET?: string;
  RTC_ICE_TRANSPORT_POLICY?: string;
};

function parseUrls(value: string | undefined, protocol: RegExp, variable: string): string[] {
  const urls = value?.trim() ? value.split(',').map((url) => url.trim()) : [];
  if (urls.some((url) => !protocol.test(url))) {
    throw new Error(`Invalid URL list in ${variable}`);
  }
  return urls;
}

export function createRtcConfigProvider(env: TurnEnv) {
  const stunUrls = parseUrls(env.RTC_STUN_URLS, /^stuns?:[^\s/?#@]+$/, 'RTC_STUN_URLS');
  const turnUrls = parseUrls(
    env.RTC_TURN_URLS, /^turns?:[^\s/?#@]+(?:\?transport=(?:udp|tcp))?$/, 'RTC_TURN_URLS',
  );
  const secret = env.TURN_SHARED_SECRET;
  const iceTransportPolicy = env.RTC_ICE_TRANSPORT_POLICY ?? 'all';

  if (turnUrls.length && (!secret || secret.length < 32 || /\s/.test(secret))) {
    throw new Error('Configured TURN endpoints require a TURN_SHARED_SECRET of at least 32 characters');
  }
  if (iceTransportPolicy !== 'all' && (iceTransportPolicy !== 'relay' || !turnUrls.length)) {
    throw new Error('RTC_ICE_TRANSPORT_POLICY must be all, or relay with a TURN server');
  }

  return (peerId: string, requestId: string, now = Date.now()): RtcConfig => {
    const iceServers: RtcIceServer[] = [];
    if (stunUrls.length) iceServers.push({ urls: stunUrls });
    if (turnUrls.length && secret) {
      const expiration = Math.floor(now / 1_000) + credentialTtlSeconds;
      const username = `${expiration}:${peerId}`;
      const credential = createHmac('sha1', secret).update(username).digest('base64');
      iceServers.push({ urls: turnUrls, username, credential });
    }
    return {
      type: 'rtc_config', requestId, iceTransportPolicy, iceServers,
      cacheForMs: 30 * 60 * 1_000,
    };
  };
}

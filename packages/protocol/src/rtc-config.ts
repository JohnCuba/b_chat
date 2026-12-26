export const RTC_MAX_CALL_MS = 60 * 60 * 1_000;

export type RtcIceServer =
  | { urls: string[] }
  | { urls: string[]; username: string; credential: string };

export type RtcConfig = {
  type: 'rtc_config';
  requestId: string;
  iceServers: RtcIceServer[];
  cacheForMs: number;
  iceTransportPolicy: 'all' | 'relay';
};

export type RtcConfigError = {
  type: 'rtc_config_error';
  requestId: string;
  reason: 'rate_limited';
};

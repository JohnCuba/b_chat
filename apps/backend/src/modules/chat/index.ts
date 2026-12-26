import Elysia, { t } from 'elysia';
import { randomBytes, createHmac, timingSafeEqual } from 'crypto';
import { cron } from '@elysia/cron';
import type {
  ServerMessage,
  ChallengeMessage,
  AuthenticatedMessage,
  ErrorMessage,
  IncomingChatMessage,
  ConnectionsMessage,
} from '@b_chat/protocol';
import {
  RTC_CIPHERTEXT_PATTERN, RTC_ID_PATTERN, RTC_PEER_ID_PATTERN, RTC_SIGNAL_MAX_BYTES,
} from '@b_chat/protocol';
import { logger } from '../../lib/logger';
import { MemoryChatRepository } from './repository';
import { createRtcConfigProvider } from './turn-credentials';

const encode = (msg: ServerMessage) => JSON.stringify(msg);

export const chatModule = () => {
  const chats = new MemoryChatRepository();
  const rtcConfig = createRtcConfigProvider({
    RTC_STUN_URLS: process.env.RTC_STUN_URLS,
    RTC_TURN_URLS: process.env.RTC_TURN_URLS,
    RTC_ICE_TRANSPORT_POLICY: process.env.RTC_ICE_TRANSPORT_POLICY,
    TURN_SHARED_SECRET: process.env.TURN_SHARED_SECRET,
  });
  const recentConfigRequests = new Map<string, number>();
  let configWindowStartedAt = 0;
  let configRequestsInWindow = 0;

  const allowRtcConfig = (peerId: string) => {
    const now = Date.now();
    if (now - (recentConfigRequests.get(peerId) ?? 0) < 1_000) return false;
    if (now - configWindowStartedAt >= 60_000) {
      configWindowStartedAt = now;
      configRequestsInWindow = 0;
    }
    if (configRequestsInWindow >= 600) return false;
    recentConfigRequests.set(peerId, now);
    configRequestsInWindow += 1;
    return true;
  };
  const challengeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const signalRates = new Map<string, { startedAt: number; count: number }>();

  const clearChallenge = (chatId: string, peerId: string) => {
    clearTimeout(challengeTimers.get(peerId));
    challengeTimers.delete(peerId);
    chats.deletePendingChallenge(chatId, peerId);
  };

  const allowSignal = (peerId: string) => {
    const now = Date.now();
    const rate = signalRates.get(peerId);
    if (!rate || now - rate.startedAt >= 10_000) {
      signalRates.set(peerId, { startedAt: now, count: 1 });
      return true;
    }
    // Send at most one rate-limit notification per window.
    rate.count = Math.min(rate.count + 1, 130);
    return rate.count <= 128;
  };

  const broadcast = (chatId: string, message: ServerMessage, except?: string) => {
    const connections = chats.getConnections(chatId);
    if (!connections) return;

    const encoded = encode(message);
    for (const [peerId, conn] of connections) {
      if (peerId !== except) conn.send(encoded);
    }
  };

  return new Elysia({ prefix: '/api' })
    .decorate('chats', chats)
    .post('/chat', ({ body, set, chats }) => {
      const { chatId, authKey } = body;

      if (!chats.create(chatId, authKey)) {
        set.status = 409;
        return { ok: false, error: 'chat_exists' };
      }

      logger.debug({ chatId }, 'chat created');
      return { ok: true };
    }, {
      body: t.Object({
        chatId: t.String({ minLength: 64, maxLength: 64 }),
        authKey: t.String({ minLength: 64, maxLength: 64 }),
      })
    })
    .ws('/chat', {
      beforeHandle({ request, status }) {
        const origin = request.headers.get('origin');
        if (origin === null) return;

        try {
          const site = new URL(origin);
          const local = ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname);
          if (site.host === new URL(request.url).host &&
              (site.protocol === 'https:' || (local && site.protocol === 'http:'))) return;
        } catch {
          return status(403);
        }
        return status(403);
      },

      open(ws) {
        const chatId = ws.data.query.id;
        const chat = ws.data.chats.get(chatId);

        if (!chat) {
          ws.send(encode({ type: 'error', message: 'chat_not_found' } satisfies ErrorMessage));
          ws.close();
          return;
        }

        const nonce = randomBytes(32).toString('hex');
        ws.data.chats.setPendingChallenge(chatId, ws.id, nonce);
        challengeTimers.set(ws.id, setTimeout(() => {
          clearChallenge(chatId, ws.id);
          ws.close(1008, 'Challenge expired');
        }, 10_000));
        ws.send(encode({ type: 'challenge', nonce } satisfies ChallengeMessage));
      },

      message(ws, body) {
        const chatId = ws.data.query.id;
        const chat = ws.data.chats.get(chatId);
        if (!chat) return;

        const pendingNonce = ws.data.chats.getPendingChallenge(chatId, ws.id);

        if (pendingNonce) {
          if (body.type !== 'challenge_response') {
            ws.send(encode({ type: 'error', message: 'expected_challenge_response' } satisfies ErrorMessage));
            return;
          }

          const expected = createHmac('sha256', Buffer.from(chat.authKey, 'hex'))
            .update(pendingNonce)
            .digest('hex');

          const proofBuf = Buffer.from(body.proof, 'hex');
          const expectedBuf = Buffer.from(expected, 'hex');

          if (proofBuf.length !== expectedBuf.length ||
              !timingSafeEqual(proofBuf, expectedBuf)) {
            ws.send(encode({ type: 'error', message: 'auth_failed' } satisfies ErrorMessage));
            ws.close();
            return;
          }

          clearChallenge(chatId, ws.id);
          ws.data.chats.addConnection(chatId, ws.id, ws);
          ws.send(encode({ type: 'authenticated', peerId: ws.id } satisfies AuthenticatedMessage));
          const peers = chats.getPeers(chatId);
          ws.send(encode({ type: 'peers_snapshot', peers: peers.filter((peer) => peer.peerId !== ws.id) }));
          broadcast(chatId, { type: 'peer_joined', peer: { peerId: ws.id } }, ws.id);
          broadcast(chatId, { type: 'connections', count: peers.length });
          return;
        }

        if (!chats.getConnection(chatId, ws.id)) return;

        if (body.type === 'rtc_config_request') {
          const { requestId } = body;
          ws.send(encode(allowRtcConfig(ws.id)
            ? rtcConfig(ws.id, requestId)
            : { type: 'rtc_config_error', requestId, reason: 'rate_limited' }));
          return;
        }

        if (body.type === 'rtc_signal') {
          const { to, callId, messageId, iv, ciphertext } = body;
          if (!allowSignal(ws.id)) {
            if (signalRates.get(ws.id)?.count === 129) {
              ws.send(encode({ type: 'rtc_signal_error', messageId, reason: 'rate_limited' }));
            }
            return;
          }

          const recipient = to === ws.id ? undefined : chats.getConnection(chatId, to);
          if (!recipient) {
            ws.send(encode({ type: 'rtc_signal_error', messageId, reason: 'peer_unavailable' }));
            return;
          }

          recipient.send(encode({
            type: 'rtc_signal', version: 1, from: ws.id, to, callId, messageId, iv, ciphertext,
          }));
          return;
        }

        if (body.type === 'peer_profile') {
          chats.setProfile(chatId, ws.id, body.profile);
          broadcast(chatId, { type: 'peer_profile', peerId: ws.id, profile: body.profile }, ws.id);
        }

        if (body.type === 'message') {
          broadcast(chatId, {
            type: 'message',
            name: body.name,
            text: body.text,
            ts: Date.now(),
          } satisfies IncomingChatMessage, ws.id);
        }
      },

      close(ws) {
        const chatId = ws.data.query.id;
        if (chats.removeConnection(chatId, ws.id)) {
          broadcast(chatId, { type: 'peer_left', peerId: ws.id });
          broadcast(chatId, { type: 'connections', count: chats.getConnections(chatId)?.size ?? 0 });
        }
        clearChallenge(chatId, ws.id);
        signalRates.delete(ws.id);
        recentConfigRequests.delete(ws.id);

        if (ws.data.chats.isEmpty(chatId)) {
          ws.data.chats.delete(chatId);
          logger.debug({ chatId }, 'chat removed (empty)');
        }
      },

      query: t.Object({ id: t.String({ minLength: 64, maxLength: 64 }) }),

      body: t.Union([
        t.Object({
          type: t.Literal('challenge_response'),
          proof: t.String({ minLength: 64, maxLength: 64, pattern: '^[0-9a-f]{64}$' })
        }),
        t.Object({
          type: t.Literal('rtc_config_request'),
          requestId: t.String({ pattern: RTC_ID_PATTERN, minLength: 36, maxLength: 36 }),
        }),
        t.Object({
          type: t.Literal('rtc_signal'),
          version: t.Literal(1),
          to: t.String({ pattern: RTC_PEER_ID_PATTERN, maxLength: 128 }),
          callId: t.String({ pattern: RTC_ID_PATTERN, minLength: 36, maxLength: 36 }),
          messageId: t.String({ pattern: RTC_ID_PATTERN, minLength: 36, maxLength: 36 }),
          iv: t.String({ pattern: '^[0-9a-f]{24}$', minLength: 24, maxLength: 24 }),
          ciphertext: t.String({ pattern: RTC_CIPHERTEXT_PATTERN, minLength: 32, maxLength: RTC_SIGNAL_MAX_BYTES * 2 }),
        }),
        t.Object({
          type: t.Literal('peer_profile'),
          profile: t.String({ minLength: 1, maxLength: 4096 }),
        }),
        t.Object({
          type: t.Literal('message'),
          name: t.String(),
          text: t.String(),
        }),
      ]),
    })
    .use(
      cron({
        name: 'connections',
        pattern: '*/10 * * * * *',
        run() {
          const allConnections = chats.getAllChatConnections();
          for (const [, connections] of allConnections) {
            const msg = encode({ type: 'connections', count: connections.size } satisfies ConnectionsMessage);
            for (const [, conn] of connections) {
              conn.send(msg);
            }
          }
        }
      })
    );
}

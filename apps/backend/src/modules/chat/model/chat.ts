import type { ServerWebSocket } from "elysia/ws/bun";

import type { Peer } from '@b_chat/protocol';

export interface Chat {
  authKey: string;
}

export interface ChatEntry extends Chat {
  connections: Map<string, ServerWebSocket<unknown>>;
  profiles: Map<string, string>;
  pendingChallenges: Map<string, string>;
}

export interface ChatRepository {
  create(chatId: string, authKey: string): boolean;
  get(chatId: string): Chat | undefined;
  exists(chatId: string): boolean;
  delete(chatId: string): void;

  addConnection(chatId: string, connId: string, ws: ServerWebSocket<unknown>): void;
  removeConnection(chatId: string, connId: string): boolean;
  getConnection(chatId: string, connId: string): ServerWebSocket<unknown> | undefined;
  getPeers(chatId: string): Peer[];
  setProfile(chatId: string, connId: string, profile: string): void;
  getConnections(chatId: string): Map<string, ServerWebSocket<unknown>> | undefined;

  setPendingChallenge(chatId: string, connId: string, nonce: string): void;
  getPendingChallenge(chatId: string, connId: string): string | undefined;
  deletePendingChallenge(chatId: string, connId: string): void;

  isEmpty(chatId: string): boolean;

  getAllChatConnections(): Map<string, Map<string, ServerWebSocket<unknown>>>;
}

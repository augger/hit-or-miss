/** Socket.IO client: one shared connection, typed with the shared event maps. */
import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, JoinAck, ServerToClient } from '../../shared/types';
import { store } from './storage';

export type GameSocket = Socket<ServerToClient, ClientToServer>;

let socket: GameSocket | null = null;

/** Lazily connect (same origin: Vite proxies /socket.io in dev). */
export function getSocket(): GameSocket {
  if (!socket) socket = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  return socket;
}

type AckEvent = 'room:create' | 'room:join' | 'room:rejoin';

/** Emit an event that expects a JoinAck, with a timeout. */
export function request(ev: AckEvent, payload: object, ms = 8000): Promise<JoinAck> {
  const s = getSocket();
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: "Can't reach the server. Check your connection." }), ms);
    const done = (a: JoinAck) => {
      clearTimeout(timer);
      if (a.ok && a.code && a.playerId && a.token) store.setSession({ code: a.code, playerId: a.playerId, token: a.token });
      resolve(a);
    };
    // The payload shapes are checked at the call sites; the server validates everything anyway.
    (s.emit as (e: string, p: object, cb: (a: JoinAck) => void) => void)(ev, payload, done);
  });
}

/** Try to get back into the room saved in localStorage. */
export async function rejoinSaved(): Promise<JoinAck> {
  const sess = store.session();
  if (!sess) return { ok: false };
  const ack = await request('room:rejoin', sess, 5000);
  if (!ack.ok) store.setSession(null);
  return ack;
}

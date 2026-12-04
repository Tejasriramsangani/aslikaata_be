import { createServer, Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { Server } from 'socket.io';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RealtimeGateway } from '../src/modules/realtime/realtime.gateway.js';

// The customer application already provides the Socket.IO client; no network installation is needed.
const requireCustomer = createRequire(new URL('../../customerApp_fe/package.json', import.meta.url));
const { io } = requireCustomer('socket.io-client');
const pickupId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ownerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const otherId = 'cccccccccccccccccccccccc';
const sessionId = 'dddddddddddddddddddddddd';
const query = (value: unknown) => ({ select: () => ({ lean: async () => value }) });

describe('pickup room with real Socket.IO connections', () => {
  let http: HttpServer;
  let server: Server;
  const clients: any[] = [];
  afterEach(async () => {
    for (const client of clients.splice(0)) client.disconnect();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (http?.listening) await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  it('authorizes joins and forces fresh authorization after reconnect', async () => {
    const jwt = { verify: vi.fn((token: string) => ({ sub: token === 'owner' ? ownerId : otherId, roles: ['CUSTOMER'], sessionId, exp: Math.floor(Date.now() / 1000) + 600 })) };
    const pickup = { findById: () => query({ customerId: ownerId }) };
    const user = { findById: () => query({ status: 'ACTIVE', roles: ['CUSTOMER'] }) };
    let sessionActive = true;
    const session = { findOne: () => {
      const now = new Date();
      return query(sessionActive ? {
        _id: sessionId,
        sessionRole: 'CUSTOMER',
        familyCreatedAt: now,
        lastActivityAt: now,
        absoluteExpiresAt: new Date(now.getTime() + 60 * 60_000),
        expiresAt: new Date(now.getTime() + 60 * 60_000),
      } : null);
    } };
    const gateway = new RealtimeGateway(jwt as any, { get: () => undefined, getOrThrow: () => 'secret' } as any, pickup as any, {} as any, user as any, {} as any, session as any);
    http = createServer();
    server = new Server(http);
    gateway.server = server;
    server.on('connection', async (socket) => {
      await gateway.handleConnection(socket as any);
      socket.on('join_pickup_room', async (payload, callback) => callback(await gateway.handleJoinPickupRoom(socket as any, payload)));
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    const address = http.address();
    if (!address || typeof address === 'string') throw new Error('No local port');
    const connect = async (token: string) => {
      const client = io(`http://127.0.0.1:${address.port}`, { auth: { token }, reconnection: false, forceNew: true });
      clients.push(client);
      await new Promise<void>((resolve, reject) => { client.once('connect', resolve); client.once('connect_error', reject); });
      return client;
    };
    const owner = await connect('owner');
    const other = await connect('other');
    const join = (client: any, id: string) => new Promise<any>((resolve) => client.emit('join_pickup_room', { pickupId: id }, resolve));
    expect((await join(owner, pickupId)).success).toBe(true);
    expect((await join(other, pickupId)).success).toBe(false);
    expect((await join(owner, 'admin:dashboard')).success).toBe(false);
    const received = vi.fn();
    owner.on('pickup.status_changed', received);
    await gateway.emitToPickup(pickupId, 'pickup.status_changed', { pickupId });
    await vi.waitFor(() => expect(received).toHaveBeenCalledOnce());
    owner.disconnect();
    sessionActive = false;
    const reconnected = await connect('owner');
    await vi.waitFor(() => expect(reconnected.connected).toBe(false));
  }, 10000);
});

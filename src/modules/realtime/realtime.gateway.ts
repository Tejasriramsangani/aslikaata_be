import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeProfileDocument, EmployeeStatus } from '../employees/schemas/employee-profile.schema.js';
import { User, UserDocument, UserStatus } from '../identity/schemas/user.schema.js';
import { AdminCredential, AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { isStaffRole, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { Session, SessionDocument } from '../identity/schemas/session.schema.js';

import { UserRole } from '../../common/decorators/roles.decorator.js';
import type { JwtPayload } from '../identity/strategies/jwt.strategy.js';
import { corsOriginCallback, socketOriginCallback } from '../../common/config/cors-origins.js';

export interface AuthenticatedSocket extends Socket {
  data: {
    user?: {
      userId: string;
      mobile?: string;
      email?: string;
      roles: string[];
      sessionId?: string;
    };
  };
}

@WebSocketGateway({
  cors: {
    origin: corsOriginCallback,
    credentials: true,
  },
  allowRequest: socketOriginCallback,
})
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectModel(Pickup.name) private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employeeModel: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(AdminCredential.name) private readonly adminModel: Model<AdminCredentialDocument>,
    @InjectModel(Session.name) private readonly sessionModel: Model<SessionDocument>,
  ) {}

  private validPickupId(value: unknown): value is string {
    return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
  }

  private async currentIdentity(client: AuthenticatedSocket): Promise<{ userId: string; roles: UserRole[]; staff: boolean } | null> {
    try {
      const header = client.handshake.auth?.token || client.handshake.headers?.authorization;
      if (typeof header !== 'string') return null;
      const token = header.startsWith('Bearer ') ? header.slice(7) : header;
      const decoded = this.jwtService.verify<JwtPayload>(token, { secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET') });
      if (!decoded.sub || !Array.isArray(decoded.roles) || !decoded.sessionId || !/^[a-f\d]{24}$/i.test(decoded.sessionId)) return null;
      const session = await this.sessionModel.findOne({ _id: decoded.sessionId, userId: decoded.sub, revokedAt: null, expiresAt: { $gt: new Date() } }).select('_id').lean();
      const user = await this.userModel.findById(decoded.sub).select('roles status').lean();
      if (!session || !user || user.status !== UserStatus.ACTIVE || !Array.isArray(user.roles)) return null;
      const roles = user.roles.filter((role) => decoded.roles.includes(role));
      if (!roles.length) return null;
      const admin = roles.includes(UserRole.ADMIN) ? await this.adminModel.findOne({ userId: decoded.sub }).select('role').lean() : null;
      return { userId: decoded.sub, roles, staff: !!admin && isStaffRole(admin.role) };
    } catch {
      return null;
    }
  }

  private async canViewPickup(client: AuthenticatedSocket, pickupId: string): Promise<boolean> {
    try {
      if (!this.validPickupId(pickupId) || !client.data.user) return false;
      const identity = await this.currentIdentity(client);
      if (!identity || identity.userId !== client.data.user.userId) return false;
      const pickup = await this.pickupModel.findById(pickupId).select('customerId assignment.employeeProfileId').lean();
      if (!pickup) return false;
      const hasRole = (role: UserRole) => identity.roles.includes(role);
      if (hasRole(UserRole.CUSTOMER) && String(pickup.customerId) === identity.userId) return true;
      if (hasRole(UserRole.EMPLOYEE) && pickup.assignment?.employeeProfileId) {
        const employee = await this.employeeModel.findOne({ userId: identity.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
        if (employee && String(employee._id) === String(pickup.assignment.employeeProfileId)) return true;
      }
      if (hasRole(UserRole.ADMIN)) {
        if (identity.staff) return true;
      }
    } catch {
      // Invalid token, lookup errors and missing records all fail closed.
    }
    return false;
  }

  private pickupEventPayload(pickupId: string, event: string, payload: any) {
    if (event === 'employee.location') {
      return { pickupId, ...(payload?.coordinates != null && { coordinates: payload.coordinates }), ...(payload?.updatedAt != null && { updatedAt: payload.updatedAt }) };
    }
    if (event === 'pickup.status_changed') {
      return { pickupId, toStatus: payload?.toStatus, status: payload?.status, action: payload?.action, newStatus: payload?.newStatus };
    }
    return { pickupId };
  }

  private async canReceiveLocation(client: AuthenticatedSocket, pickupId: string, adminOnly = false): Promise<boolean> {
    try {
      const identity = await this.currentIdentity(client);
      if (!identity || identity.userId !== client.data.user?.userId || !this.validPickupId(pickupId)) return false;
      const pickup = await this.pickupModel.findById(pickupId).select('customerId assignment.employeeProfileId status').lean();
      if (!pickup || pickup.status !== 'ON_THE_WAY') return false;
      if (identity.roles.includes(UserRole.ADMIN) && identity.staff) {
        const admin = await this.adminModel.findOne({ userId: identity.userId }).select('role').lean();
        if (admin && [StaffRole.SUPER_ADMIN, StaffRole.DISPATCHER].includes(admin.role as StaffRole)) return true;
      }
      if (adminOnly) return false;
      if (identity.roles.includes(UserRole.CUSTOMER) && String(pickup.customerId) === identity.userId) return true;
      if (identity.roles.includes(UserRole.EMPLOYEE) && pickup.assignment?.employeeProfileId) {
        const employee = await this.employeeModel.findOne({ userId: identity.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
        return !!employee && String(employee._id) === String(pickup.assignment.employeeProfileId);
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Initializes Redis pub/sub adapter when Redis configuration is present (Task 6.1.1).
   * Gracefully falls back to default in-memory adapter for local dev / testing.
   */
  async afterInit(server: Server) {
    const redisHost = this.configService.get<string>('REDIS_HOST');
    const redisPort = this.configService.get<number>('REDIS_PORT');
    const redisUrl = this.configService.get<string>('REDIS_URL');

    if (redisUrl || (redisHost && redisPort)) {
      let pubClient: Redis | null = null;
      let subClient: Redis | null = null;
      try {
        const redisOptions = {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          retryStrategy: () => null, // Do not infinite retry if Redis is offline
        };

        pubClient = redisUrl
          ? new Redis(redisUrl, redisOptions)
          : new Redis({ host: redisHost, port: Number(redisPort), ...redisOptions });
        
        // Prevent unhandled error event noise
        pubClient.on('error', () => {});

        await pubClient.connect();
        subClient = pubClient.duplicate();
        subClient.on('error', () => {});
        await subClient.connect();

        server.adapter(createAdapter(pubClient, subClient));
        this.logger.log('Redis Pub/Sub adapter successfully mounted for multi-instance Socket.IO');
      } catch (err: any) {
        pubClient?.disconnect();
        subClient?.disconnect();
        this.logger.warn(`Redis connection failed (${err.message}). Continuing with in-memory adapter.`);
      }
    } else {
      this.logger.log('No REDIS_URL or REDIS_HOST provided. RealtimeGateway using in-memory adapter.');
    }
  }

  /**
   * Sockets authenticate with the exact same JWT as the REST API (Section 8 / Task 6.1.2).
   */
  async handleConnection(client: AuthenticatedSocket) {
    try {
      const authHeader =
        client.handshake.auth?.token || client.handshake.headers?.authorization;

      if (!authHeader) {
        // No anonymous sockets: every connection must present a valid access token.
        throw new Error('Missing access token');
      }

      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;

      const secret = this.configService.get<string>('JWT_ACCESS_SECRET');

      const decoded = this.jwtService.verify<JwtPayload>(token, { secret });
      const identity = await this.currentIdentity(client);
      if (!identity || identity.userId !== decoded.sub) throw new Error('Invalid session');
      client.data.user = {
        userId: decoded.sub,
        mobile: decoded.mobile,
        email: decoded.email,
        roles: identity.roles,
        sessionId: decoded.sessionId,
      };

      const { userId, roles } = client.data.user;

      // Task 6.1.3: Strict room membership
      // Join default user-specific room: user:{id}
      client.join(`user:${userId}`);

      // If employee, join employee room: employee:{id}
      if (roles.includes(UserRole.EMPLOYEE)) {
        const employee = await this.employeeModel.findOne({ userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
        if (employee) client.join(`employee:${userId}`);
      }

      // If admin staff (a real staff role, not just the ADMIN flag), join admin queue and
      // dashboard rooms: admin:queue, admin:dashboard
      if (roles.includes(UserRole.ADMIN) && identity.staff) {
        client.join('admin:queue');
        client.join('admin:dashboard');
      }

      this.logger.log(`Socket connected & authenticated: ${client.id} (User: ${userId}, Roles: ${roles.join(',')})`);
    } catch (err: any) {
      this.logger.warn(`Socket authentication failed for ${client.id}: ${err.message}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    this.logger.log(`Socket disconnected: ${client.id}`);
  }

  /**
   * Client requests to join a pickup room (pickup:{id}) (Task 6.1.3).
   * Verified by authentication context.
   */
  @SubscribeMessage('join_pickup_room')
  async handleJoinPickupRoom(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { pickupId: string },
  ) {
    if (!await this.canViewPickup(client, data?.pickupId)) return { success: false, error: 'Access denied' };

    const roomName = `pickup:${data.pickupId}`;
    await client.join(roomName);
    this.logger.log(`Authorized socket joined room ${roomName}`);
    return { success: true, room: roomName };
  }

  @SubscribeMessage('leave_pickup_room')
  handleLeavePickupRoom(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { pickupId: string },
  ) {
    if (this.validPickupId(data?.pickupId)) {
      const roomName = `pickup:${data.pickupId}`;
      client.leave(roomName);
      return { success: true, room: roomName };
    }
    return { success: false };
  }

  // --- Task 6.2.1: Real-time Event Broadcasters ---

  async emitToPickup(pickupId: string, event: string, payload: any) {
    if (!this.server || !this.validPickupId(pickupId)) return;
    try {
      const sockets = await this.server.in(`pickup:${pickupId}`).fetchSockets();
      await Promise.all(sockets.map(async (socket) => {
        const client = socket as unknown as AuthenticatedSocket;
        const allowed = event === 'employee.location' ? await this.canReceiveLocation(client, pickupId) : await this.canViewPickup(client, pickupId);
        if (allowed) socket.emit(event, this.pickupEventPayload(pickupId, event, payload));
        else await socket.leave(`pickup:${pickupId}`);
      }));
    } catch (error) {
      this.logger.error('Unable to authorize pickup event delivery', error instanceof Error ? error.message : undefined);
    }
  }

  private async emitAuthorizedRoom(room: string, event: string, payload: any, kind: 'user' | 'employee' | 'admin', target?: string) {
    if (!this.server) return;
    try {
      const sockets = await this.server.in(room).fetchSockets();
      await Promise.all(sockets.map(async (socket) => {
        const client = socket as unknown as AuthenticatedSocket;
        const identity = await this.currentIdentity(client);
        let allowed = !!identity && identity.userId === client.data.user?.userId;
        if (allowed && kind !== 'admin') allowed = identity!.userId === target;
        if (allowed && kind === 'admin') allowed = identity!.roles.includes(UserRole.ADMIN) && identity!.staff;
        if (allowed && kind === 'employee') {
          allowed = identity!.roles.includes(UserRole.EMPLOYEE) && !!await this.employeeModel.findOne({ userId: identity!.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
        }
        const pickupId = payload?.pickupId ?? payload?.data?.pickupId;
        if (allowed && kind === 'admin' && event === 'employee.location') allowed = await this.canReceiveLocation(client, pickupId, true);
        if (allowed && pickupId != null) {
          if (kind === 'employee') {
            const employee = await this.employeeModel.findOne({ userId: identity!.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
            const pickup = this.validPickupId(pickupId) ? await this.pickupModel.findById(pickupId).select('assignment.employeeProfileId').lean() : null;
            allowed = !!employee && !!pickup?.assignment?.employeeProfileId && String(employee._id) === String(pickup.assignment.employeeProfileId);
          } else {
            allowed = await this.canViewPickup(client, pickupId);
          }
        }
        // Picker-request queue events are also used by staff who may see the badge but
        // cannot view applicant details. These events only trigger an authorized refetch.
        const safePayload = kind === 'admin'
          ? (pickupId && this.validPickupId(pickupId) ? this.pickupEventPayload(pickupId, event, payload) : {})
          : payload;
        if (allowed) socket.emit(event, safePayload);
        else await socket.leave(room);
      }));
    } catch {
      this.logger.error('Unable to authorize realtime room delivery');
    }
  }

  emitToUser(userId: string, event: string, payload: any) { return this.emitAuthorizedRoom(`user:${userId}`, event, payload, 'user', userId); }
  emitToEmployee(userId: string, event: string, payload: any) { return this.emitAuthorizedRoom(`employee:${userId}`, event, payload, 'employee', userId); }
  emitToAdminQueue(event: string, payload: any) { return this.emitAuthorizedRoom('admin:queue', event, payload, 'admin'); }
  emitToAdminDashboard(event: string, payload: any) { return this.emitAuthorizedRoom('admin:dashboard', event, payload, 'admin'); }

  /**
   * Broadcasts live employee GPS location:
   * Dispatched to customer only while ON_THE_WAY, and always to admin dashboard (Section 8).
   */
  async emitEmployeeLocation(pickupId: string, locationData: any) {
    if (this.server) {
      await this.emitToPickup(pickupId, 'employee.location', locationData);
      await this.emitToAdminDashboard('employee.location', { pickupId, ...locationData });
    }
  }

  async notifyPickupStatusChanged(pickupId: string, newStatus: string, message?: string) {
    if (this.server) {
      await this.emitToPickup(pickupId, 'pickup.status_changed', { pickupId, newStatus, message });
      await this.emitToAdminDashboard('pickup.status_changed', { pickupId, newStatus, message });
    }
  }

  notifyUnassignedAlert(pickupCode: string, reason: string) {
    if (this.server) {
      void this.emitToAdminQueue('pickup.unassigned', { pickupCode, reason, alertAt: new Date() });
      void this.emitToAdminDashboard('pickup.unassigned', { pickupCode, reason, alertAt: new Date() });
    }
  }
}

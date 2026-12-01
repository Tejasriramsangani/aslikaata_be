var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var RealtimeGateway_1;
import { WebSocketGateway, WebSocketServer, SubscribeMessage, ConnectedSocket, MessageBody, } from '@nestjs/websockets';
import { Server } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeStatus } from '../employees/schemas/employee-profile.schema.js';
import { User, UserStatus } from '../identity/schemas/user.schema.js';
import { AdminCredential } from '../identity/schemas/admin-credential.schema.js';
import { isStaffRole, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { Session } from '../identity/schemas/session.schema.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
let RealtimeGateway = RealtimeGateway_1 = class RealtimeGateway {
    jwtService;
    configService;
    pickupModel;
    employeeModel;
    userModel;
    adminModel;
    sessionModel;
    server;
    logger = new Logger(RealtimeGateway_1.name);
    constructor(jwtService, configService, pickupModel, employeeModel, userModel, adminModel, sessionModel) {
        this.jwtService = jwtService;
        this.configService = configService;
        this.pickupModel = pickupModel;
        this.employeeModel = employeeModel;
        this.userModel = userModel;
        this.adminModel = adminModel;
        this.sessionModel = sessionModel;
    }
    validPickupId(value) {
        return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
    }
    async currentIdentity(client) {
        try {
            const header = client.handshake.auth?.token || client.handshake.headers?.authorization;
            if (typeof header !== 'string')
                return null;
            const token = header.startsWith('Bearer ') ? header.slice(7) : header;
            const decoded = this.jwtService.verify(token, { secret: this.configService.getOrThrow('JWT_ACCESS_SECRET') });
            if (!decoded.sub || !Array.isArray(decoded.roles) || !decoded.sessionId || !/^[a-f\d]{24}$/i.test(decoded.sessionId))
                return null;
            const session = await this.sessionModel.findOne({ _id: decoded.sessionId, userId: decoded.sub, revokedAt: null, expiresAt: { $gt: new Date() } }).select('_id').lean();
            const user = await this.userModel.findById(decoded.sub).select('roles status').lean();
            if (!session || !user || user.status !== UserStatus.ACTIVE || !Array.isArray(user.roles))
                return null;
            const roles = user.roles.filter((role) => decoded.roles.includes(role));
            if (!roles.length)
                return null;
            const admin = roles.includes(UserRole.ADMIN) ? await this.adminModel.findOne({ userId: decoded.sub }).select('role').lean() : null;
            return { userId: decoded.sub, roles, staff: !!admin && isStaffRole(admin.role) };
        }
        catch {
            return null;
        }
    }
    async canViewPickup(client, pickupId) {
        try {
            if (!this.validPickupId(pickupId) || !client.data.user)
                return false;
            const identity = await this.currentIdentity(client);
            if (!identity || identity.userId !== client.data.user.userId)
                return false;
            const pickup = await this.pickupModel.findById(pickupId).select('customerId assignment.employeeProfileId').lean();
            if (!pickup)
                return false;
            const hasRole = (role) => identity.roles.includes(role);
            if (hasRole(UserRole.CUSTOMER) && String(pickup.customerId) === identity.userId)
                return true;
            if (hasRole(UserRole.EMPLOYEE) && pickup.assignment?.employeeProfileId) {
                const employee = await this.employeeModel.findOne({ userId: identity.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
                if (employee && String(employee._id) === String(pickup.assignment.employeeProfileId))
                    return true;
            }
            if (hasRole(UserRole.ADMIN)) {
                if (identity.staff)
                    return true;
            }
        }
        catch {
        }
        return false;
    }
    pickupEventPayload(pickupId, event, payload) {
        if (event === 'employee.location') {
            return { pickupId, ...(payload?.coordinates != null && { coordinates: payload.coordinates }), ...(payload?.updatedAt != null && { updatedAt: payload.updatedAt }) };
        }
        if (event === 'pickup.status_changed') {
            return { pickupId, toStatus: payload?.toStatus, status: payload?.status, action: payload?.action, newStatus: payload?.newStatus };
        }
        return { pickupId };
    }
    async canReceiveLocation(client, pickupId, adminOnly = false) {
        try {
            const identity = await this.currentIdentity(client);
            if (!identity || identity.userId !== client.data.user?.userId || !this.validPickupId(pickupId))
                return false;
            const pickup = await this.pickupModel.findById(pickupId).select('customerId assignment.employeeProfileId status').lean();
            if (!pickup || pickup.status !== 'ON_THE_WAY')
                return false;
            if (identity.roles.includes(UserRole.ADMIN) && identity.staff) {
                const admin = await this.adminModel.findOne({ userId: identity.userId }).select('role').lean();
                if (admin && [StaffRole.SUPER_ADMIN, StaffRole.DISPATCHER].includes(admin.role))
                    return true;
            }
            if (adminOnly)
                return false;
            if (identity.roles.includes(UserRole.CUSTOMER) && String(pickup.customerId) === identity.userId)
                return true;
            if (identity.roles.includes(UserRole.EMPLOYEE) && pickup.assignment?.employeeProfileId) {
                const employee = await this.employeeModel.findOne({ userId: identity.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
                return !!employee && String(employee._id) === String(pickup.assignment.employeeProfileId);
            }
            return false;
        }
        catch {
            return false;
        }
    }
    async afterInit(server) {
        const redisHost = this.configService.get('REDIS_HOST');
        const redisPort = this.configService.get('REDIS_PORT');
        const redisUrl = this.configService.get('REDIS_URL');
        if (redisUrl || (redisHost && redisPort)) {
            let pubClient = null;
            let subClient = null;
            try {
                const redisOptions = {
                    lazyConnect: true,
                    maxRetriesPerRequest: 1,
                    retryStrategy: () => null,
                };
                pubClient = redisUrl
                    ? new Redis(redisUrl, redisOptions)
                    : new Redis({ host: redisHost, port: Number(redisPort), ...redisOptions });
                pubClient.on('error', () => { });
                await pubClient.connect();
                subClient = pubClient.duplicate();
                subClient.on('error', () => { });
                await subClient.connect();
                server.adapter(createAdapter(pubClient, subClient));
                this.logger.log('Redis Pub/Sub adapter successfully mounted for multi-instance Socket.IO');
            }
            catch (err) {
                pubClient?.disconnect();
                subClient?.disconnect();
                this.logger.warn(`Redis connection failed (${err.message}). Continuing with in-memory adapter.`);
            }
        }
        else {
            this.logger.log('No REDIS_URL or REDIS_HOST provided. RealtimeGateway using in-memory adapter.');
        }
    }
    async handleConnection(client) {
        try {
            const authHeader = client.handshake.auth?.token || client.handshake.headers?.authorization;
            if (!authHeader) {
                throw new Error('Missing access token');
            }
            const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
            const secret = this.configService.get('JWT_ACCESS_SECRET');
            const decoded = this.jwtService.verify(token, { secret });
            const identity = await this.currentIdentity(client);
            if (!identity || identity.userId !== decoded.sub)
                throw new Error('Invalid session');
            client.data.user = {
                userId: decoded.sub,
                mobile: decoded.mobile,
                email: decoded.email,
                roles: identity.roles,
                sessionId: decoded.sessionId,
            };
            const { userId, roles } = client.data.user;
            client.join(`user:${userId}`);
            if (roles.includes(UserRole.EMPLOYEE)) {
                const employee = await this.employeeModel.findOne({ userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
                if (employee)
                    client.join(`employee:${userId}`);
            }
            if (roles.includes(UserRole.ADMIN) && identity.staff) {
                client.join('admin:queue');
                client.join('admin:dashboard');
            }
            this.logger.log(`Socket connected & authenticated: ${client.id} (User: ${userId}, Roles: ${roles.join(',')})`);
        }
        catch (err) {
            this.logger.warn(`Socket authentication failed for ${client.id}: ${err.message}`);
            client.disconnect();
        }
    }
    handleDisconnect(client) {
        this.logger.log(`Socket disconnected: ${client.id}`);
    }
    async handleJoinPickupRoom(client, data) {
        if (!await this.canViewPickup(client, data?.pickupId))
            return { success: false, error: 'Access denied' };
        const roomName = `pickup:${data.pickupId}`;
        await client.join(roomName);
        this.logger.log(`Authorized socket joined room ${roomName}`);
        return { success: true, room: roomName };
    }
    handleLeavePickupRoom(client, data) {
        if (this.validPickupId(data?.pickupId)) {
            const roomName = `pickup:${data.pickupId}`;
            client.leave(roomName);
            return { success: true, room: roomName };
        }
        return { success: false };
    }
    async emitToPickup(pickupId, event, payload) {
        if (!this.server || !this.validPickupId(pickupId))
            return;
        try {
            const sockets = await this.server.in(`pickup:${pickupId}`).fetchSockets();
            await Promise.all(sockets.map(async (socket) => {
                const client = socket;
                const allowed = event === 'employee.location' ? await this.canReceiveLocation(client, pickupId) : await this.canViewPickup(client, pickupId);
                if (allowed)
                    socket.emit(event, this.pickupEventPayload(pickupId, event, payload));
                else
                    await socket.leave(`pickup:${pickupId}`);
            }));
        }
        catch (error) {
            this.logger.error('Unable to authorize pickup event delivery', error instanceof Error ? error.message : undefined);
        }
    }
    async emitAuthorizedRoom(room, event, payload, kind, target) {
        if (!this.server)
            return;
        try {
            const sockets = await this.server.in(room).fetchSockets();
            await Promise.all(sockets.map(async (socket) => {
                const client = socket;
                const identity = await this.currentIdentity(client);
                let allowed = !!identity && identity.userId === client.data.user?.userId;
                if (allowed && kind !== 'admin')
                    allowed = identity.userId === target;
                if (allowed && kind === 'admin')
                    allowed = identity.roles.includes(UserRole.ADMIN) && identity.staff;
                if (allowed && kind === 'employee') {
                    allowed = identity.roles.includes(UserRole.EMPLOYEE) && !!await this.employeeModel.findOne({ userId: identity.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
                }
                const pickupId = payload?.pickupId ?? payload?.data?.pickupId;
                if (allowed && kind === 'admin' && event === 'employee.location')
                    allowed = await this.canReceiveLocation(client, pickupId, true);
                if (allowed && pickupId != null) {
                    if (kind === 'employee') {
                        const employee = await this.employeeModel.findOne({ userId: identity.userId, status: EmployeeStatus.APPROVED }).select('_id').lean();
                        const pickup = this.validPickupId(pickupId) ? await this.pickupModel.findById(pickupId).select('assignment.employeeProfileId').lean() : null;
                        allowed = !!employee && !!pickup?.assignment?.employeeProfileId && String(employee._id) === String(pickup.assignment.employeeProfileId);
                    }
                    else {
                        allowed = await this.canViewPickup(client, pickupId);
                    }
                }
                const safePayload = kind === 'admin'
                    ? (pickupId && this.validPickupId(pickupId) ? this.pickupEventPayload(pickupId, event, payload) : {})
                    : payload;
                if (allowed)
                    socket.emit(event, safePayload);
                else
                    await socket.leave(room);
            }));
        }
        catch {
            this.logger.error('Unable to authorize realtime room delivery');
        }
    }
    emitToUser(userId, event, payload) { return this.emitAuthorizedRoom(`user:${userId}`, event, payload, 'user', userId); }
    emitToEmployee(userId, event, payload) { return this.emitAuthorizedRoom(`employee:${userId}`, event, payload, 'employee', userId); }
    emitToAdminQueue(event, payload) { return this.emitAuthorizedRoom('admin:queue', event, payload, 'admin'); }
    emitToAdminDashboard(event, payload) { return this.emitAuthorizedRoom('admin:dashboard', event, payload, 'admin'); }
    async emitEmployeeLocation(pickupId, locationData) {
        if (this.server) {
            await this.emitToPickup(pickupId, 'employee.location', locationData);
            await this.emitToAdminDashboard('employee.location', { pickupId, ...locationData });
        }
    }
    async notifyPickupStatusChanged(pickupId, newStatus, message) {
        if (this.server) {
            await this.emitToPickup(pickupId, 'pickup.status_changed', { pickupId, newStatus, message });
            await this.emitToAdminDashboard('pickup.status_changed', { pickupId, newStatus, message });
        }
    }
    notifyUnassignedAlert(pickupCode, reason) {
        if (this.server) {
            void this.emitToAdminQueue('pickup.unassigned', { pickupCode, reason, alertAt: new Date() });
            void this.emitToAdminDashboard('pickup.unassigned', { pickupCode, reason, alertAt: new Date() });
        }
    }
};
__decorate([
    WebSocketServer(),
    __metadata("design:type", Server)
], RealtimeGateway.prototype, "server", void 0);
__decorate([
    SubscribeMessage('join_pickup_room'),
    __param(0, ConnectedSocket()),
    __param(1, MessageBody()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], RealtimeGateway.prototype, "handleJoinPickupRoom", null);
__decorate([
    SubscribeMessage('leave_pickup_room'),
    __param(0, ConnectedSocket()),
    __param(1, MessageBody()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], RealtimeGateway.prototype, "handleLeavePickupRoom", null);
RealtimeGateway = RealtimeGateway_1 = __decorate([
    WebSocketGateway({
        cors: {
            origin: '*',
            credentials: true,
        },
    }),
    __param(2, InjectModel(Pickup.name)),
    __param(3, InjectModel(EmployeeProfile.name)),
    __param(4, InjectModel(User.name)),
    __param(5, InjectModel(AdminCredential.name)),
    __param(6, InjectModel(Session.name)),
    __metadata("design:paramtypes", [JwtService,
        ConfigService,
        Model,
        Model,
        Model,
        Model,
        Model])
], RealtimeGateway);
export { RealtimeGateway };
//# sourceMappingURL=realtime.gateway.js.map
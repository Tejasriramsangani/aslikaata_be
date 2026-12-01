import { OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { UserDocument } from '../identity/schemas/user.schema.js';
import { AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { SessionDocument } from '../identity/schemas/session.schema.js';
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
export declare class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit {
    private readonly jwtService;
    private readonly configService;
    private readonly pickupModel;
    private readonly employeeModel;
    private readonly userModel;
    private readonly adminModel;
    private readonly sessionModel;
    server: Server;
    private readonly logger;
    constructor(jwtService: JwtService, configService: ConfigService, pickupModel: Model<PickupDocument>, employeeModel: Model<EmployeeProfileDocument>, userModel: Model<UserDocument>, adminModel: Model<AdminCredentialDocument>, sessionModel: Model<SessionDocument>);
    private validPickupId;
    private currentIdentity;
    private canViewPickup;
    private pickupEventPayload;
    private canReceiveLocation;
    afterInit(server: Server): Promise<void>;
    handleConnection(client: AuthenticatedSocket): Promise<void>;
    handleDisconnect(client: AuthenticatedSocket): void;
    handleJoinPickupRoom(client: AuthenticatedSocket, data: {
        pickupId: string;
    }): Promise<{
        success: boolean;
        error: string;
        room?: undefined;
    } | {
        success: boolean;
        room: string;
        error?: undefined;
    }>;
    handleLeavePickupRoom(client: AuthenticatedSocket, data: {
        pickupId: string;
    }): {
        success: boolean;
        room: string;
    } | {
        success: boolean;
        room?: undefined;
    };
    emitToPickup(pickupId: string, event: string, payload: any): Promise<void>;
    private emitAuthorizedRoom;
    emitToUser(userId: string, event: string, payload: any): Promise<void>;
    emitToEmployee(userId: string, event: string, payload: any): Promise<void>;
    emitToAdminQueue(event: string, payload: any): Promise<void>;
    emitToAdminDashboard(event: string, payload: any): Promise<void>;
    emitEmployeeLocation(pickupId: string, locationData: any): Promise<void>;
    notifyPickupStatusChanged(pickupId: string, newStatus: string, message?: string): Promise<void>;
    notifyUnassignedAlert(pickupCode: string, reason: string): void;
}

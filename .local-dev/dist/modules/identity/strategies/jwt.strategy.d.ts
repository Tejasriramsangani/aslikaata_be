import { Model } from 'mongoose';
import { Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { AdminCredentialDocument } from '../schemas/admin-credential.schema.js';
import { UserRole } from '../../../common/decorators/roles.decorator.js';
import { UserDocument } from '../schemas/user.schema.js';
import { SessionDocument } from '../schemas/session.schema.js';
export interface JwtPayload {
    sub: string;
    mobile?: string;
    email?: string;
    roles: string[];
    sessionId?: string;
    staffRole?: string;
}
declare const JwtStrategy_base: new (...args: [opt: import("passport-jwt").StrategyOptionsWithRequest] | [opt: import("passport-jwt").StrategyOptionsWithoutRequest]) => Strategy & {
    validate(...args: any[]): unknown;
};
export declare class JwtStrategy extends JwtStrategy_base {
    private readonly adminModel;
    private readonly userModel;
    private readonly sessionModel;
    constructor(configService: ConfigService, adminModel: Model<AdminCredentialDocument>, userModel: Model<UserDocument>, sessionModel: Model<SessionDocument>);
    validate(payload: JwtPayload): Promise<{
        userId: string;
        mobile: string | undefined;
        email: string | undefined;
        roles: UserRole[];
        sessionId: string;
        staffRole: string | undefined;
    }>;
}
export {};

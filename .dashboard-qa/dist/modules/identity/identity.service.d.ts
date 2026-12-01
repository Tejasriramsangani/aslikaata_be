import { OnModuleInit } from '@nestjs/common';
import { Model } from 'mongoose';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserDocument } from './schemas/user.schema.js';
import { SessionDocument } from './schemas/session.schema.js';
import { OtpChallengeDocument } from './schemas/otp-challenge.schema.js';
import { AdminCredentialDocument } from './schemas/admin-credential.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { AdminLoginDto, RefreshTokenDto } from './dto/admin-login.dto.js';
import type { ISmsService } from './sms/sms.interface.js';
export declare class IdentityService implements OnModuleInit {
    private readonly userModel;
    private readonly sessionModel;
    private readonly otpModel;
    private readonly adminModel;
    private readonly smsService;
    private readonly jwtService;
    private readonly configService;
    private readonly employeeProfileModel;
    private readonly logger;
    constructor(userModel: Model<UserDocument>, sessionModel: Model<SessionDocument>, otpModel: Model<OtpChallengeDocument>, adminModel: Model<AdminCredentialDocument>, smsService: ISmsService, jwtService: JwtService, configService: ConfigService, employeeProfileModel: Model<EmployeeProfileDocument>);
    onModuleInit(): Promise<void>;
    private bootstrapFirstAdminFromEnv;
    private isMockOtpMode;
    private assertEmployeeAccount;
    sendOtp(dto: SendOtpDto): Promise<{
        message: string;
        cooldownSeconds: number;
        devOtp?: string;
    }>;
    verifyOtp(dto: VerifyOtpDto): Promise<{
        accessToken: string;
        refreshToken: string;
        user: {
            id: string;
            mobile: string;
            roles: string[];
            status: string;
        };
    }>;
    refreshSession(dto: RefreshTokenDto): Promise<{
        accessToken: string;
        refreshToken: string;
    }>;
    adminLogin(dto: AdminLoginDto): Promise<{
        accessToken: string;
        refreshToken: string;
        admin: {
            id: string;
            email: string;
            roles: string[];
            name?: string;
            role?: string;
            mobile?: string;
            assignedDivision?: string;
        };
    }>;
    getAdminUsers(): Promise<any[]>;
    createAdminUser(dto: {
        name: string;
        email: string;
        mobile: string;
        role: string;
        password?: string;
        assignedDivision?: string;
    }): Promise<any>;
    deleteAdminUser(id: string): Promise<{
        success: boolean;
        message: string;
    }>;
    logout(sessionId?: string): Promise<{
        loggedOut: boolean;
    }>;
    private createSession;
}

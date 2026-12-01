import { IdentityService } from './identity.service.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { AdminLoginDto, RefreshTokenDto } from './dto/admin-login.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class IdentityController {
    private readonly identityService;
    constructor(identityService: IdentityService);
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
    logout(user: CurrentUserPayload): Promise<{
        loggedOut: boolean;
    }>;
    getMe(user: CurrentUserPayload): Promise<CurrentUserPayload>;
}

import { OtpPurpose } from '../schemas/otp-challenge.schema.js';
import { UserRole } from '../../../common/decorators/roles.decorator.js';
export declare class VerifyOtpDto {
    mobile: string;
    code: string;
    purpose: OtpPurpose;
    pickupId?: string;
    requestedRole?: UserRole;
    deviceInfo?: Record<string, any>;
}

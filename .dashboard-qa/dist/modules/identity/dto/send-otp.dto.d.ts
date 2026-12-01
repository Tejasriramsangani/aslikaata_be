import { OtpPurpose } from '../schemas/otp-challenge.schema.js';
import { UserRole } from '../../../common/decorators/roles.decorator.js';
export declare class SendOtpDto {
    mobile: string;
    purpose: OtpPurpose;
    pickupId?: string;
    loginRole?: UserRole.EMPLOYEE;
}

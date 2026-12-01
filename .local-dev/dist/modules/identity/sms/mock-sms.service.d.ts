import { ISmsService } from './sms.interface.js';
export declare class MockSmsService implements ISmsService {
    private readonly logger;
    sendOtp(_mobile: string, _otp: string, purpose: string): Promise<boolean>;
    sendText(_mobile: string, _message: string): Promise<boolean>;
}

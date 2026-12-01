import { DevicePlatform } from '../schemas/device-token.schema.js';
export declare class RegisterDeviceDto {
    token: string;
    platform?: DevicePlatform;
    appVersion?: string;
}
export declare class UnregisterDeviceDto {
    token: string;
}

var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Injectable, Logger } from '@nestjs/common';
let MockSmsService = class MockSmsService {
    logger = new Logger('MockSmsService');
    async sendOtp(_mobile, _otp, purpose) {
        if (process.env.NODE_ENV !== 'production') {
            this.logger.log(`[DEV ONLY] Mock OTP generated for ${purpose}; delivery skipped.`);
        }
        else {
            this.logger.log(`Mock OTP dispatch invoked for ${purpose}.`);
        }
        return true;
    }
    async sendText(_mobile, _message) {
        if (process.env.NODE_ENV !== 'production') {
            this.logger.log('[DEV ONLY] Mock text delivery skipped.');
        }
        else {
            this.logger.log('Mock text dispatch invoked.');
        }
        return true;
    }
};
MockSmsService = __decorate([
    Injectable()
], MockSmsService);
export { MockSmsService };
//# sourceMappingURL=mock-sms.service.js.map
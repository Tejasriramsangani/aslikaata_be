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
import { BadRequestException, Body, Controller, Headers, HttpCode, Post, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { WhatsappNotificationsService } from './whatsapp-notifications.service.js';
let WhatsappWebhookController = class WhatsappWebhookController {
    config;
    whatsapp;
    constructor(config, whatsapp) {
        this.config = config;
        this.whatsapp = whatsapp;
    }
    async receive(supplied, body) {
        const secret = this.config.get('FAST2SMS_WA_WEBHOOK_SECRET', '');
        if (this.config.get('FAST2SMS_WA_WEBHOOK_ENABLED') !== 'true' || secret.length < 32)
            throw new ServiceUnavailableException('Webhook disabled');
        if (typeof supplied !== 'string' || supplied.length > 512 || !timingSafeEqual(createHash('sha256').update(supplied).digest(), createHash('sha256').update(secret).digest()))
            throw new UnauthorizedException();
        if (!body || typeof body.request_id !== 'string' || !/^[\w-]{1,200}$/.test(body.request_id) ||
            !['sent', 'delivered', 'read', 'failed'].includes(String(body.status)))
            throw new BadRequestException('Invalid delivery callback');
        if (body.udf1 && (typeof body.udf1 !== 'string' || !/^[a-f\d]{24}$/i.test(body.udf1)))
            throw new BadRequestException('Invalid callback correlation');
        if (body.udf1)
            await this.whatsapp.recordDelivery(body.request_id, String(body.status), body.udf1);
        else
            await this.whatsapp.recordDelivery(body.request_id, String(body.status));
        return { received: true };
    }
};
__decorate([
    Post(),
    HttpCode(200),
    __param(0, Headers('webhook_secret_key')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], WhatsappWebhookController.prototype, "receive", null);
WhatsappWebhookController = __decorate([
    Controller('api/v1/webhooks/fast2sms/whatsapp'),
    __metadata("design:paramtypes", [ConfigService, WhatsappNotificationsService])
], WhatsappWebhookController);
export { WhatsappWebhookController };
//# sourceMappingURL=whatsapp-webhook.controller.js.map
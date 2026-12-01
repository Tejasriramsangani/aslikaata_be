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
var PushService_1;
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { DeviceToken } from './schemas/device-token.schema.js';
export function normalizePrivateKey(raw) {
    let key = raw.trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n');
    if (!key.includes('\n')) {
        const m = key.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*)-----END \1-----/);
        if (m) {
            const lines = m[2].replace(/\s+/g, '').match(/.{1,64}/g) ?? [];
            key = `-----BEGIN ${m[1]}-----\n${lines.join('\n')}\n-----END ${m[1]}-----\n`;
        }
    }
    return key.endsWith('\n') ? key : `${key}\n`;
}
export const PICKUP_CHANNEL_ID = 'pickup_updates';
const DEAD_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);
let PushService = PushService_1 = class PushService {
    deviceModel;
    config;
    logger = new Logger(PushService_1.name);
    messaging;
    constructor(deviceModel, config) {
        this.deviceModel = deviceModel;
        this.config = config;
    }
    getMessaging() {
        if (this.messaging !== undefined)
            return this.messaging;
        try {
            const app = this.initFirebase();
            this.messaging = app ? getMessaging(app) : null;
        }
        catch (err) {
            this.logger.error(`Firebase init failed, push disabled: ${err.message}`);
            this.messaging = null;
        }
        if (!this.messaging) {
            this.logger.warn('Push notifications disabled: no Firebase credentials configured.');
        }
        return this.messaging;
    }
    initFirebase() {
        const existing = getApps()[0];
        if (existing)
            return existing;
        const projectId = this.config.get('FB_PROJECT_ID')?.trim();
        const clientEmail = this.config.get('FB_CLIENT_EMAIL')?.trim();
        const privateKey = this.config.get('FB_PRIVATE_KEY');
        if (projectId || clientEmail || privateKey) {
            const missing = [
                ['FB_PROJECT_ID', projectId],
                ['FB_CLIENT_EMAIL', clientEmail],
                ['FB_PRIVATE_KEY', privateKey],
            ]
                .filter(([, v]) => !v)
                .map(([k]) => k);
            if (missing.length) {
                throw new Error(`Incomplete Firebase settings in .env, missing: ${missing.join(', ')}`);
            }
            return initializeApp({
                credential: cert({ projectId, clientEmail, privateKey: normalizePrivateKey(privateKey) }),
            });
        }
        const raw = this.config.get('FIREBASE_SERVICE_ACCOUNT_JSON');
        if (raw) {
            const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
            return initializeApp({ credential: cert(JSON.parse(json)) });
        }
        if (this.config.get('GOOGLE_APPLICATION_CREDENTIALS')) {
            return initializeApp();
        }
        return null;
    }
    async registerToken(userId, input) {
        await this.deviceModel.findOneAndUpdate({ token: input.token }, {
            $set: {
                userId,
                platform: input.platform,
                appVersion: input.appVersion ?? null,
                lastSeenAt: new Date(),
            },
        }, { upsert: true, setDefaultsOnInsert: true });
        return { registered: true };
    }
    async unregisterToken(userId, token) {
        await this.deviceModel.deleteOne({ token, userId });
        return { unregistered: true };
    }
    async sendToUser(userId, message) {
        try {
            const messaging = this.getMessaging();
            if (!messaging)
                return;
            const devices = await this.deviceModel.find({ userId }).select('token');
            if (devices.length === 0)
                return;
            const tokens = devices.map((d) => d.token);
            const data = {};
            for (const [k, v] of Object.entries(message.data ?? {})) {
                if (v !== undefined && v !== null)
                    data[k] = String(v);
            }
            const res = await messaging.sendEachForMulticast({
                tokens,
                notification: { title: message.title, body: message.body },
                data,
                android: {
                    priority: 'high',
                    notification: { channelId: PICKUP_CHANNEL_ID },
                },
            });
            const dead = [];
            res.responses.forEach((r, i) => {
                if (!r.success && r.error && DEAD_TOKEN_CODES.has(r.error.code))
                    dead.push(tokens[i]);
            });
            if (dead.length)
                await this.deviceModel.deleteMany({ token: { $in: dead } });
            if (res.failureCount > dead.length) {
                this.logger.warn(`Push to ${userId}: ${res.failureCount - dead.length} send(s) failed`);
            }
        }
        catch (err) {
            this.logger.error(`Push to ${userId} failed: ${err.message}`);
        }
    }
};
PushService = PushService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(DeviceToken.name)),
    __metadata("design:paramtypes", [Model,
        ConfigService])
], PushService);
export { PushService };
//# sourceMappingURL=push.service.js.map
import * as crypto from 'crypto';
export class CryptoUtil {
    static ALGORITHM = 'aes-256-gcm';
    static IV_LENGTH = 16;
    static TAG_LENGTH = 16;
    static generateOtp(digits = 6) {
        const min = Math.pow(10, digits - 1);
        const max = Math.pow(10, digits) - 1;
        return crypto.randomInt(min, max + 1).toString();
    }
    static hashSha256(text, salt = '') {
        return crypto.createHash('sha256').update(`${salt}:${text}`).digest('hex');
    }
    static masterKeyFromEnv() {
        const fromEnv = process.env.ENCRYPTION_MASTER_KEY;
        if (fromEnv)
            return fromEnv;
        if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
            return '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        }
        throw new Error('ENCRYPTION_MASTER_KEY is not set in .env');
    }
    static generateRandomToken(bytes = 32) {
        return crypto.randomBytes(bytes).toString('hex');
    }
    static encryptAes256(plainText, masterKeyHex) {
        const key = Buffer.from(masterKeyHex || CryptoUtil.masterKeyFromEnv(), 'hex');
        const iv = crypto.randomBytes(this.IV_LENGTH);
        const cipher = crypto.createCipheriv(this.ALGORITHM, key, iv);
        let encrypted = cipher.update(plainText, 'utf8', 'hex');
        encrypted += cipher.final('hex');
        const tag = cipher.getAuthTag();
        return `${iv.toString('hex')}:${encrypted}:${tag.toString('hex')}`;
    }
    static decryptAes256(encryptedPayload, masterKeyHex) {
        const parts = encryptedPayload.split(':');
        if (parts.length !== 3) {
            throw new Error('Invalid encrypted payload format');
        }
        const [ivHex, cipherHex, tagHex] = parts;
        const key = Buffer.from(masterKeyHex || CryptoUtil.masterKeyFromEnv(), 'hex');
        const iv = Buffer.from(ivHex, 'hex');
        const tag = Buffer.from(tagHex, 'hex');
        const decipher = crypto.createDecipheriv(this.ALGORITHM, key, iv);
        decipher.setAuthTag(tag);
        let decrypted = decipher.update(cipherHex, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    }
    static maskIdentifier(identifier) {
        const clean = identifier.replace(/[\s-]/g, '');
        if (clean.length >= 12) {
            return `XXXX-XXXX-${clean.slice(-4)}`;
        }
        if (clean.length === 10) {
            return `XXXXXX${clean.slice(-4)}`;
        }
        if (clean.length > 4) {
            return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
        }
        return 'XXXX';
    }
}
//# sourceMappingURL=crypto.util.js.map
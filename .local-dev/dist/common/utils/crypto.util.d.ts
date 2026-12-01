export declare class CryptoUtil {
    private static readonly ALGORITHM;
    private static readonly IV_LENGTH;
    private static readonly TAG_LENGTH;
    static generateOtp(digits?: number): string;
    static hashSha256(text: string, salt?: string): string;
    private static masterKeyFromEnv;
    static generateRandomToken(bytes?: number): string;
    static encryptAes256(plainText: string, masterKeyHex?: string): string;
    static decryptAes256(encryptedPayload: string, masterKeyHex?: string): string;
    static maskIdentifier(identifier: string): string;
}

import { createHmac } from 'node:crypto';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { CryptoUtil } from '../../common/utils/crypto.util.js';

export type BeneficiaryMethod = 'UPI' | 'BANK_TRANSFER';
export type DestinationInput = { method: 'UPI'; upiId: string; displayName: string } | { method: 'BANK_TRANSFER'; accountNumber: string; ifsc: string; accountHolderName: string };

export function parseUpiPaymentQr(raw: string): { upiId: string; displayName: string } {
  if (typeof raw !== 'string' || raw.length > 2048 || [...raw].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) throw new BadRequestException('Invalid UPI payment QR.');
  let uri: URL;
  try { uri = new URL(raw); } catch { throw new BadRequestException('Invalid UPI payment QR.'); }
  if (uri.protocol !== 'upi:' || uri.hostname.toLowerCase() !== 'pay' || uri.username || uri.password || uri.port || uri.hash || uri.pathname !== '') throw new BadRequestException('Only UPI payment QR codes are supported.');
  const addresses = uri.searchParams.getAll('pa');
  if (addresses.length !== 1 || !validUpiId(addresses[0])) throw new BadRequestException('UPI payment QR has an invalid destination.');
  const names = uri.searchParams.getAll('pn');
  if (names.length > 1) throw new BadRequestException('UPI payment QR has conflicting names.');
  // The QR name is an unverified customer-visible claim. Amounts and instructions are ignored.
  return { upiId: addresses[0].toLowerCase(), displayName: (names[0] || '').trim().slice(0, 80) };
}

export function validUpiId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 5 && value.length <= 100 && !value.includes('..')
    && /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@[a-zA-Z][a-zA-Z0-9-]{0,30}(?:\.[a-zA-Z0-9-]+)*$/.test(value);
}

export function normalizeDestination(input: DestinationInput): { method: BeneficiaryMethod; canonical: string; masked: string; displayName: string } {
  if (!input || typeof input !== 'object') throw new BadRequestException('A payment destination is required.');
  if (input.method === 'UPI') {
    if (!validUpiId(input.upiId)) throw new BadRequestException('Enter a valid UPI ID.');
    if (typeof input.displayName !== 'string') throw new BadRequestException('Beneficiary display name is required.');
    const displayName = input.displayName.trim();
    if (!displayName || displayName.length > 100 || [...displayName].some(char => char.charCodeAt(0) < 32)) throw new BadRequestException('Beneficiary display name is required.');
    const canonical = input.upiId.toLowerCase();
    const [handle, provider] = canonical.split('@');
    return { method: 'UPI', canonical, masked: `${handle.slice(0, 2)}***@${provider}`, displayName };
  }
  if (input.method === 'BANK_TRANSFER') {
    const accountNumber = String(input.accountNumber || '').replace(/[ -]/g, '');
    const ifsc = String(input.ifsc || '').trim().toUpperCase();
    if (typeof input.accountHolderName !== 'string') throw new BadRequestException('Account holder name is required.');
    const displayName = input.accountHolderName.trim();
    if (!/^\d{9,18}$/.test(accountNumber)) throw new BadRequestException('Enter a valid bank account number.');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new BadRequestException('Enter a valid IFSC code.');
    if (!displayName || displayName.length > 100 || [...displayName].some(char => char.charCodeAt(0) < 32)) throw new BadRequestException('Account holder name is required.');
    return { method: 'BANK_TRANSFER', canonical: `${ifsc}:${accountNumber}`, masked: `Account ••••${accountNumber.slice(-4)} · ${ifsc}`, displayName };
  }
  throw new BadRequestException('Unsupported online payment method.');
}

function encryptionKey(version: number): string {
  const key = version === 1 ? process.env.ENCRYPTION_MASTER_KEY : version === 2 ? process.env.BENEFICIARY_ENCRYPTION_KEY_V2 : undefined;
  if (!key || !/^[a-f\d]{64}$/i.test(key)) throw new ServiceUnavailableException('Beneficiary encryption is not configured.');
  return key;
}

export function encryptDestination(canonical: string): { encrypted: string; keyVersion: number; fingerprint: string } {
  const version = Number(process.env.BENEFICIARY_KEY_VERSION || '1');
  if (version !== 1 && version !== 2) throw new ServiceUnavailableException('Beneficiary key version is not configured.');
  const fingerprintKey = process.env.BENEFICIARY_FINGERPRINT_KEY;
  if (!fingerprintKey || !/^[a-f\d]{64}$/i.test(fingerprintKey)) throw new ServiceUnavailableException('Beneficiary fingerprint key is not configured.');
  return { encrypted: CryptoUtil.encryptAes256(canonical, encryptionKey(version)), keyVersion: version,
    fingerprint: createHmac('sha256', Buffer.from(fingerprintKey, 'hex')).update(`beneficiary:v1:${canonical}`).digest('hex') };
}

export function decryptDestination(encrypted: string, keyVersion: number): string {
  return CryptoUtil.decryptAes256(encrypted, encryptionKey(keyVersion));
}

import sharp from 'sharp';
import { inflate } from 'node:zlib';
import { promisify } from 'node:util';

export const MAX_EVIDENCE_IMAGE_DIMENSION = 12_000;
export const MAX_EVIDENCE_IMAGE_PIXELS = 24_000_000;
const MAX_DECODED_IMAGE_BYTES = 100 * 1024 * 1024;
const MAX_COMPRESSED_IMAGE_BYTES = 10 * 1024 * 1024;
const inflateAsync = promisify(inflate);

function boundedDimensions(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 &&
    width <= MAX_EVIDENCE_IMAGE_DIMENSION && height <= MAX_EVIDENCE_IMAGE_DIMENSION && width * height <= MAX_EVIDENCE_IMAGE_PIXELS;
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function validatePng(bytes: Buffer): Promise<boolean> {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(signature)) return false;
  let offset = 8;
  let width = 0; let height = 0; let bitDepth = 0; let colorType = -1; let interlace = -1;
  let seenHeader = false; let seenEnd = false; let seenData = false; let endedData = false;
  const idat: Buffer[] = [];
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) return false;
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8; const dataEnd = dataStart + length; const crcOffset = dataEnd;
    const expectedCrc = bytes.readUInt32BE(crcOffset);
    if (crc32(bytes.subarray(offset + 4, dataEnd)) !== expectedCrc) return false;
    const data = bytes.subarray(dataStart, dataEnd);
    if (!seenHeader && type !== 'IHDR') return false;
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return false;
    if (type === 'IHDR') {
      if (seenHeader || length !== 13) return false;
      seenHeader = true; width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; interlace = data[12];
      const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
      const allowedDepths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      if (!boundedDimensions(width, height) || !channels[colorType] || !allowedDepths[colorType]?.includes(bitDepth) || data[10] !== 0 || data[11] !== 0 || interlace !== 0) return false;
    } else if (type === 'IDAT') {
      if (endedData || !seenHeader) return false;
      seenData = true; idat.push(data);
    } else {
      if (seenData) endedData = true;
      if (type === 'IEND') {
        if (length !== 0 || !seenData) return false;
        seenEnd = true; offset = crcOffset + 4; break;
      }
      if (type === 'PLTE' && (length === 0 || length % 3 !== 0 || length > 768)) return false;
    }
    offset = crcOffset + 4;
  }
  if (!seenHeader || !seenEnd || offset !== bytes.length || !seenData || (colorType === 3 && bytes.indexOf(Buffer.from('PLTE')) < 0)) return false;
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colorType];
  const rowBytes = Math.ceil(width * channels * bitDepth / 8);
  const decodedLength = (rowBytes + 1) * height;
  if (!Number.isSafeInteger(decodedLength) || decodedLength > MAX_DECODED_IMAGE_BYTES) return false;
  try {
    const decoded = await inflateAsync(Buffer.concat(idat), { maxOutputLength: decodedLength });
    if (decoded.length !== decodedLength) return false;
    for (let row = 0; row < height; row++) if (decoded[row * (rowBytes + 1)] > 4) return false;
    return true;
  } catch { return false; }
}

function isJpegSof(marker: number): boolean {
  return [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker);
}

function validateJpeg(bytes: Buffer): boolean {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2; let width = 0; let height = 0; let sawScan = false;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) return sawScan && boundedDimensions(width, height) && offset === bytes.length;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (offset + 2 > bytes.length) return false;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return false;
    if (isJpegSof(marker)) {
      if (segmentLength < 8) return false;
      height = bytes.readUInt16BE(offset + 3); width = bytes.readUInt16BE(offset + 5);
      if (!boundedDimensions(width, height)) return false;
    }
    offset += segmentLength;
    if (marker === 0xda) {
      sawScan = true;
      let foundMarker = false;
      while (offset < bytes.length) {
        if (bytes[offset++] !== 0xff) continue;
        if (offset >= bytes.length) return false;
        const next = bytes[offset];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { offset++; continue; }
        offset--; foundMarker = true; break;
      }
      if (!foundMarker) return false;
    }
  }
  return false;
}

function validateWebp(bytes: Buffer): boolean {
  if (bytes.length < 30 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let offset = 12; let imageChunk = false; let width = 0; let height = 0;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString('ascii', offset, offset + 4); const size = bytes.readUInt32LE(offset + 4); const start = offset + 8; const end = start + size;
    if (end > bytes.length) return false;
    if (type === 'ANIM' || type === 'ANMF' || (type === 'VP8X' && size > 0 && (bytes[start] & 0x02) !== 0)) return false;
    if (type === 'VP8X' && size >= 10) {
      imageChunk = true; width = 1 + bytes.readUIntLE(start + 4, 3); height = 1 + bytes.readUIntLE(start + 7, 3);
    } else if (type === 'VP8L' && size >= 5 && bytes[start] === 0x2f) {
      imageChunk = true; const b1 = bytes[start + 1]; const b2 = bytes[start + 2]; const b3 = bytes[start + 3]; const b4 = bytes[start + 4];
      width = 1 + b1 + ((b2 & 0x3f) << 8); height = 1 + (b2 >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10);
    } else if (type === 'VP8 ' && size >= 10 && bytes[start + 3] === 0x9d && bytes[start + 4] === 0x01 && bytes[start + 5] === 0x2a) {
      imageChunk = true; width = bytes.readUInt16LE(start + 6) & 0x3fff; height = bytes.readUInt16LE(start + 8) & 0x3fff;
    }
    offset = end + (size % 2);
  }
  return imageChunk && offset === bytes.length && boundedDimensions(width, height);
}

function validateHeic(bytes: Buffer): boolean {
  if (bytes.length < 24 || bytes.toString('ascii', 4, 8) !== 'ftyp') return false;
  let offset = 0; let hasFileType = false; let hasMediaData = false;
  while (offset + 8 <= bytes.length) {
    let size = bytes.readUInt32BE(offset); const type = bytes.toString('ascii', offset + 4, offset + 8); let headerSize = 8;
    if (size === 1) { if (offset + 16 > bytes.length) return false; const extended = Number(bytes.readBigUInt64BE(offset + 8)); if (!Number.isSafeInteger(extended)) return false; size = extended; headerSize = 16; }
    else if (size === 0) size = bytes.length - offset;
    if (size < headerSize || size > bytes.length - offset) return false;
    if (type === 'ftyp') hasFileType = true;
    if (type === 'mdat' && size > headerSize) hasMediaData = true;
    offset += size;
  }
  return offset === bytes.length && hasFileType && hasMediaData;
}

/** Require a complete bounded pixel decode; provider metadata and file headers are not proof of image integrity. */
export async function hasValidImageContent(
  bytes: Buffer,
  format: string,
  providerWidth: number,
  providerHeight: number,
  maxInputBytes = 5 * 1024 * 1024,
): Promise<boolean> {
  if (!Buffer.isBuffer(bytes) || !Number.isSafeInteger(maxInputBytes) || maxInputBytes < 1 ||
    bytes.length < 1 || bytes.length > Math.min(maxInputBytes, MAX_COMPRESSED_IMAGE_BYTES) ||
    !boundedDimensions(providerWidth, providerHeight)) return false;
  const normalized = format.toLowerCase();
  const expected = normalized === 'jpg' ? 'jpeg' : normalized === 'heic' ? 'heif' : normalized;
  const decoderAvailable = expected === 'jpeg' ? sharp.format.jpeg.input.buffer
    : expected === 'png' ? sharp.format.png.input.buffer
      : expected === 'webp' ? sharp.format.webp.input.buffer
        : expected === 'heif' ? sharp.format.heif.input.buffer : false;
  if (!decoderAvailable) return false;
  const structurallyValid = expected === 'jpeg' ? validateJpeg(bytes)
    : expected === 'png' ? await validatePng(bytes)
      : expected === 'webp' ? validateWebp(bytes)
        : expected === 'heif' ? validateHeic(bytes) : false;
  if (!structurallyValid) return false;
  try {
    const image = sharp(bytes, {
      failOn: 'error',
      limitInputPixels: MAX_EVIDENCE_IMAGE_PIXELS,
      unlimited: false,
      animated: false,
      sequentialRead: true,
    });
    const metadata = await image.metadata();
    if (metadata.format !== expected || metadata.width !== providerWidth || metadata.height !== providerHeight ||
      !boundedDimensions(metadata.width, metadata.height) || (metadata.pages ?? 1) !== 1 || metadata.loop !== undefined ||
      !Number.isSafeInteger(metadata.channels) || metadata.channels < 1 || metadata.channels > 4 ||
      metadata.width * metadata.height * metadata.channels > MAX_DECODED_IMAGE_BYTES) return false;
    const { info } = await image.raw().toBuffer({ resolveWithObject: true });
    return info.width === providerWidth && info.height === providerHeight &&
      Number.isSafeInteger(info.channels) && info.channels > 0 && info.channels <= 4 &&
      info.width * info.height * info.channels <= MAX_DECODED_IMAGE_BYTES;
  } catch {
    return false;
  }
}

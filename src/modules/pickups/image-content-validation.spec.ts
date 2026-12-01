import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { hasValidImageContent } from './image-content-validation.js';

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type); const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([size, typeBytes, data, crc]);
}

function validOnePixelPng(): Buffer {
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4);
  header[8] = 8; header[9] = 6; // 8-bit RGBA, non-interlaced
  const scanline = deflateSync(Buffer.from([0, 0xff, 0, 0, 0xff]));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', scanline), pngChunk('IEND', Buffer.alloc(0))]);
}

const validJpeg = await sharp({ create: { width: 12, height: 8, channels: 3, background: '#4d813e' } }).jpeg().toBuffer();
const validWebp = await sharp({ create: { width: 12, height: 8, channels: 3, background: '#4d813e' } }).webp().toBuffer();

describe('scrap evidence complete bounded image decoding', () => {
  it('accepts fully decoded PNG, JPEG and WebP with matching provider metadata', async () => {
    expect(await hasValidImageContent(validOnePixelPng(), 'png', 1, 1)).toBe(true);
    expect(await hasValidImageContent(validJpeg, 'jpg', 12, 8)).toBe(true);
    expect(await hasValidImageContent(validWebp, 'webp', 12, 8)).toBe(true);
  });

  it('rejects truncated images, PNG chunk corruption and invalid compressed pixel data', async () => {
    const png = validOnePixelPng();
    const damagedCrc = Buffer.from(png); damagedCrc[damagedCrc.length - 5] ^= 0xff;
    expect(await hasValidImageContent(png.subarray(0, png.length - 3), 'png', 1, 1)).toBe(false);
    expect(await hasValidImageContent(damagedCrc, 'png', 1, 1)).toBe(false);
    expect(await hasValidImageContent(validJpeg.subarray(0, validJpeg.length - 20), 'jpg', 12, 8)).toBe(false);
    expect(await hasValidImageContent(validWebp.subarray(0, validWebp.length - 4), 'webp', 12, 8)).toBe(false);
    expect(await hasValidImageContent(Buffer.from('not-an-image'), 'jpg', 12, 8)).toBe(false);
    const headerOnlyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 8, 0, 12, 1, 1, 0x11, 0,
      0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0, 0xff, 0xd9]);
    expect(await hasValidImageContent(headerOnlyJpeg, 'jpg', 12, 8)).toBe(false);
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 6;
    const bombPng = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(Buffer.alloc(1024 * 1024))), pngChunk('IEND', Buffer.alloc(0))]);
    expect(await hasValidImageContent(bombPng, 'png', 1, 1)).toBe(false);
    const headerOnlyWebp = Buffer.alloc(30);
    headerOnlyWebp.write('RIFF', 0, 'ascii'); headerOnlyWebp.writeUInt32LE(22, 4);
    headerOnlyWebp.write('WEBPVP8 ', 8, 'ascii'); headerOnlyWebp.writeUInt32LE(10, 16);
    headerOnlyWebp.set([0x9d, 0x01, 0x2a], 23);
    headerOnlyWebp.writeUInt16LE(12, 26); headerOnlyWebp.writeUInt16LE(8, 28);
    expect(await hasValidImageContent(headerOnlyWebp, 'webp', 12, 8)).toBe(false);
  });

  it('rejects PNG and WebP animation markers', async () => {
    const png = validOnePixelPng();
    const animatedPng = Buffer.concat([png.subarray(0, 33), pngChunk('acTL', Buffer.alloc(8)), png.subarray(33)]);
    expect(await hasValidImageContent(animatedPng, 'png', 1, 1)).toBe(false);
    const animationChunk = Buffer.alloc(14);
    animationChunk.write('ANIM', 0, 'ascii');
    animationChunk.writeUInt32LE(6, 4);
    const animatedWebp = Buffer.concat([validWebp, animationChunk]);
    animatedWebp.writeUInt32LE(animatedWebp.length - 8, 4);
    expect(await hasValidImageContent(animatedWebp, 'webp', 12, 8)).toBe(false);
  });

  it('rejects false provider metadata, unsupported formats and input limits', async () => {
    expect(await hasValidImageContent(validJpeg, 'jpg', 13, 8)).toBe(false);
    expect(await hasValidImageContent(validJpeg, 'png', 12, 8)).toBe(false);
    expect(await hasValidImageContent(validJpeg, 'jpg', 12, 8, validJpeg.length - 1)).toBe(false);
    expect(await hasValidImageContent(validOnePixelPng(), 'png', 12_001, 1)).toBe(false);
    expect(await hasValidImageContent(validOnePixelPng(), 'png', 5000, 5000)).toBe(false);
  });
});

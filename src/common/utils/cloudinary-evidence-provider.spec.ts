import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudinaryEvidenceProviderError, deletePurchaseEvidenceAsset, getPurchaseEvidenceAsset } from './cloudinary.util.js';

const assetId = 'aslikaata/purchase-evidence/pickup-id/line-id/evidence-id';
const validResource = { asset_id: 'provider-immutable-asset-id', public_id: assetId, resource_type: 'image', type: 'authenticated',
  bytes: 1200, format: 'jpg', width: 40, height: 30, version: 9, created_at: '2026-11-28T10:00:00Z' };

beforeEach(() => {
  vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'evidence-test'); vi.stubEnv('CLOUDINARY_API_KEY', 'test-api-key'); vi.stubEnv('CLOUDINARY_API_SECRET', 'must-not-leak');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Cloudinary evidence provider boundary', () => {
  it('queries the authenticated Admin API and returns only normalized provider metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(validResource), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await getPurchaseEvidenceAsset(assetId);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/resources/image/authenticated/aslikaata/purchase-evidence/pickup-id/line-id/evidence-id'),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: expect.stringMatching(/^Basic /), Accept: 'application/json' }) }));
    expect(result).toEqual({ assetId: 'provider-immutable-asset-id', publicId: assetId, resourceType: 'image', deliveryType: 'authenticated',
      bytes: 1200, format: 'jpg', width: 40, height: 30, version: 9, createdAt: validResource.created_at });
    expect(JSON.stringify(result)).not.toContain('must-not-leak');
  });

  it('treats a provider 404 as absent and provider throttling as retryable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('', { status: 429 })));
    await expect(getPurchaseEvidenceAsset(assetId)).resolves.toBeNull();
    await expect(getPurchaseEvidenceAsset(assetId)).rejects.toMatchObject({ retryable: true });
  });

  it('rejects identifiers outside the evidence namespace before making provider requests', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(getPurchaseEvidenceAsset('catalog/other-image')).rejects.toBeInstanceOf(CloudinaryEvidenceProviderError);
    await expect(deletePurchaseEvidenceAsset('catalog/other-image')).rejects.toBeInstanceOf(CloudinaryEvidenceProviderError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('deletes only by signed server-generated evidence identity and does not return credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: 'ok' }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(deletePurchaseEvidenceAsset(assetId)).resolves.toBe(true);
    const [, options] = fetchMock.mock.calls[0];
    expect(options.method).toBe('POST');
    expect(String(options.body)).toContain(`public_id=${encodeURIComponent(assetId)}`);
    expect(String(options.body)).not.toContain('must-not-leak');
  });
});

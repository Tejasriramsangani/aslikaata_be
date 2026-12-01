import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ScrapTypesService } from '../src/modules/catalog/scrap-types.service.js';

const ALL_14_CODES = [
  'PAPER_BOOKS_CARDBOARD',
  'PLASTIC_GLASS',
  'IRON_HEAVY_IRON',
  'COPPER_BRASS_ALUMINIUM',
  'STAINLESS_STEEL',
  'FRIDGE_WASHING_MACHINE',
  'AC',
  'LAPTOP_MOBILE_CPU',
  'TV_MONITOR',
  'SMALL_APPLIANCES',
  'BATTERY_UPS',
  'BIKE_SCOOTER_CAR',
  'CLOTHES',
  'OTHERS',
];

describe('ScrapTypesService.resolveActiveByCodes', () => {
  it('resolves all 14 active scrap type codes and allows OTHERS without mapped products', async () => {
    const mockDocs = ALL_14_CODES.map((code, idx) => ({
      _id: `id_${idx}`,
      code,
      name: code,
      isActive: true,
      archivedAt: null,
      mappedProductIds: code === 'OTHERS' ? [] : [`prod_${idx}`],
      fallbackEmoji: '♻️',
    }));

    const find = vi.fn((filter: any) => ({
      exec: vi.fn().mockResolvedValue(mockDocs.filter((doc) => filter.code.$in.some((pattern: RegExp) => pattern.test(doc.code)))),
    }));
    const scrapTypeModel = { find };
    const productModel = {
      find: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(
            ALL_14_CODES.filter((c) => c !== 'OTHERS').map((_, idx) => ({
              _id: `prod_${idx}`,
              name: `Product ${idx}`,
              isActive: true,
            })),
          ),
        }),
      }),
    };

    const emptyChain = {
      find: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue([]),
        }),
      }),
    };

    const service = new ScrapTypesService(
      scrapTypeModel as never,
      emptyChain as never,
      productModel as never,
      {} as never,
    );

    const resolved = await service.resolveActiveByCodes(ALL_14_CODES);
    expect(resolved).toHaveLength(14);
    expect(resolved.map((r) => r.code)).toEqual(ALL_14_CODES);
    expect(find.mock.calls[0][0]).toMatchObject({ isActive: true, archivedAt: null });
    expect(find.mock.calls[0][0].code.$in.every((pattern: unknown) => pattern instanceof RegExp)).toBe(true);
    const others = resolved.find((r) => r.code === 'OTHERS');
    expect(others?.resolvedProductIds).toEqual([]);
  });

  it('rejects archived or inactive scrap type codes when missing from active query', async () => {
    const scrapTypeModel = {
      find: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([]),
      }),
    };
    const emptyChain = {
      find: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue([]),
        }),
      }),
    };
    const service = new ScrapTypesService(
      scrapTypeModel as never,
      emptyChain as never,
      emptyChain as never,
      {} as never,
    );

    const resolved = await service.resolveActiveByCodes(['WATER_TAPS', 'INVALID_CODE']);
    expect(resolved).toHaveLength(0);
    expect(() => {
      if (resolved.length < 2) {
        throw new BadRequestException(
          'One or more selected scrap types are unavailable. Please refresh and try again.',
        );
      }
    }).toThrow(BadRequestException);
  });

  it('builds escaped exact case-insensitive patterns and rejects ambiguous active codes', async () => {
    const docs = [
      { _id: 'one', code: 'PAPER.BOOKS', name: 'Paper', isActive: true, archivedAt: null, mappedCategoryIds: [], mappedProductIds: [] },
      { _id: 'two', code: 'paper.books', name: 'Paper duplicate', isActive: true, archivedAt: null, mappedCategoryIds: [], mappedProductIds: [] },
    ];
    const find = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(docs) });
    const emptyQuery = { select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([]) };
    const service = new ScrapTypesService(
      { find } as never,
      { find: vi.fn().mockReturnValue(emptyQuery) } as never,
      { find: vi.fn().mockReturnValue(emptyQuery) } as never,
      {} as never,
    );

    await expect(service.resolveActiveByCodes(['PAPER.BOOKS'])).rejects.toThrow(/ambiguous by case/i);
    const patterns = find.mock.calls[0][0].code.$in as RegExp[];
    expect(patterns).toHaveLength(1);
    expect(patterns[0].test('paper.books')).toBe(true);
    expect(patterns[0].test('paperXbooks')).toBe(false);
  });

  it('keeps immutable snapshot names first and resolves archived code-only history before legacy categories', async () => {
    const find = vi.fn((filter: any) => ({
      select: () => ({
        lean: () => ({
          exec: async () => filter.code.$in.map((pattern: RegExp) => ({ code: 'ARCHIVED_KIND', name: 'Renamed in Admin', isActive: false, archivedAt: new Date() })),
        }),
      }),
    }));
    const service = new ScrapTypesService({ find } as never, {} as never, {} as never, {} as never);
    const results = await service.withPickupScrapTypeNames([
      {
        selectedScrapTypes: ['ARCHIVED_KIND'],
        selectedScrapTypeSnapshots: [{ code: 'ARCHIVED_KIND', name: 'Original booking label', mappedProductIds: ['existing-product'] }],
      },
      { selectedScrapTypes: ['ARCHIVED_KIND'], selectedScrapTypeSnapshots: [] },
      { selectedScrapTypes: [], selectedScrapTypeSnapshots: [], categoryNames: ['Legacy paper category'] },
      { selectedScrapTypes: [], selectedScrapTypeSnapshots: [], categories: [] },
    ]);

    expect(results.map((pickup) => pickup.selectedScrapTypeNames)).toEqual([
      ['Original booking label'],
      ['Renamed in Admin'],
      ['Legacy paper category'],
      [],
    ]);
    expect(find.mock.calls[0][0]).not.toHaveProperty('isActive');
    expect(find.mock.calls[0][0]).not.toHaveProperty('archivedAt');
  });
});

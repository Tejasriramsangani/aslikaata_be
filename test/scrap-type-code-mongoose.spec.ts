import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { exactScrapTypeCodePattern } from '../src/modules/catalog/scrap-type-code.js';
import { ScrapType, ScrapTypeSchema } from '../src/modules/catalog/schemas/scrap-type.schema.js';

describe('scrap type code query casting', () => {
  const model = new mongoose.Mongoose().model(ScrapType.name, ScrapTypeSchema, 'scraptypes');

  it('demonstrates the lowercase setter rewriting string $in values and preserves exact case-insensitive regex queries', () => {
    const stringQuery = model.find({ code: { $in: ['PAPER.BOOKS'] } });
    expect(stringQuery.cast(model).code.$in).toEqual(['paper.books']);

    const pattern = exactScrapTypeCodePattern('PAPER.BOOKS');
    const regexQuery = model.find({ code: { $in: [pattern] } });
    expect(regexQuery.cast(model).code.$in).toEqual([pattern]);
    expect(pattern.test('paper.books')).toBe(true);
    expect(pattern.test('PAPER.BOOKS')).toBe(true);
    expect(pattern.test('PAPERxBOOKS')).toBe(false);
    expect(pattern.test('prefix-PAPER.BOOKS')).toBe(false);
  });
});

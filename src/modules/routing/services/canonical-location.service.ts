import { ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Division, DivisionDocument } from '../schemas/division.schema.js';

export const CANONICAL_DIVISION_CODE = 'VJA_C';

@Injectable()
export class CanonicalLocationService {
  constructor(
    @InjectModel(Division.name)
    private readonly divisionModel: Model<DivisionDocument>,
  ) {}

  async getCanonicalDivision(): Promise<DivisionDocument> {
    const matches = await this.divisionModel
      .find({ code: CANONICAL_DIVISION_CODE })
      .lean()
      .exec();

    if (matches.length === 0) {
      throw new NotFoundException(
        `Canonical Service Location (${CANONICAL_DIVISION_CODE}) is missing.`,
      );
    }
    if (matches.length > 1) {
      throw new ConflictException(
        `Canonical Service Location (${CANONICAL_DIVISION_CODE}) is duplicated.`,
      );
    }
    const division = matches[0];
    if (!division.isActive || division.name?.trim().toLowerCase() !== 'vijayawada' ||
      division.state?.trim().toLowerCase() !== 'andhra pradesh') {
      throw new InternalServerErrorException(
        `Canonical Service Location (${CANONICAL_DIVISION_CODE}) is inactive or misconfigured.`,
      );
    }
    return division as DivisionDocument;
  }

  async getCanonicalDivisionId(): Promise<string> {
    const division = await this.getCanonicalDivision();
    return String(division._id);
  }
}

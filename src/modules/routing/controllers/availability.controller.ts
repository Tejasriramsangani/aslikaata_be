import { Controller, Get, Query, BadRequestException, UseGuards } from '@nestjs/common';
import { AvailabilityService } from '../services/availability.service.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';

import { Public } from '../../../common/guards/jwt-auth.guard.js';

@Controller('api/v1/availability')
export class AvailabilityController {
  constructor(private readonly availabilityService: AvailabilityService) {}

  @Public()
  @Get()
  async getAvailability(
    @Query('addressId') addressId: string,
    @Query('weightRangeId') weightRangeId?: string,
    @Query('estimatedPieceCount') estimatedPieceCount?: string,
  ) {
    if (!addressId) throw new BadRequestException('addressId query parameter is required');
    const pieceCount = estimatedPieceCount === undefined ? undefined : Number(estimatedPieceCount);
    if (estimatedPieceCount !== undefined && (!Number.isSafeInteger(pieceCount) || pieceCount! < 1 || pieceCount! > 100000)) {
      throw new BadRequestException('estimatedPieceCount must be a positive whole number.');
    }
    if (!weightRangeId && pieceCount === undefined) throw new BadRequestException('Provide a weight range or estimated piece count.');

    return this.availabilityService.getAvailability(addressId, weightRangeId, pieceCount);
  }
}

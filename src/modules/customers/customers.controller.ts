import {
  Controller,
  Get,
  Put,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { CustomersService } from './customers.service.js';
import { UpdateCustomerProfileDto, CreateAddressDto, UpdateAddressDto, SaveLocationDto, SavePaymentPreferenceDto } from './dto/customer.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';

@Controller('api/v1/customer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get('profile')
  async getProfile(@CurrentUser() user: CurrentUserPayload) {
    return this.customersService.getProfile(user.userId);
  }

  @Put('profile')
  async updateProfile(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: UpdateCustomerProfileDto,
  ) {
    return this.customersService.updateProfile(user.userId, dto);
  }

  @Post('profile/photo/authorize')
  async authorizeProfilePhoto(@CurrentUser() user: CurrentUserPayload) {
    return this.customersService.authorizeProfilePhoto(user.userId);
  }

  @Post('profile/photo/confirm')
  async confirmProfilePhoto(
    @CurrentUser() user: CurrentUserPayload,
    @Body() response: any,
  ) {
    return this.customersService.confirmProfilePhoto(user.userId, response);
  }

  @Get('payment-preference')
  async getPaymentPreference(@CurrentUser() user: CurrentUserPayload) {
    return this.customersService.getPaymentPreference(user.userId);
  }

  @Put('payment-preference')
  async savePaymentPreference(@CurrentUser() user: CurrentUserPayload, @Body() dto: SavePaymentPreferenceDto) {
    return this.customersService.savePaymentPreference(user.userId, dto);
  }

  /** Saves the customer's latest location (GPS + resolved address + optional house number). */
  @Put('location')
  async saveLocation(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: SaveLocationDto,
  ) {
    return this.customersService.saveLocation(user.userId, dto);
  }

  @Get('addresses')
  async listAddresses(@CurrentUser() user: CurrentUserPayload) {
    return this.customersService.listAddresses(user.userId);
  }

  @Post('addresses')
  async addAddress(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateAddressDto,
  ) {
    return this.customersService.addAddress(user.userId, dto);
  }

  @Put('addresses/:id')
  async updateAddress(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') addressId: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.customersService.updateAddress(user.userId, addressId, dto);
  }

  /** Makes this the primary address, the one booking screens select first. */
  @Put('addresses/:id/primary')
  async setPrimaryAddress(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') addressId: string,
  ) {
    return this.customersService.setPrimaryAddress(user.userId, addressId);
  }

  @Delete('addresses/:id')
  async deleteAddress(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') addressId: string,
  ) {
    return this.customersService.deleteAddress(user.userId, addressId);
  }
}

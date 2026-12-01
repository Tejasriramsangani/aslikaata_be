import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { CommunicationChannel, CommunicationPurpose, NotificationDeliveryState } from './payment-communication.schema.js';
import { PaymentCommunicationService } from './payment-communication.service.js';

@Controller('api/v1/admin/payment-communications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPaymentCommunicationController {
  constructor(private readonly comm: PaymentCommunicationService) {}

  @Get('readiness')
  readiness(@CurrentUser() user: CurrentUserPayload) {
    return this.comm.getCapabilityMatrix(user);
  }

  @Get('templates')
  listTemplates(@CurrentUser() user: CurrentUserPayload) {
    return this.comm.listTemplates(user);
  }

  @Post('templates')
  registerTemplate(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.comm.registerTemplate(user, body);
  }

  @Get('deliveries')
  listDeliveries(
    @CurrentUser() user: CurrentUserPayload,
    @Query('divisionId') divisionId?: string,
    @Query('purpose') purpose?: CommunicationPurpose,
    @Query('deliveryState') deliveryState?: NotificationDeliveryState,
    @Query('channel') channel?: CommunicationChannel,
    @Query('pickupId') pickupId?: string,
  ) {
    return this.comm.listDeliveries(user, { divisionId, purpose, deliveryState, channel, pickupId });
  }

  @Post('deliveries/:deliveryId/retry')
  @HttpCode(200)
  retryDelivery(
    @CurrentUser() user: CurrentUserPayload,
    @Param('deliveryId') deliveryId: string,
    @Body() body: { reason: string },
  ) {
    return this.comm.retryDelivery(user, deliveryId, body.reason);
  }

  @Post('deliveries/:deliveryId/suppress')
  @HttpCode(200)
  suppressDelivery(
    @CurrentUser() user: CurrentUserPayload,
    @Param('deliveryId') deliveryId: string,
    @Body() body: { reason: string },
  ) {
    return this.comm.suppressDelivery(user, deliveryId, body.reason);
  }
}

@Controller('api/v1/customer/payment-notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomerPaymentNotificationController {
  constructor(private readonly comm: PaymentCommunicationService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserPayload, @Query('pickupId') pickupId?: string) {
    return this.comm.listCustomerNotifications(user.userId, pickupId);
  }
}

@Controller('api/v1/employee/pickups/:pickupId/communication-status')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeePaymentCommunicationController {
  constructor(private readonly comm: PaymentCommunicationService) {}

  @Get()
  status(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string) {
    return this.comm.getEmployeePickupCommunicationStatus(pickupId, user.userId);
  }
}

@Controller('api/v1/webhooks/payment-communications')
export class PaymentCommunicationWebhookController {
  constructor(private readonly comm: PaymentCommunicationService) {}

  @Post(':providerId/:environment')
  @HttpCode(202)
  receive(
    @Param('providerId') providerId: string,
    @Param('environment') environment: string,
    @Req() request: RawBodyRequest<Request>,
    @Body() body: unknown,
  ) {
    return this.comm.processDeliveryCallback({
      providerId,
      environment,
      headers: request.headers,
      rawBody: request.rawBody,
      body,
    });
  }
}

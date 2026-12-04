import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AppNotification, AppNotificationSchema } from './schemas/notification.schema.js';
import { DeviceToken, DeviceTokenSchema } from './schemas/device-token.schema.js';
import {
  CommunicationTemplate,
  CommunicationTemplateSchema,
  PaymentNotificationDelivery,
  PaymentNotificationDeliverySchema,
} from './payment-communication.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';
import { PaymentCommunicationService } from './payment-communication.service.js';
import {
  AdminPaymentCommunicationController,
  CustomerPaymentNotificationController,
  EmployeePaymentCommunicationController,
  PaymentCommunicationWebhookController,
} from './payment-communication.controller.js';
import { NotificationsService } from './notifications.service.js';
import { CustomerNotificationsController, EmployeeNotificationsController } from './notifications.controller.js';
import { DevicesController } from './devices.controller.js';
import { PushService } from './push.service.js';
import { PAYMENT_COMMUNICATION_SERVICE } from '../../common/outbox/service-tokens.js';

@Module({
  // RealtimeModule is @Global, so RealtimeGateway is injectable here. ConfigModule is global too.
  imports: [
    forwardRef(() => OutboxModule),
    MongooseModule.forFeature([
      { name: AppNotification.name, schema: AppNotificationSchema },
      { name: DeviceToken.name, schema: DeviceTokenSchema },
      { name: CommunicationTemplate.name, schema: CommunicationTemplateSchema },
      { name: PaymentNotificationDelivery.name, schema: PaymentNotificationDeliverySchema },
      { name: Pickup.name, schema: PickupSchema },
      { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
      { name: Division.name, schema: DivisionSchema },
    ]),
  ],
  controllers: [
    CustomerNotificationsController,
    EmployeeNotificationsController,
    DevicesController,
    AdminPaymentCommunicationController,
    CustomerPaymentNotificationController,
    EmployeePaymentCommunicationController,
    PaymentCommunicationWebhookController,
  ],
  providers: [NotificationsService, PushService, PaymentCommunicationService,
    { provide: PAYMENT_COMMUNICATION_SERVICE, useExisting: PaymentCommunicationService }],
  exports: [NotificationsService, PaymentCommunicationService, PAYMENT_COMMUNICATION_SERVICE],
})
export class NotificationsModule {}

import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { NotificationAudience } from './schemas/notification.schema.js';

/** Each app has a role-locked notification inbox, even when an account has multiple historical roles. */
@Controller('api/v1/customer/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomerNotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserPayload, @Query('limit') limit?: string, @Query('unreadOnly') unreadOnly?: string) {
    return this.notificationsService.list(user.userId, NotificationAudience.CUSTOMER, {
      limit: limit ? Number(limit) : undefined,
      unreadOnly: unreadOnly === 'true',
    });
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.unreadCount(user.userId, NotificationAudience.CUSTOMER);
  }

  @Post('read-all')
  readAll(@CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.markAllRead(user.userId, NotificationAudience.CUSTOMER);
  }

  @Post(':id/read')
  read(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    return this.notificationsService.markRead(user.userId, NotificationAudience.CUSTOMER, id);
  }
}

@Controller('api/v1/employee/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeeNotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserPayload, @Query('limit') limit?: string, @Query('unreadOnly') unreadOnly?: string) {
    return this.notificationsService.list(user.userId, NotificationAudience.EMPLOYEE, {
      limit: limit ? Number(limit) : undefined,
      unreadOnly: unreadOnly === 'true',
    });
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.unreadCount(user.userId, NotificationAudience.EMPLOYEE);
  }

  @Post('read-all')
  readAll(@CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.markAllRead(user.userId, NotificationAudience.EMPLOYEE);
  }

  @Post(':id/read')
  read(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    return this.notificationsService.markRead(user.userId, NotificationAudience.EMPLOYEE, id);
  }
}

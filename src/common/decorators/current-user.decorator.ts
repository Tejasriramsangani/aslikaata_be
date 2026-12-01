import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface CurrentUserPayload {
  userId: string;
  mobile?: string;
  email?: string;
  roles: string[];
  sessionId?: string;
  /** Admin-panel staff role (SUPER_ADMIN, YARD_MANAGER, ...). Only set for ADMIN users. */
  staffRole?: string;
  productAnalyticsRead?: boolean;
  /** Session authentication / step-up timestamps for sensitive action recency checks. */
  authenticatedAt?: string;
  reauthenticatedAt?: string | null;
}

export const CurrentUser = createParamDecorator(
  (data: keyof CurrentUserPayload | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as CurrentUserPayload;
    return data ? user?.[data] : user;
  },
);

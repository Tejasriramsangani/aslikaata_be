import { ForbiddenException } from '@nestjs/common';
import type { Connection, Model } from 'mongoose';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { AdminPickupActivityController } from '../src/modules/pickups/admin-pickup-activity.controller.js';
import type { PickupDocument } from '../src/modules/pickups/schemas/pickup.schema.js';
import type { PickupEventDocument } from '../src/modules/pickups/schemas/pickup-event.schema.js';
import type { SettlementDocument } from '../src/modules/settlements/schemas/settlement.schema.js';

const objectId = () => new Types.ObjectId();

function controllerForLocationScope(
  staffDivisionId: Types.ObjectId,
  divisions: Map<string, { operationalOwnerDivisionId?: Types.ObjectId }>,
) {
  const userId = objectId();
  const db = {
    collection(name: string) {
      return {
        async findOne(filter: { userId?: Types.ObjectId; _id?: Types.ObjectId }) {
          if (name === 'admincredentials') return { userId, divisionId: staffDivisionId };
          const division = filter._id ? divisions.get(String(filter._id)) : undefined;
          return division ? { _id: filter._id, ...division } : null;
        },
      };
    },
  };
  const controller = new AdminPickupActivityController(
    {} as Model<PickupDocument>,
    {} as Model<PickupEventDocument>,
    {} as Model<SettlementDocument>,
    { db } as unknown as Connection,
  );
  const assertAccess = (user: CurrentUserPayload, divisionId: Types.ObjectId) =>
    (controller as unknown as {
      assertPickupLocationAccess: (
        currentUser: CurrentUserPayload,
        pickup: { divisionId: Types.ObjectId },
      ) => Promise<void>;
    }).assertPickupLocationAccess(user, { divisionId });
  return { userId, assertAccess };
}

describe('Admin pickup detail Service Location authorization', () => {
  it('allows a staff member to read a pickup in an assigned legacy location mapped to their canonical location', async () => {
    const canonical = objectId();
    const staffAlias = objectId();
    const pickupAlias = objectId();
    const { userId, assertAccess } = controllerForLocationScope(
      staffAlias,
      new Map([
        [String(staffAlias), { operationalOwnerDivisionId: canonical }],
        [String(pickupAlias), { operationalOwnerDivisionId: canonical }],
      ]),
    );

    await expect(
      assertAccess(
        { userId: String(userId), roles: ['ADMIN'], staffRole: StaffRole.DISPATCHER },
        pickupAlias,
      ),
    ).resolves.toBeUndefined();
  });

  it('rejects direct detail access to a pickup owned by another Service Location', async () => {
    const staffLocation = objectId();
    const otherLocation = objectId();
    const { userId, assertAccess } = controllerForLocationScope(
      staffLocation,
      new Map([
        [String(staffLocation), {}],
        [String(otherLocation), {}],
      ]),
    );

    await expect(
      assertAccess(
        { userId: String(userId), roles: ['ADMIN'], staffRole: StaffRole.ACCOUNTANT },
        otherLocation,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps Super Admin cross-location access', async () => {
    const staffLocation = objectId();
    const { assertAccess } = controllerForLocationScope(staffLocation, new Map());
    await expect(
      assertAccess(
        { userId: String(objectId()), roles: ['ADMIN'], staffRole: StaffRole.SUPER_ADMIN },
        objectId(),
      ),
    ).resolves.toBeUndefined();
  });
});

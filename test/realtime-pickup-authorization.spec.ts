import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeGateway } from '../src/modules/realtime/realtime.gateway.js';
import { OutboxController } from '../src/modules/outbox/outbox.controller.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const pickupId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const customerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const employeeId = 'cccccccccccccccccccccccc';
const profileId = 'dddddddddddddddddddddddd';
const sessionId = 'ffffffffffffffffffffffff';
const futureExp = () => Math.floor(Date.now() / 1000) + 60;
const query = (value: unknown) => ({ select: () => ({ lean: async () => value }) });

describe('pickup room authorization', () => {
  let gateway: RealtimeGateway;
  let pickup: any;
  let user: any;
  let employee: any;
  let admin: any;
  let jwt: any;
  let socket: any;
  let session: any;
  beforeEach(() => {
    pickup = { findById: vi.fn(() => query({ customerId, status: 'ON_THE_WAY', assignment: { employeeProfileId: profileId } })) };
    user = { findById: vi.fn(() => query({ status: 'ACTIVE', roles: [UserRole.CUSTOMER] })) };
    employee = { findOne: vi.fn(() => query({ _id: profileId })) };
    admin = { findOne: vi.fn(() => query({ role: 'SUPER_ADMIN' })) };
    jwt = { verify: vi.fn(() => ({ sub: customerId, roles: [UserRole.CUSTOMER], sessionId, exp: futureExp() })) };
    session = { findOne: vi.fn(() => {
      const now = new Date();
      const roles = jwt.verify.mock.results.at(-1)?.value?.roles || [];
      return query({
        _id: sessionId,
        sessionRole: roles.includes(UserRole.ADMIN) ? 'ADMIN' : roles.includes(UserRole.EMPLOYEE) ? 'EMPLOYEE' : 'CUSTOMER',
        familyCreatedAt: now,
        lastActivityAt: now,
        absoluteExpiresAt: new Date(now.getTime() + 60 * 60_000),
        expiresAt: new Date(now.getTime() + 60 * 60_000),
      });
    }) };
    gateway = new RealtimeGateway(jwt, { get: () => undefined, getOrThrow: () => 'test-secret' } as any, pickup, employee, user, admin, session);
    socket = { data: { user: { userId: customerId, roles: [UserRole.CUSTOMER] } }, handshake: { auth: { token: 'token' }, headers: {} }, join: vi.fn(), leave: vi.fn(), emit: vi.fn() };
  });
  const identity = (id: string, roles: UserRole[]) => {
    socket.data.user = { userId: id, roles };
    jwt.verify.mockReturnValue({ sub: id, roles, sessionId, exp: futureExp() });
    user.findById.mockReturnValue(query({ status: 'ACTIVE', roles }));
  };
  it('allows the customer to join their own pickup', async () => {
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(true);
    expect(socket.join).toHaveBeenCalledWith(`pickup:${pickupId}`);
  });
  it('denies another customer and an unassigned employee', async () => {
    identity(employeeId, [UserRole.CUSTOMER]);
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
    identity(employeeId, [UserRole.EMPLOYEE]);
    employee.findOne.mockReturnValue(query({ _id: 'eeeeeeeeeeeeeeeeeeeeeeee' }));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
    employee.findOne.mockReturnValue(query(null));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
  });
  it('allows the currently assigned employee and a staff admin', async () => {
    identity(employeeId, [UserRole.EMPLOYEE]);
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(true);
    identity(employeeId, [UserRole.ADMIN]);
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(true);
    admin.findOne.mockReturnValue(query(null));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
  });
  it('denies invalid rooms, nonexistent records and unauthenticated sockets', async () => {
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId: 'admin:dashboard' })).success).toBe(false);
    pickup.findById.mockReturnValue(query(null));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
    socket.data.user = undefined;
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
    expect(socket.join).not.toHaveBeenCalled();
  });
  it('denies a revoked role, suspended user and invalid token', async () => {
    user.findById.mockReturnValue(query({ status: 'ACTIVE', roles: [] }));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
    user.findById.mockReturnValue(query({ status: 'SUSPENDED', roles: [UserRole.CUSTOMER] }));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
    jwt.verify.mockImplementation(() => { throw new Error('invalid'); });
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
  });
  it('denies revoked sessions', async () => {
    session.findOne.mockReturnValue(query(null));
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(false);
  });
  it('delivers to the authorized customer', async () => {
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToPickup(pickupId, 'employee.location', { pickupId });
    expect(socket.emit).toHaveBeenCalledWith('employee.location', { pickupId });
  });
  it('removes sensitive fields from pickup status and location events', async () => {
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToPickup(pickupId, 'pickup.status_changed', { pickupId, toStatus: 'ARRIVED', internalNote: 'private' });
    expect(socket.emit).toHaveBeenCalledWith('pickup.status_changed', expect.not.objectContaining({ internalNote: 'private' }));
    await gateway.emitToPickup(pickupId, 'employee.location', { coordinates: [1, 2], employeeName: 'private', speed: 8 });
    expect(socket.emit).toHaveBeenLastCalledWith('employee.location', { pickupId, coordinates: [1, 2] });
  });
  it('revalidates direct notification delivery and removes a revoked session', async () => {
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToUser(customerId, 'notification.new', { title: 'Notice' });
    expect(socket.emit).toHaveBeenCalledOnce();
    session.findOne.mockReturnValue(query(null));
    await gateway.emitToUser(customerId, 'notification.new', { title: 'Secret' });
    expect(socket.emit).toHaveBeenCalledOnce();
    expect(socket.leave).toHaveBeenCalledWith(`user:${customerId}`);
  });
  it('never delivers a customer direct notification to an employee session', async () => {
    identity(employeeId, [UserRole.EMPLOYEE]);
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToUser(employeeId, 'notification.new', { title: 'Show the pickup QR' });
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.leave).toHaveBeenCalledWith(`user:${employeeId}`);
  });
  it('denies a deactivated employee a direct pickup assignment event', async () => {
    identity(employeeId, [UserRole.EMPLOYEE]);
    employee.findOne.mockReturnValue(query(null));
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToEmployee(employeeId, 'pickup.assigned', { pickupId });
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.leave).toHaveBeenCalledWith(`employee:${employeeId}`);
  });
  it('removes an admin whose current staff credential has been removed', async () => {
    identity(employeeId, [UserRole.ADMIN]);
    admin.findOne.mockReturnValue(query(null));
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToAdminDashboard('pickup.status_changed', { pickupId });
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.leave).toHaveBeenCalledWith('admin:dashboard');
  });
  it('does not deliver live coordinates to an accountant on the admin dashboard', async () => {
    identity(employeeId, [UserRole.ADMIN]);
    admin.findOne.mockReturnValue(query({ role: 'ACCOUNTANT' }));
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToAdminDashboard('employee.location', { pickupId, coordinates: [1, 2] });
    expect(socket.emit).not.toHaveBeenCalled();
  });
  it('minimizes applicant events for admin badge consumers', async () => {
    identity(employeeId, [UserRole.ADMIN]);
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToAdminQueue('picker_request.created', { fullName: 'private' });
    expect(socket.emit).toHaveBeenCalledWith('picker_request.created', {});
  });
  it('revokes a reassigned employee before delivering a location event', async () => {
    identity(employeeId, [UserRole.EMPLOYEE]);
    expect((await gateway.handleJoinPickupRoom(socket, { pickupId })).success).toBe(true);
    employee.findOne.mockReturnValue(query({ _id: 'eeeeeeeeeeeeeeeeeeeeeeee' }));
    gateway.server = { in: vi.fn(() => ({ fetchSockets: async () => [socket] })) } as any;
    await gateway.emitToPickup(pickupId, 'employee.location', { pickupId });
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.leave).toHaveBeenCalledWith(`pickup:${pickupId}`);
  });
  it('rejects location reports from employees who are not assigned', async () => {
    const controller = new OutboxController({} as any, gateway, { findById: async () => ({ status: PickupStatus.ON_THE_WAY, assignment: { employeeProfileId: profileId } }) } as any, { findOne: async () => ({ _id: 'eeeeeeeeeeeeeeeeeeeeeeee' }) } as any);
    await expect(controller.reportEmployeeLocation({ userId: employeeId, roles: [UserRole.EMPLOYEE] }, pickupId, { latitude: 1, longitude: 1 })).rejects.toThrow();
  });
});

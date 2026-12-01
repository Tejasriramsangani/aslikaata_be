import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, isValidObjectId, Types } from 'mongoose';
import { User } from '../identity/schemas/user.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupEvent } from '../pickups/schemas/pickup-event.schema.js';
import { SupportTicket, SupportTicketEvent } from './schemas/support-ticket.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';

export function customerPeriod(from?: string, to?: string) {
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
  if (from && !valid(from) || to && !valid(to) || from && to && from > to) throw new BadRequestException('Invalid registration date range');
  return { ...(from ? { $gte: new Date(`${from}T00:00:00+05:30`) } : {}), ...(to ? { $lt: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86400000) } : {}) };
}
export function customerPage(page = '1', limit = '15') {
  const p = Number(page), n = Number(limit);
  if (!Number.isInteger(p) || p < 1 || p > 10000 || !Number.isInteger(n) || n < 1 || n > 100) throw new BadRequestException('Invalid pagination');
  return { p, n };
}
const relationship = (field: string) => ({ $eq: [{ $toString: `$${field}` }, '$$id'] });
@Injectable()
export class CustomerReportingService {
  constructor(@InjectModel(User.name) private readonly users: Model<User>, @InjectModel(Pickup.name) private readonly pickups: Model<Pickup>, @InjectModel(PickupEvent.name) private readonly events: Model<PickupEvent>, @InjectModel(SupportTicket.name) private readonly tickets: Model<SupportTicket>, @InjectModel(SupportTicketEvent.name) private readonly ticketEvents: Model<SupportTicketEvent>, private readonly transactions: TransactionRunner) {}

  async directory(query: { page?: string; limit?: string; q?: string; status?: string; from?: string; to?: string; sort?: string }) {
    const { p, n } = customerPage(query.page, query.limit);
    if ((query.q?.length ?? 0) > 80 || query.status && !['ACTIVE','SUSPENDED','DELETED'].includes(query.status)) throw new BadRequestException('Invalid customer filter');
    if (query.sort && !['newest','oldest','name'].includes(query.sort)) throw new BadRequestException('Invalid sort');
    const period = customerPeriod(query.from, query.to);
    const match = { roles: 'CUSTOMER', ...(query.status ? { status: query.status } : {}), ...(Object.keys(period).length ? { createdAt: period } : {}) };
    const pipeline: PipelineStage[] = [
      { $match: match },
      { $lookup: { from: 'customerprofiles', let: { id: { $toString: '$_id' } }, pipeline: [{ $match: { $expr: relationship('userId') } }, { $project: { fullName: 1 } }], as: 'profile' } },
      { $set: { id: { $toString: '$_id' }, fullName: { $ifNull: [{ $arrayElemAt: ['$profile.fullName',0] }, null] } } },
    ];
    if (query.q?.trim()) {
      const regex = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pipeline.push({ $match: { $or: ['fullName','mobile','id'].map(field => ({ [field]: { $regex: regex, $options: 'i' } })) } });
    }
    pipeline.push(
      { $lookup: { from: 'pickups', let: { id: '$id' }, pipeline: [{ $match: { $expr: relationship('customerId') } }, { $count: 'count' }], as: 'pickupCounts' } },
      { $set: { pickupCount: { $ifNull: [{ $arrayElemAt: ['$pickupCounts.count',0] }, 0] } } },
      { $lookup: { from: 'supporttickets', let: { id: '$id' }, pipeline: [{ $match: { $expr: relationship('customerId'), status: { $in: ['OPEN', 'IN_PROGRESS', 'ESCALATED'] } } }, { $count: 'count' }], as: 'supportCounts' } },
      { $set: { openSupportCount: { $ifNull: [{ $arrayElemAt: ['$supportCounts.count', 0] }, 0] } } },
      { $facet: {
        summary: [{ $group: { _id: null, total: { $sum: 1 }, active: { $sum: { $cond: [{ $eq: ['$status','ACTIVE'] },1,0] } }, withPickups: { $sum: { $cond: [{ $gt: ['$pickupCount',0] },1,0] } }, repeat: { $sum: { $cond: [{ $gt: ['$pickupCount',1] },1,0] } }, openSupport: { $sum: '$openSupportCount' } } }],
        items: [{ $sort: query.sort === 'name' ? { fullName: 1, _id: 1 } : { createdAt: query.sort === 'oldest' ? 1 : -1, _id: -1 } }, { $skip: (p-1)*n }, { $limit: n },
          { $lookup: { from: 'addresses', let: { id: '$id' }, pipeline: [{ $match: { $expr: relationship('userId') } }, { $sort: { isDefault: -1, _id: -1 } }, { $limit: 1 }, { $project: { city: 1, pincode: 1 } }], as: 'address' } },
          { $project: { _id: 0, id: 1, fullName: 1, mobile: 1, status: 1, createdAt: 1, pickupCount: 1, area: { $arrayElemAt: ['$address.city',0] } } }],
      } },
    );
    const [result] = await this.users.aggregate(pipeline);
    const summary = result?.summary[0] ?? { total: 0, active: 0, withPickups: 0, repeat: 0, openSupport: 0 };
    return { items: result?.items ?? [], total: summary.total, summary: { ...summary, newInPeriod: Object.keys(period).length ? summary.total : null }, page: p, limit: n };
  }
  async assertCustomer(id: string) {
    if (!isValidObjectId(id) || !await this.users.exists({ _id: id, roles: 'CUSTOMER' as never })) throw new NotFoundException('Customer not found');
  }
  async summary(id: string, financial: boolean) {
    await this.assertCustomer(id);
    const [summary] = await this.pickups.aggregate([
      { $match: { $expr: { $eq: [{ $toString: '$customerId' }, id] } } },
      { $lookup: { from: 'settlements', let: { id: { $toString: '$_id' } }, pipeline: [{ $match: { $expr: relationship('pickupId') } }], as: 'settlements' } },
      { $group: { _id: null, total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status','COMPLETED'] },1,0] } }, cancelled: { $sum: { $cond: [{ $eq: ['$status','CANCELLED'] },1,0] } }, scheduled: { $sum: { $cond: [{ $in: ['$status',['SCHEDULED','ASSIGNED']] },1,0] } },
        grams: { $sum: { $cond: [{ $eq: ['$status','COMPLETED'] }, '$totals.netWeightGrams', 0] } },
        missingWeight: { $sum: { $cond: [{ $and: [{ $eq: ['$status','COMPLETED'] }, { $not: [{ $isNumber: '$totals.netWeightGrams' }] }] },1,0] } },
        paid: { $sum: { $sum: { $map: { input: '$settlements', as: 's', in: { $cond: [{ $and: [{ $eq: ['$$s.status','COMPLETED'] }, { $in: ['$$s.type',['CASH','UPI']] }] }, '$$s.amount', 0] } } } } },
        pending: { $sum: { $sum: { $map: { input: '$settlements', as: 's', in: { $cond: [{ $and: [{ $eq: ['$$s.status','PENDING'] }, { $in: ['$$s.type',['CASH','UPI']] }] }, '$$s.amount', 0] } } } } },
        firstRequest: { $min: '$createdAt' }, lastRequest: { $max: '$createdAt' },
      } },
    ]);
    const row = summary ?? { total: 0, completed: 0, cancelled: 0, scheduled: 0, grams: 0, paid: 0, pending: 0, missingWeight: 0, firstRequest: null, lastRequest: null };
    return { total: row.total, completed: row.completed, cancelled: row.cancelled, scheduled: row.scheduled, collectedKg: row.missingWeight ? null : row.grams / 1000, paidPaise: financial ? row.paid : null, pendingPaise: financial ? row.pending : null, firstRequest: row.firstRequest, lastRequest: row.lastRequest, openSupport: null };
  }
  async activity(id: string, page?: string, limit?: string, type = 'all') {
    await this.assertCustomer(id); const { p, n } = customerPage(page, limit);
    if (!['all', 'pickups', 'payments', 'support', 'profile'].includes(type)) throw new BadRequestException('Invalid activity filter');
    const include = (name: string) => type === 'all' || type === name;
    const pipeline: any[] = include('pickups') ? [
      { $lookup: { from: 'pickups', localField: 'pickupId', foreignField: '_id', as: 'pickup' } },
      { $match: { 'pickup.customerId': new Types.ObjectId(id) } },
      { $project: { _id: 1, source: { $literal: 'pickups' }, eventType: 1, occurredAt: 1, actor: 1, fromStatus: 1, toStatus: 1, pickupCode: { $arrayElemAt: ['$pickup.pickupCode', 0] } } },
    ] : [{ $match: { _id: null } }];
    if (include('profile')) pipeline.push({ $unionWith: { coll: 'customeradminevents', pipeline: [{ $match: { customerId: id } }, { $project: { _id: 1, source: { $literal: 'profile' }, eventType: 1, occurredAt: 1, actor: { role: { $literal: 'ADMIN' }, userId: '$actorId' }, changes: 1 } }] } });
    if (include('support')) pipeline.push({ $unionWith: { coll: 'supportticketevents', pipeline: [{ $match: { customerId: id } }, { $project: { _id: 1, source: { $literal: 'support' }, eventType: 1, occurredAt: 1, actor: 1, ticketId: 1, changes: 1 } }] } });
    pipeline.push({ $sort: { occurredAt: -1, _id: -1 } }, { $facet: { total: [{ $count: 'count' }], items: [{ $skip: (p - 1) * n }, { $limit: n }] } });
    const coverage = include('payments') ? ['Payment events are not persisted in the current settlement model.'] : [];
    const [result] = await this.events.aggregate(pipeline);
    return { items: result?.items ?? [], total: result?.total?.[0]?.count ?? 0, page: p, limit: n, coverage };
  }

  async ticketsForCustomer(id: string, page?: string, limit?: string, status?: string) {
    await this.assertCustomer(id); const { p, n } = customerPage(page, limit);
    if (status && !['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'].includes(status)) throw new BadRequestException('Invalid ticket status');
    const filter = { customerId: id, ...(status ? { status } : {}) };
    const [items, total, summary] = await Promise.all([
      this.tickets.find(filter).select('ticketCode subject category priority status createdAt updatedAt').sort({ updatedAt: -1, _id: -1 }).skip((p - 1) * n).limit(n).lean(),
      this.tickets.countDocuments(filter),
      this.tickets.aggregate([{ $match: { customerId: id } }, { $group: { _id: null, total: { $sum: 1 }, open: { $sum: { $cond: [{ $eq: ['$status', 'OPEN'] }, 1, 0] } }, inProgress: { $sum: { $cond: [{ $eq: ['$status', 'IN_PROGRESS'] }, 1, 0] } }, escalated: { $sum: { $cond: [{ $eq: ['$status', 'ESCALATED'] }, 1, 0] } }, resolved: { $sum: { $cond: [{ $eq: ['$status', 'RESOLVED'] }, 1, 0] } } } }]),
    ]);
    return { items, total, page: p, limit: n, summary: summary[0] ?? { total: 0, open: 0, inProgress: 0, escalated: 0, resolved: 0 } };
  }

  async createTicket(id: string, dto: { subject: string; category: string; priority: string; description: string }, actor: { userId: string; role: string; name?: string }) {
    await this.assertCustomer(id);
    if (!dto.subject?.trim() || !dto.category?.trim() || !dto.description?.trim() || !['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(dto.priority)) throw new BadRequestException('Invalid support ticket');
    return this.transactions.runInTransaction(async (session) => {
      if (!session) throw new BadRequestException('Support ticket transactions are unavailable');
      const ticketCode = `AK-SUP-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const [ticket] = await this.tickets.create([{ customerId: id, ticketCode, subject: dto.subject.trim(), category: dto.category.trim(), priority: dto.priority, description: dto.description.trim(), status: 'OPEN', createdBy: actor.userId }], { session, ordered: true });
      await this.ticketEvents.create([{ customerId: id, ticketId: String(ticket._id), eventType: 'TICKET_CREATED', actor, changes: { subject: ticket.subject, category: ticket.category, priority: ticket.priority } }], { session, ordered: true });
      return ticket;
    });
  }
}

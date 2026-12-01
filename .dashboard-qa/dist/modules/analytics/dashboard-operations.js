import { maxPickupsPerEmployeePerDay } from '../../common/utils/capacity.util.js';
export async function dashboardOperations(db, scope, start, end, finance) {
    const owned = Object.keys(scope).length
        ? scope
        : { divisionId: { $type: 'objectId' } };
    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    const span = { $gte: start, $lt: end };
    const agg = (name, pipeline) => db.collection(name).aggregate(pipeline).toArray();
    const day = (field) => ({
        $dateToString: {
            date: field,
            format: '%Y-%m-%d',
            timezone: 'Asia/Kolkata',
        },
    });
    const [stock, inward, outward, exceptions, people, totals, unallocatedStock, supplier, resale,] = await Promise.all([
        agg('operations_yard_stock', [
            { $match: owned },
            {
                $group: {
                    _id: '$categoryName',
                    value: { $sum: '$currentTonnageKg' },
                    rows: { $sum: 1 },
                },
            },
            { $sort: { value: -1 } },
        ]),
        agg('operations_inward_vouchers', [
            { $match: { ...owned, createdAt: span, status: 'RECEIVED_VERIFIED' } },
            { $group: { _id: day('$createdAt'), value: { $sum: '$totalNetKg' } } },
            { $sort: { _id: 1 } },
        ]),
        agg('operations_outward_dispatches', [
            { $match: owned },
            {
                $set: {
                    movementAt: {
                        $convert: {
                            input: '$dispatchTimestamp',
                            to: 'date',
                            onError: '$createdAt',
                            onNull: '$createdAt',
                        },
                    },
                },
            },
            { $match: { movementAt: span } },
            {
                $group: {
                    _id: day('$movementAt'),
                    value: { $sum: '$dispatchedWeightKg' },
                },
            },
            { $sort: { _id: 1 } },
        ]),
        agg('operations_yard_reconciliations', [
            { $match: { ...owned, status: 'WEIGHT_SHORTAGE_FLAGGED' } },
            {
                $group: {
                    _id: '$status',
                    value: { $sum: 1 },
                    kg: { $sum: '$weightVarianceKg' },
                },
            },
        ]),
        agg('employeeprofiles', [
            { $match: { ...owned, status: 'APPROVED' } },
            {
                $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'account',
                },
            },
            {
                $lookup: {
                    from: 'sessions',
                    let: { uid: '$userId' },
                    pipeline: [
                        {
                            $match: {
                                $expr: { $eq: ['$userId', '$$uid'] },
                                revokedAt: null,
                                expiresAt: { $gt: new Date() },
                            },
                        },
                        { $limit: 1 },
                    ],
                    as: 'session',
                },
            },
            {
                $lookup: {
                    from: 'pickups',
                    let: { eid: '$_id' },
                    pipeline: [
                        {
                            $match: {
                                $expr: { $eq: ['$assignment.employeeProfileId', '$$eid'] },
                                status: {
                                    $in: [
                                        'ON_THE_WAY',
                                        'ARRIVED',
                                        'VERIFIED',
                                        'IN_PROGRESS',
                                        'MEASURED',
                                        'SUMMARY_READY',
                                        'CUSTOMER_CONFIRMED',
                                        'PAYMENT_PENDING',
                                        'SETTLED',
                                        'OTP_VERIFIED',
                                        'INVOICED',
                                    ],
                                },
                            },
                        },
                        { $limit: 1 },
                    ],
                    as: 'busy',
                },
            },
            {
                $lookup: {
                    from: 'pickups',
                    let: { eid: '$_id' },
                    pipeline: [
                        {
                            $match: {
                                $expr: { $eq: ['$assignment.employeeProfileId', '$$eid'] },
                                scheduledDate: today,
                                status: { $nin: ['CANCELLED', 'FAILED'] },
                            },
                        },
                        { $count: 'count' },
                    ],
                    as: 'dayLoad',
                },
            },
            {
                $lookup: {
                    from: 'employeedocuments',
                    let: { eid: '$_id' },
                    pipeline: [
                        {
                            $match: {
                                $expr: { $eq: ['$employeeProfileId', '$$eid'] },
                                isCurrent: true,
                                status: 'VERIFIED',
                                expiresOn: { $lt: new Date() },
                            },
                        },
                        { $limit: 1 },
                    ],
                    as: 'expired',
                },
            },
            {
                $group: {
                    _id: {
                        $cond: [
                            {
                                $and: [
                                    '$onDuty',
                                    { $eq: [{ $arrayElemAt: ['$account.status', 0] }, 'ACTIVE'] },
                                    { $gt: [{ $size: '$session' }, 0] },
                                    { $eq: [{ $size: '$expired' }, 0] },
                                ],
                            },
                            {
                                $cond: [
                                    {
                                        $or: [
                                            { $gt: [{ $size: '$busy' }, 0] },
                                            {
                                                $gte: [
                                                    {
                                                        $ifNull: [
                                                            { $arrayElemAt: ['$dayLoad.count', 0] },
                                                            0,
                                                        ],
                                                    },
                                                    maxPickupsPerEmployeePerDay(),
                                                ],
                                            },
                                        ],
                                    },
                                    'Busy / at capacity',
                                    'Available',
                                ],
                            },
                            'Offline / off duty',
                        ],
                    },
                    value: { $sum: 1 },
                },
            },
        ]),
        Promise.all([
            'operations_yard_stock',
            'operations_inward_vouchers',
            'operations_outward_dispatches',
        ].map((name) => db.collection(name).countDocuments(owned))),
        Object.keys(scope).length
            ? null
            : db
                .collection('operations_yard_stock')
                .countDocuments({ $nor: [{ divisionId: { $type: 'objectId' } }] }),
        finance
            ? agg('operations_inward_vouchers', [
                {
                    $match: {
                        ...owned,
                        channel: { $in: ['YARD_WALK_IN', 'B2B_COMMERCIAL'] },
                        paymentStatus: 'PAID',
                        status: 'RECEIVED_VERIFIED',
                        createdAt: span,
                    },
                },
                {
                    $group: {
                        _id: day('$createdAt'),
                        value: {
                            $sum: {
                                $round: [{ $multiply: ['$grandTotalRupees', 100] }, 0],
                            },
                        },
                    },
                },
                { $sort: { _id: 1 } },
            ])
            : [],
        finance
            ? agg('operations_outward_dispatches', [
                { $match: { ...owned, paymentStatus: 'PAID_FULL' } },
                {
                    $set: {
                        movementAt: {
                            $convert: {
                                input: '$dispatchTimestamp',
                                to: 'date',
                                onError: '$createdAt',
                                onNull: '$createdAt',
                            },
                        },
                    },
                },
                { $match: { movementAt: span } },
                {
                    $group: {
                        _id: day('$movementAt'),
                        value: {
                            $sum: {
                                $round: [{ $multiply: ['$totalInvoiceValueRupees', 100] }, 0],
                            },
                        },
                    },
                },
                { $sort: { _id: 1 } },
            ])
            : [],
    ]);
    const paymentIssues = finance
        ? await agg('settlements', [
            { $match: { status: { $in: ['FAILED', 'PENDING'] } } },
            {
                $lookup: {
                    from: 'pickups',
                    localField: 'pickupId',
                    foreignField: '_id',
                    as: 'pickup',
                },
            },
            { $unwind: '$pickup' },
            ...(Object.keys(scope).length
                ? [{ $match: { 'pickup.divisionId': scope.divisionId } }]
                : []),
            {
                $group: {
                    _id: '$status',
                    value: { $sum: 1 },
                    paymentPickupOverlap: {
                        $sum: {
                            $cond: [{ $eq: ['$pickup.status', 'PAYMENT_PENDING'] }, 1, 0],
                        },
                    },
                },
            },
        ])
        : [];
    const [inwardEvents, outwardEvents] = await Promise.all([
        agg('operations_inward_vouchers', [
            { $match: { ...owned, createdAt: span, status: 'RECEIVED_VERIFIED' } },
            { $sort: { createdAt: -1, _id: -1 } },
            { $limit: 5 },
            { $project: { _id: 1, code: '$voucherNumber', at: '$createdAt' } },
        ]),
        agg('operations_outward_dispatches', [
            { $match: { ...owned, createdAt: span } },
            { $sort: { createdAt: -1, _id: -1 } },
            { $limit: 5 },
            { $project: { _id: 1, code: '$gatePassNumber', at: '$createdAt' } },
        ]),
    ]);
    const queryLocation = Object.keys(scope).length
        ? String(scope.divisionId)
        : 'all';
    const activities = [
        ...inwardEvents.map((e) => ({
            id: String(e._id),
            code: e.code,
            at: e.at,
            label: 'Stock received',
            href: '/inward?dashboardInventory=inward&dashboardLocation=' + queryLocation,
        })),
        ...outwardEvents.map((e) => ({
            id: String(e._id),
            code: e.code,
            at: e.at,
            label: 'Stock dispatched',
            href: '/inward?dashboardInventory=outward&dashboardLocation=' + queryLocation,
        })),
    ];
    const scopedExists = totals.some((n) => n > 0);
    const anyStock = await db
        .collection('operations_yard_stock')
        .countDocuments();
    return {
        paymentIssues,
        activities,
        inventory: {
            available: true,
            stockKg: stock.reduce((n, r) => n + r.value, 0),
            categories: stock.map((r) => ({
                label: r._id || 'Unclassified stock',
                value: r.value,
            })),
            received: inward.map((r) => ({ label: r._id, value: r.value })),
            dispatched: outward.map((r) => ({ label: r._id, value: r.value })),
            exceptions: exceptions.map((r) => ({
                label: 'Weight shortage',
                value: r.value,
                varianceKg: r.kg,
            })),
            unallocatedStock,
            emptyState: scopedExists
                ? 'NO_MATCHING_PERIOD_RECORDS'
                : anyStock
                    ? 'NO_LOCATION_RECORDS'
                    : 'NO_RECORDS',
            reason: scopedExists
                ? 'No movements match this date range.'
                : anyStock
                    ? 'No canonically allocated stock records belong to this location.'
                    : 'No inventory records exist.',
        },
        employees: {
            available: true,
            distribution: people.map((r) => ({ label: r._id, value: r.value })),
            total: people.reduce((n, r) => n + r.value, 0),
            signedIn: people
                .filter((r) => r._id !== 'Offline / off duty')
                .reduce((n, r) => n + r.value, 0),
            unallocated: Object.keys(scope).length
                ? null
                : await db
                    .collection('employeeprofiles')
                    .countDocuments({ divisionId: null }),
        },
        supplierPurchases: finance
            ? {
                available: true,
                series: supplier.map((r) => ({ label: r._id, value: r.value })),
                total: supplier.reduce((n, r) => n + r.value, 0),
            }
            : { available: false, reason: 'Finance access required.' },
        resale: finance
            ? {
                available: true,
                series: resale.map((r) => ({ label: r._id, value: r.value })),
                total: resale.reduce((n, r) => n + r.value, 0),
                definition: 'Paid-full resale invoices by dispatch date; not bank receipts or profit.',
            }
            : { available: false, reason: 'Finance access required.' },
    };
}
//# sourceMappingURL=dashboard-operations.js.map
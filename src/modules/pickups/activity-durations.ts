type Time = Date | string | null | undefined;
export type ActivityDuration = { milliseconds: number | null; state: 'COMPLETED' | 'ACTIVE' | 'INTERRUPTED' | 'UNAVAILABLE' };

function millis(value: Time): number | null {
  if (!value) return null;
  const result = new Date(value).getTime();
  return Number.isFinite(result) ? result : null;
}

export function activityDuration(start: Time, end: Time, status: string, now: Date): ActivityDuration {
  const from = millis(start), to = millis(end);
  if (from === null) return { milliseconds: null, state: 'UNAVAILABLE' };
  if (to !== null) return to >= from
    ? { milliseconds: to - from, state: 'COMPLETED' }
    : { milliseconds: null, state: 'UNAVAILABLE' };
  if (status === 'CANCELLED' || status === 'FAILED') return { milliseconds: null, state: 'INTERRUPTED' };
  if (status === 'COMPLETED') return { milliseconds: null, state: 'UNAVAILABLE' };
  return { milliseconds: Math.max(0, now.getTime() - from), state: 'ACTIVE' };
}

export function pickupActivityDurations(input: {
  status: string;
  assignedAt?: Time; acceptedAt?: Time; onTheWayAt?: Time; arrivedAt?: Time;
  verifiedAt?: Time; startedAt?: Time; weighingStartedAt?: Time; measuredAt?: Time; summaryReadyAt?: Time; reviewStartedAt?: Time;
  confirmedAt?: Time; completedAt?: Time;
}, now = new Date()) {
  const statusOrder = ['REQUESTED', 'SCHEDULED', 'ASSIGNED', 'ON_THE_WAY', 'ARRIVED', 'VERIFIED', 'IN_PROGRESS', 'MEASURED', 'SUMMARY_READY', 'CUSTOMER_CONFIRMED', 'PAYMENT_PENDING', 'SETTLED', 'OTP_VERIFIED', 'INVOICED', 'COMPLETED'];
  const d = (start: Time, end: Time, later?: Time, expectedEndStatus?: string): ActivityDuration => {
    const progressedPastEnd = expectedEndStatus && statusOrder.indexOf(input.status) > statusOrder.indexOf(expectedEndStatus);
    if (!end && (later || progressedPastEnd) && input.status !== 'CANCELLED' && input.status !== 'FAILED') {
      return { milliseconds: null, state: 'UNAVAILABLE' };
    }
    return activityDuration(start, end, input.status, now);
  };
  return {
    assignmentResponse: d(input.assignedAt, input.acceptedAt, input.onTheWayAt, 'ASSIGNED'),
    preparation: d(input.acceptedAt, input.onTheWayAt, input.arrivedAt, 'ON_THE_WAY'),
    travel: d(input.onTheWayAt, input.arrivedAt, input.verifiedAt, 'ARRIVED'),
    customerWaiting: d(input.arrivedAt, input.verifiedAt, input.startedAt, 'VERIFIED'),
    collectionPreparation: d(input.verifiedAt, input.startedAt, input.measuredAt, 'IN_PROGRESS'),
    weighing: d(input.weighingStartedAt, input.measuredAt, input.summaryReadyAt, 'MEASURED'),
    summaryPreparation: d(input.measuredAt, input.summaryReadyAt, input.confirmedAt, 'SUMMARY_READY'),
    summaryWait: d(input.summaryReadyAt, input.reviewStartedAt, input.confirmedAt, 'SUMMARY_READY'),
    customerReview: d(input.reviewStartedAt, input.confirmedAt, input.completedAt, 'CUSTOMER_CONFIRMED'),
    paymentProcessing: { milliseconds: null, state: 'UNAVAILABLE' } as ActivityDuration,
    loading: { milliseconds: null, state: 'UNAVAILABLE' } as ActivityDuration,
    collectionSession: d(input.verifiedAt, input.completedAt),
    onSite: d(input.arrivedAt, input.completedAt),
    totalPickup: d(input.assignedAt, input.completedAt),
  };
}

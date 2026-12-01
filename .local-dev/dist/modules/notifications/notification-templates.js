import { NotificationType } from './schemas/notification.schema.js';
const str = (v) => (v === undefined || v === null ? '' : String(v));
export function formatScheduledDate(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(ymd));
    if (!m)
        return str(ymd);
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export function planNotifications(eventType, payload, ctx = {}) {
    const customerId = str(payload.customerId);
    const code = str(payload.pickupCode);
    const link = { pickupId: str(payload.pickupId), pickupCode: code };
    const out = [];
    const toCustomer = (type, title, body) => {
        if (customerId)
            out.push({ userId: customerId, type, title, body, data: { ...link, type } });
    };
    const toUser = (userId, type, title, body) => {
        if (userId)
            out.push({ userId: str(userId), type, title, body, data: { type } });
    };
    switch (eventType) {
        case 'pickup.status_changed': {
            const reason = str(payload.reason).trim();
            if (payload.action === 'RESCHEDULED') {
                if (payload.actor === 'ADMIN') {
                    const date = formatScheduledDate(payload.scheduledDate);
                    const when = [date, str(payload.timeSlot)].filter(Boolean).join(', ');
                    toCustomer(NotificationType.PICKUP_POSTPONED, 'Your pickup has been postponed', `Sorry, your pickup ${code} is moved to ${when}.${reason ? ` Reason: ${reason}.` : ''}`);
                }
                break;
            }
            switch (payload.toStatus) {
                case 'ASSIGNED': {
                    const who = str(ctx.employeeName).trim();
                    toCustomer(NotificationType.PICKUP_ASSIGNED, 'Picker assigned', `${who || 'A picker'} is assigned to your pickup ${code} and will be ready to come soon.`);
                    break;
                }
                case 'SETTLED':
                    toCustomer(NotificationType.PAYMENT_RECORDED, 'Payment recorded', `Your payment for pickup ${code} is recorded. Open the app and tell the picker your completion code to finish.`);
                    break;
                case 'ON_THE_WAY': {
                    const who = str(ctx.employeeName).trim();
                    toCustomer(NotificationType.PICKUP_ON_THE_WAY, 'Picker is on the way', `${who || 'Your picker'} has started for pickup ${code}. Please keep your scrap ready.`);
                    break;
                }
                case 'ARRIVED': {
                    const who = str(ctx.employeeName).trim();
                    toCustomer(NotificationType.PICKUP_ARRIVED, 'Your pickup executive is nearby', `${who || 'Your pickup executive'} is here for pickup ${code}. Open the app and show your pickup QR code to continue.`);
                    break;
                }
                case 'COMPLETED':
                    toCustomer(NotificationType.PICKUP_COMPLETED, 'Pickup completed', `Pickup ${code} is complete. Thank you!`);
                    break;
                case 'FAILED':
                    toCustomer(NotificationType.PICKUP_FAILED, 'Pickup could not be completed', `We could not complete pickup ${code}.${reason ? ` Reason: ${reason}.` : ''}`);
                    break;
                case 'CANCELLED':
                    if (payload.actorRole !== 'CUSTOMER') {
                        toCustomer(NotificationType.PICKUP_CANCELLED, 'Pickup cancelled', `Pickup ${code} was cancelled.${reason ? ` Reason: ${reason}.` : ''}`);
                    }
                    break;
            }
            break;
        }
        case 'summary.ready': {
            const rupees = Number(payload.totalAmount) / 100;
            toCustomer(NotificationType.SUMMARY_READY, 'Review your pickup summary', Number.isFinite(rupees)
                ? `Your pickup ${code} total is ₹${rupees.toFixed(2)}. Review it, and if you agree, share your code with the executive.`
                : `Your pickup ${code} summary is ready. Review it, and if you agree, share your code with the executive.`);
            break;
        }
        case 'employee.approved':
            toUser(payload.employeeUserId, NotificationType.ACCOUNT_APPROVED, 'Account approved', 'Your account is approved. You can now receive pickups.');
            break;
        case 'employee.document_rejected':
            toUser(payload.employeeUserId, NotificationType.GENERAL, 'Document rejected', `Your ${str(payload.docType).replace(/_/g, ' ').toLowerCase()} was rejected${payload.rejectionReason ? `: ${str(payload.rejectionReason)}` : '.'} Please upload it again.`);
            break;
    }
    return out;
}
//# sourceMappingURL=notification-templates.js.map
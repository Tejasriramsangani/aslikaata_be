export type IdentitySessionRole = 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';

export interface SessionPolicy {
  inactivityMs: number;
  absoluteMs: number;
}

export type SessionSettingReader = (name: string) => string | undefined;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS = 5 * MINUTE;

const POLICY_DEFAULTS: Record<IdentitySessionRole, SessionPolicy> = {
  CUSTOMER: { inactivityMs: 30 * DAY, absoluteMs: 90 * DAY },
  EMPLOYEE: { inactivityMs: 7 * DAY, absoluteMs: 30 * DAY },
  ADMIN: { inactivityMs: 30 * MINUTE, absoluteMs: 12 * HOUR },
};

const POLICY_SETTINGS: Record<IdentitySessionRole, [string, string, number, number]> = {
  CUSTOMER: ['SESSION_CUSTOMER_INACTIVITY_DAYS', 'SESSION_CUSTOMER_ABSOLUTE_DAYS', DAY, DAY],
  EMPLOYEE: ['SESSION_EMPLOYEE_INACTIVITY_DAYS', 'SESSION_EMPLOYEE_ABSOLUTE_DAYS', DAY, DAY],
  ADMIN: ['SESSION_ADMIN_INACTIVITY_MINUTES', 'SESSION_ADMIN_ABSOLUTE_HOURS', MINUTE, HOUR],
};

function configuredLimit(name: string, unitMs: number, maximumMs: number, read: SessionSettingReader): number {
  const raw = read(name);
  if (raw === undefined || raw.trim() === '') return maximumMs;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  const durationMs = value * unitMs;
  if (!Number.isSafeInteger(Math.floor(durationMs)) || durationMs <= 0) {
    throw new Error(`${name} must resolve to a positive safe duration`);
  }
  return Math.min(Math.floor(durationMs), maximumMs);
}

export function getSessionPolicy(role: IdentitySessionRole, read: SessionSettingReader = () => undefined): SessionPolicy {
  const [inactivityName, absoluteName, inactivityUnitMs, absoluteUnitMs] = POLICY_SETTINGS[role];
  const defaults = POLICY_DEFAULTS[role];
  const inactivityMs = configuredLimit(inactivityName, inactivityUnitMs, defaults.inactivityMs, read);
  const absoluteMs = configuredLimit(absoluteName, absoluteUnitMs, defaults.absoluteMs, read);
  return { inactivityMs: Math.min(inactivityMs, absoluteMs), absoluteMs };
}

export function resolveSessionRole(role: unknown, roles: readonly string[] = []): IdentitySessionRole | null {
  if (role === 'ADMIN' || role === 'EMPLOYEE' || role === 'CUSTOMER') return role;
  const supported = roles.filter((candidate): candidate is IdentitySessionRole =>
    candidate === 'ADMIN' || candidate === 'EMPLOYEE' || candidate === 'CUSTOMER');
  // A legacy multi-role session does not preserve which app the user authenticated into.
  // Reauthentication is safer than inferring the most privileged role.
  return supported.length === 1 ? supported[0] : null;
}

export function validateSessionConfiguration(read: SessionSettingReader): void {
  for (const role of ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] as const) getSessionPolicy(role, read);
  getAccessTokenExpiresIn(read('JWT_ACCESS_EXPIRES_IN'));
}

export function sessionDeadlines(
  role: IdentitySessionRole,
  familyCreatedAt: Date,
  lastActivityAt: Date,
  read: SessionSettingReader = () => undefined,
): { absoluteExpiresAt: Date; expiresAt: Date } {
  const policy = getSessionPolicy(role, read);
  const absoluteExpiresAt = new Date(familyCreatedAt.getTime() + policy.absoluteMs);
  const idleExpiry = new Date(lastActivityAt.getTime() + policy.inactivityMs);
  return {
    absoluteExpiresAt,
    expiresAt: idleExpiry.getTime() < absoluteExpiresAt.getTime() ? idleExpiry : absoluteExpiresAt,
  };
}

const ACCESS_TOKEN_MAX_MS = 15 * MINUTE;

function parseAccessTokenDuration(value: string): number {
  const match = /^\s*(\d+)\s*(ms|s|m|h|d)?\s*$/i.exec(value);
  if (!match) throw new Error('JWT_ACCESS_EXPIRES_IN must use a positive integer with ms, s, m, h, or d units');
  const amount = Number(match[1]);
  const unit = (match[2] || 'ms').toLowerCase();
  const unitMs = unit === 'd' ? DAY : unit === 'h' ? HOUR : unit === 'm' ? MINUTE : unit === 's' ? 1_000 : 1;
  const durationMs = amount * unitMs;
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) {
    throw new Error('JWT_ACCESS_EXPIRES_IN must resolve to a positive safe duration');
  }
  return durationMs;
}

/** Existing environment settings may shorten the 15-minute default, never lengthen it. */
export function getAccessTokenExpiresIn(value?: string): string {
  const configuredMs = parseAccessTokenDuration(value?.trim() || '15m');
  return `${Math.min(configuredMs, ACCESS_TOKEN_MAX_MS)}ms`;
}

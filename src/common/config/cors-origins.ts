const LOCAL_DEVELOPMENT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
  'https://localhost',
];

export function getAllowedWebOrigins(): string[] {
  const configured = process.env.CORS_ALLOWED_ORIGINS;
  if (configured !== undefined) {
    return configured.split(',').map((origin) => origin.trim()).filter(Boolean);
  }
  return process.env.NODE_ENV === 'production' ? [] : LOCAL_DEVELOPMENT_ORIGINS;
}

export function isAllowedWebOrigin(origin?: string): boolean {
  if (!origin) return true;
  return getAllowedWebOrigins().includes(origin);
}

export function corsOriginCallback(
  origin: string | undefined,
  callback: (error: Error | null, allowed?: boolean | string | RegExp | Array<boolean | string | RegExp>) => void,
): void {
  callback(null, isAllowedWebOrigin(origin));
}

export function socketOriginCallback(
  request: { headers?: { origin?: string } },
  callback: (error: string | null | undefined, allowed: boolean) => void,
): void {
  callback(null, isAllowedWebOrigin(request.headers?.origin));
}

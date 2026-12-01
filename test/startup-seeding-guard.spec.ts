import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdentityService } from '../src/modules/identity/identity.service.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { MarketRatesService } from '../src/modules/market-rates/market-rates.service.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

describe('controlled startup seeding guard', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('does not create default catalog records or illustrative rates unless explicitly enabled', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SKIP_STARTUP_SEEDING', 'false');
    vi.stubEnv('ENABLE_DEFAULT_CATALOG_SEEDING', 'false');

    const service = Object.create(CatalogService.prototype) as CatalogService;
    const countDocuments = vi.fn();
    const seed = vi.fn();
    const logger = { log: vi.fn() };
    Object.defineProperty(service, 'categoryModel', { value: { countDocuments } });
    Object.defineProperty(service, 'ensureDefaultCatalog', { value: seed });
    Object.defineProperty(service, 'logger', { value: logger });

    await service.onModuleInit();

    expect(countDocuments).not.toHaveBeenCalled();
    expect(seed).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('disabled'));
  });

  it('allows catalog startup seeding only through explicit non-production opt-in', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SKIP_STARTUP_SEEDING', 'false');
    vi.stubEnv('ENABLE_DEFAULT_CATALOG_SEEDING', 'true');

    const service = Object.create(CatalogService.prototype) as CatalogService;
    const countDocuments = vi.fn().mockResolvedValue(1);
    const seed = vi.fn().mockResolvedValue('seeded');
    const logger = { log: vi.fn(), warn: vi.fn() };
    Object.defineProperty(service, 'categoryModel', { value: { countDocuments } });
    Object.defineProperty(service, 'ensureDefaultCatalog', { value: seed });
    Object.defineProperty(service, 'logger', { value: logger });

    await service.onModuleInit();

    expect(countDocuments).toHaveBeenCalledOnce();
    expect(seed).toHaveBeenCalledWith('system_bootstrap');
  });

  it('never enables default catalog startup seeding in production, even with the opt-in flag', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SKIP_STARTUP_SEEDING', 'false');
    vi.stubEnv('ENABLE_DEFAULT_CATALOG_SEEDING', 'true');

    const service = Object.create(CatalogService.prototype) as CatalogService;
    const countDocuments = vi.fn();
    const seed = vi.fn();
    Object.defineProperty(service, 'categoryModel', { value: { countDocuments } });
    Object.defineProperty(service, 'ensureDefaultCatalog', { value: seed });
    Object.defineProperty(service, 'logger', { value: { log: vi.fn() } });

    await service.onModuleInit();

    expect(countDocuments).not.toHaveBeenCalled();
    expect(seed).not.toHaveBeenCalled();
  });

  it('skips first-admin bootstrap and demo identity seeding when explicitly disabled', async () => {
    vi.stubEnv('SKIP_STARTUP_SEEDING', 'true');
    vi.stubEnv('SEED_DEMO_DATA', 'true');

    const service = Object.create(IdentityService.prototype) as IdentityService;
    const logger = { log: vi.fn() };
    const bootstrap = vi.fn();
    Object.defineProperty(service, 'logger', { value: logger });
    Object.defineProperty(service, 'bootstrapFirstAdminFromEnv', { value: bootstrap });

    await service.onModuleInit();

    expect(bootstrap).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('skipped'));
  });

  it('does not process transactional outbox events or refresh market prices in controlled runs', async () => {
    vi.stubEnv('DISABLE_SCHEDULED_JOBS', 'true');
    const outbox = Object.create(OutboxService.prototype) as OutboxService;
    const rates = Object.create(MarketRatesService.prototype) as MarketRatesService;
    const processEvents = vi.fn();
    const refreshRates = vi.fn();
    Object.defineProperty(outbox, 'processPendingEvents', { value: processEvents });
    Object.defineProperty(rates, 'refreshFromFeed', { value: refreshRates });

    await outbox.handleScheduledProcessing();
    await rates.scheduledRefresh();

    expect(processEvents).not.toHaveBeenCalled();
    expect(refreshRates).not.toHaveBeenCalled();
  });
});

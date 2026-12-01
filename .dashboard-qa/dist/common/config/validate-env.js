const REQUIRED = [
    ['MONGODB_URI', 'MongoDB connection string'],
    ['JWT_ACCESS_SECRET', 'secret used to sign access tokens'],
    ['ENCRYPTION_MASTER_KEY', '64 hex characters (32 bytes) used to encrypt KYC identifiers'],
];
export function validateEnv(config) {
    const missing = REQUIRED.filter(([key]) => !String(config[key] ?? '').trim());
    if (missing.length) {
        throw new Error(`Missing required settings in aslikaata_be/.env:\n${missing
            .map(([key, why]) => `  - ${key}  (${why})`)
            .join('\n')}`);
    }
    const key = String(config.ENCRYPTION_MASTER_KEY).trim();
    if (!/^[0-9a-fA-F]{64}$/.test(key)) {
        throw new Error('ENCRYPTION_MASTER_KEY in .env must be exactly 64 hex characters (32 bytes).');
    }
    if (String(config.E2E_BROWSER_TESTS ?? '') === 'true') {
        const uri = String(config.MONGODB_URI ?? '').trim();
        const localReplicaSet = /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/([A-Za-z0-9_-]+)\?(.+)$/.exec(uri);
        const database = localReplicaSet?.[1] ?? '';
        const query = new URLSearchParams(localReplicaSet?.[2] ?? '');
        const falseFlag = (name) => !['true', '1', 'yes'].includes(String(config[name] ?? '').toLowerCase());
        if (String(config.NODE_ENV) !== 'test' || String(config.E2E_ISOLATION_CONFIRMED) !== 'true')
            throw new Error('E2E startup refused: NODE_ENV=test and E2E_ISOLATION_CONFIRMED=true are required.');
        if (!localReplicaSet || !database.endsWith('_e2e') || !query.get('replicaSet'))
            throw new Error('E2E startup refused: MONGODB_URI must target a local *_e2e database with an explicit replicaSet. Atlas/SRV and remote hosts are forbidden.');
        if (String(config.E2E_DATABASE_NAME) !== database)
            throw new Error('E2E startup refused: E2E_DATABASE_NAME must match the database in MONGODB_URI.');
        if (String(config.SMS_PROVIDER) !== 'mock' || !falseFlag('FAST2SMS_WA_NOTIFICATIONS_ENABLED') || !falseFlag('FAST2SMS_WA_WEBHOOK_ENABLED'))
            throw new Error('E2E startup refused: external SMS/WhatsApp providers must be disabled.');
        if (!falseFlag('ENABLE_VERIFIED_DISPATCH_ASSIGNMENT') || !falseFlag('ENABLE_VERIFIED_DISPATCH_UNASSIGN') || !falseFlag('ENABLE_VERIFIED_DISPATCH_REASSIGNMENT'))
            throw new Error('E2E startup refused: unsafe dispatch capabilities must remain disabled.');
        if (!falseFlag('SEED_DEMO_DATA'))
            throw new Error('E2E startup refused: SEED_DEMO_DATA must be false.');
    }
    return config;
}
//# sourceMappingURL=validate-env.js.map
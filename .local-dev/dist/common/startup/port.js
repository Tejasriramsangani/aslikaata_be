import { createServer } from 'node:net';
export function assertPortAvailable(port) {
    return new Promise((resolve, reject) => {
        const probe = createServer();
        probe.once('error', reject);
        probe.listen(port, () => {
            probe.close((error) => error ? reject(error) : resolve());
        });
    });
}
export function isAddressInUse(error) {
    return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}
export function portInUseMessage(port) {
    return `Port ${port} is already in use. Stop the previous backend instance in its terminal with Ctrl+C, then run npm run start:dev again. Keep only one backend instance on this port.`;
}
//# sourceMappingURL=port.js.map
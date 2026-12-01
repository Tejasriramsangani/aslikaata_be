export declare function assertPortAvailable(port: number): Promise<void>;
export declare function isAddressInUse(error: unknown): error is NodeJS.ErrnoException;
export declare function portInUseMessage(port: number): string;

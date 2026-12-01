export declare class AppController {
    getHealth(): {
        testIsolation?: {
            confirmed: boolean;
            database: string | undefined;
        } | undefined;
        status: string;
        service: string;
        uptimeSeconds: number;
        timestamp: string;
    };
    getRoot(): {
        name: string;
        version: string;
        status: string;
    };
}

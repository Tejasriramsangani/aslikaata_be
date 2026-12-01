export interface CurrentUserPayload {
    userId: string;
    mobile?: string;
    email?: string;
    roles: string[];
    sessionId?: string;
    staffRole?: string;
}
export declare const CurrentUser: (...dataOrPipes: (keyof CurrentUserPayload | import("@nestjs/common").ParameterDecoratorOptions | import("@nestjs/common").PipeTransform<any, any> | import("@nestjs/common").Type<import("@nestjs/common").PipeTransform<any, any>> | undefined)[]) => ParameterDecorator;

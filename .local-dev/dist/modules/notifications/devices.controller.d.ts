import { PushService } from './push.service.js';
import { RegisterDeviceDto, UnregisterDeviceDto } from './dto/device.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class DevicesController {
    private readonly pushService;
    constructor(pushService: PushService);
    register(user: CurrentUserPayload, dto: RegisterDeviceDto): Promise<{
        registered: boolean;
    }>;
    unregister(user: CurrentUserPayload, dto: UnregisterDeviceDto): Promise<{
        unregistered: boolean;
    }>;
}

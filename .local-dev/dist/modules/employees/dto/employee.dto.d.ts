import { DocType, DocumentStatus } from '../schemas/employee-document.schema.js';
import { EmployeeStatus } from '../schemas/employee-profile.schema.js';
export declare class CreateEmployeeProfileDto {
    fullName: string;
    dateOfBirth?: string;
    gender?: string;
    vehicleType?: string;
    vehicleNumber?: string;
}
export declare class UploadEmployeeDocumentDto {
    docType: DocType;
    rawIdentifier: string;
    fileUrl: string;
    expiresOn?: string;
}
export declare class ReviewDocumentDto {
    status: DocumentStatus;
    rejectionReason?: string;
}
export declare class SetDutyDto {
    onDuty: boolean;
}
export declare class ReviewEmployeeStatusDto {
    status: EmployeeStatus;
    reason?: string;
}

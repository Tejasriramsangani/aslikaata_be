var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, } from 'class-validator';
import { DocType, DocumentStatus } from '../schemas/employee-document.schema.js';
import { EmployeeStatus } from '../schemas/employee-profile.schema.js';
export class CreateEmployeeProfileDto {
    fullName;
    dateOfBirth;
    gender;
    vehicleType;
    vehicleNumber;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateEmployeeProfileDto.prototype, "fullName", void 0);
__decorate([
    IsOptional(),
    IsDateString(),
    __metadata("design:type", String)
], CreateEmployeeProfileDto.prototype, "dateOfBirth", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], CreateEmployeeProfileDto.prototype, "gender", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], CreateEmployeeProfileDto.prototype, "vehicleType", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], CreateEmployeeProfileDto.prototype, "vehicleNumber", void 0);
export class UploadEmployeeDocumentDto {
    docType;
    rawIdentifier;
    fileUrl;
    expiresOn;
}
__decorate([
    IsNotEmpty(),
    IsEnum(DocType),
    __metadata("design:type", String)
], UploadEmployeeDocumentDto.prototype, "docType", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], UploadEmployeeDocumentDto.prototype, "rawIdentifier", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], UploadEmployeeDocumentDto.prototype, "fileUrl", void 0);
__decorate([
    IsOptional(),
    IsDateString(),
    __metadata("design:type", String)
], UploadEmployeeDocumentDto.prototype, "expiresOn", void 0);
export class ReviewDocumentDto {
    status;
    rejectionReason;
}
__decorate([
    IsNotEmpty(),
    IsEnum(DocumentStatus),
    __metadata("design:type", String)
], ReviewDocumentDto.prototype, "status", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], ReviewDocumentDto.prototype, "rejectionReason", void 0);
export class SetDutyDto {
    onDuty;
}
__decorate([
    IsBoolean(),
    __metadata("design:type", Boolean)
], SetDutyDto.prototype, "onDuty", void 0);
export class ReviewEmployeeStatusDto {
    status;
    reason;
}
__decorate([
    IsNotEmpty(),
    IsEnum(EmployeeStatus),
    __metadata("design:type", String)
], ReviewEmployeeStatusDto.prototype, "status", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], ReviewEmployeeStatusDto.prototype, "reason", void 0);
//# sourceMappingURL=employee.dto.js.map
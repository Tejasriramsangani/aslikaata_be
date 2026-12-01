var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
export var DocType;
(function (DocType) {
    DocType["AADHAAR"] = "AADHAAR";
    DocType["DRIVING_LICENSE"] = "DRIVING_LICENSE";
    DocType["VEHICLE_RC"] = "VEHICLE_RC";
})(DocType || (DocType = {}));
export var DocumentStatus;
(function (DocumentStatus) {
    DocumentStatus["PENDING"] = "PENDING";
    DocumentStatus["VERIFIED"] = "VERIFIED";
    DocumentStatus["REJECTED"] = "REJECTED";
})(DocumentStatus || (DocumentStatus = {}));
let EmployeeDocument = class EmployeeDocument {
    employeeProfileId;
    docType;
    identifierEnc;
    identifierMasked;
    fileUrl;
    version;
    isCurrent;
    status;
    rejectionReason;
    expiresOn;
    reviewedBy;
    reviewedAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, index: true }),
    __metadata("design:type", String)
], EmployeeDocument.prototype, "employeeProfileId", void 0);
__decorate([
    Prop({ type: String, required: true, enum: DocType }),
    __metadata("design:type", String)
], EmployeeDocument.prototype, "docType", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], EmployeeDocument.prototype, "identifierEnc", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], EmployeeDocument.prototype, "identifierMasked", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], EmployeeDocument.prototype, "fileUrl", void 0);
__decorate([
    Prop({ default: 1 }),
    __metadata("design:type", Number)
], EmployeeDocument.prototype, "version", void 0);
__decorate([
    Prop({ default: true }),
    __metadata("design:type", Boolean)
], EmployeeDocument.prototype, "isCurrent", void 0);
__decorate([
    Prop({ type: String, required: true, enum: DocumentStatus, default: DocumentStatus.PENDING, index: true }),
    __metadata("design:type", String)
], EmployeeDocument.prototype, "status", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EmployeeDocument.prototype, "rejectionReason", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], EmployeeDocument.prototype, "expiresOn", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], EmployeeDocument.prototype, "reviewedBy", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], EmployeeDocument.prototype, "reviewedAt", void 0);
EmployeeDocument = __decorate([
    Schema({ collection: 'employeedocuments', timestamps: true })
], EmployeeDocument);
export { EmployeeDocument };
export const EmployeeDocumentSchema = SchemaFactory.createForClass(EmployeeDocument);
EmployeeDocumentSchema.index({ employeeProfileId: 1, docType: 1, isCurrent: 1 });
//# sourceMappingURL=employee-document.schema.js.map
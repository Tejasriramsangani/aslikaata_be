var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CustomerProfile } from './schemas/customer-profile.schema.js';
import { Address } from './schemas/address.schema.js';
export const MAX_SAVED_ADDRESSES = 3;
let CustomersService = class CustomersService {
    profileModel;
    addressModel;
    constructor(profileModel, addressModel) {
        this.profileModel = profileModel;
        this.addressModel = addressModel;
    }
    async getProfile(userId) {
        return this.profileModel.findOne({ userId });
    }
    async updateProfile(userId, dto) {
        return this.profileModel.findOneAndUpdate({ userId }, {
            fullName: dto.fullName,
            email: dto.email || null,
            dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
        }, { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true });
    }
    async listAddresses(userId) {
        return this.addressModel.find({ userId }).sort({ isDefault: -1, createdAt: -1 });
    }
    async saveLocation(userId, dto) {
        const lastLocation = {
            latitude: dto.latitude,
            longitude: dto.longitude,
            areaName: dto.areaName?.trim() || '',
            city: dto.city?.trim() || '',
            state: dto.state?.trim() || '',
            pincode: dto.pincode || '',
            formattedAddress: dto.formattedAddress?.trim() || '',
            houseNumber: dto.houseNumber?.trim() || '',
            landmark: dto.landmark?.trim() || '',
            updatedAt: new Date(),
        };
        const profile = await this.profileModel.findOneAndUpdate({ userId }, { $set: { lastLocation } }, { returnDocument: 'after' });
        return { saved: !!profile, lastLocation };
    }
    async addAddress(userId, dto) {
        const houseNumber = dto.houseNumber?.trim() || '';
        const [lng, lat] = dto.coordinates;
        const existing = await this.addressModel.findOne({
            userId,
            pincode: dto.pincode,
            houseNumber: houseNumber || { $in: ['', null] },
            location: {
                $near: { $geometry: { type: 'Point', coordinates: [lng, lat] }, $maxDistance: 40 },
            },
        });
        if (existing) {
            let changed = false;
            const landmark = dto.landmark?.trim();
            if (landmark && landmark !== existing.landmark) {
                existing.landmark = landmark;
                changed = true;
            }
            if (dto.label && dto.label !== existing.label) {
                existing.label = dto.label;
                existing.labelName = dto.label === 'OTHER' ? dto.labelName?.trim() || '' : '';
                changed = true;
            }
            if (changed)
                await existing.save();
            return existing;
        }
        const existingCount = await this.addressModel.countDocuments({ userId });
        if (existingCount >= MAX_SAVED_ADDRESSES) {
            throw new BadRequestException(`You can save up to ${MAX_SAVED_ADDRESSES} addresses. Delete one to add another.`);
        }
        const isFirstAddress = existingCount === 0;
        const shouldBeDefault = dto.isDefault || isFirstAddress;
        if (shouldBeDefault) {
            await this.addressModel.updateMany({ userId }, { isDefault: false });
        }
        return this.addressModel.create({
            userId,
            line1: dto.line1,
            line2: dto.line2 || '',
            houseNumber,
            label: dto.label || 'OTHER',
            labelName: dto.label === 'OTHER' ? dto.labelName?.trim() || '' : '',
            city: dto.city,
            state: dto.state,
            pincode: dto.pincode,
            location: {
                type: 'Point',
                coordinates: dto.coordinates,
            },
            isDefault: shouldBeDefault,
            landmark: dto.landmark || null,
        });
    }
    async updateAddress(userId, addressId, dto) {
        if (!/^[a-f\d]{24}$/i.test(addressId))
            throw new BadRequestException('Invalid address ID');
        const point = dto.coordinates;
        if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) ||
            Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) {
            throw new BadRequestException('Invalid address coordinates');
        }
        if (![dto.line1, dto.city, dto.state].every(value => typeof value === 'string' && value.trim())) {
            throw new BadRequestException('Address, city and state are required');
        }
        const update = {
            line1: dto.line1.trim(), line2: dto.line2?.trim() || '',
            houseNumber: dto.houseNumber?.trim() || '', landmark: dto.landmark?.trim() || null,
            city: dto.city.trim(), state: dto.state.trim(), pincode: dto.pincode,
            label: dto.label || 'OTHER', labelName: dto.label === 'OTHER' ? dto.labelName?.trim() || '' : '',
            location: { type: 'Point', coordinates: point },
        };
        const address = await this.addressModel.findOneAndUpdate({ _id: addressId, userId }, { $set: update }, { returnDocument: 'after', runValidators: true, upsert: false });
        if (!address)
            throw new NotFoundException('Address not found');
        return address;
    }
    async setPrimaryAddress(userId, addressId) {
        const address = await this.addressModel.findOne({ _id: addressId, userId });
        if (!address) {
            throw new NotFoundException('Address not found');
        }
        await this.addressModel.updateMany({ userId, _id: { $ne: address._id } }, { isDefault: false });
        address.isDefault = true;
        await address.save();
        return address;
    }
    async deleteAddress(userId, addressId) {
        const res = await this.addressModel.findOneAndDelete({ _id: addressId, userId });
        if (!res) {
            throw new NotFoundException('Address not found');
        }
        if (res.isDefault) {
            const next = await this.addressModel.findOne({ userId }).sort({ createdAt: -1 });
            if (next) {
                next.isDefault = true;
                await next.save();
            }
        }
        return true;
    }
};
CustomersService = __decorate([
    Injectable(),
    __param(0, InjectModel(CustomerProfile.name)),
    __param(1, InjectModel(Address.name)),
    __metadata("design:paramtypes", [Model,
        Model])
], CustomersService);
export { CustomersService };
//# sourceMappingURL=customers.service.js.map
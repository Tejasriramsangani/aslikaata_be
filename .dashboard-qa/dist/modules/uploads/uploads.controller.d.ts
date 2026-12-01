export declare class UploadsController {
    config(): {
        enabled: boolean;
        maxPhotos: number;
        maxMb: number;
    };
    sign(): import("../../common/utils/cloudinary.util.js").SignedUpload;
}

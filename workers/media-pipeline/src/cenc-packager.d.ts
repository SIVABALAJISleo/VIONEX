export interface CencPackageOptions {
    inputVideoPath: string;
    outputDir: string;
    keyIdHex: string;
    keyHex: string;
    scheme: 'cenc' | 'cbcs';
    widevineLicenseUrl?: string;
    fairplayLicenseUrl?: string;
}
/**
 * Generates Shaka Packager arguments for Multi-DRM CENC (Widevine/PlayReady/ClearKey)
 * or CBCS (FairPlay/modern Android/Web) DASH + HLS packaging.
 */
export declare function buildShakaCencArgs(opts: CencPackageOptions): string[];

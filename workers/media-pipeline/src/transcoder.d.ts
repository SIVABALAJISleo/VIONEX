export interface TranscodeProfile {
    name: string;
    width: number;
    height: number;
    bitrate: string;
    codec: 'h264' | 'av1';
    audioBitrate: string;
    crf: number;
}
export declare const STAGE_1_LANDSCAPE_PROFILES: TranscodeProfile[];
export declare const STAGE_1_VERTICAL_PROFILES: TranscodeProfile[];
export declare const STAGE_2_EXPANSION_PROFILES: TranscodeProfile[];
export declare function selectLazyProfiles(format: 'LANDSCAPE' | 'VERTICAL', verifiedViews: number, completionRate: number, popularityThresholdViews?: number): TranscodeProfile[];
export declare function shouldDemoteToColdArchive(viewsLast60Days: number, threshold?: number): boolean;
export declare function computePerTitleCrf(motionComplexityScore: number, codec: 'h264' | 'av1'): number;
export declare function buildFfmpegHlsArgs(inputPath: string, outputDir: string, profile: TranscodeProfile, keyInfoPath?: string): string[];
export declare function runFfmpegHls(inputPath: string, outputDir: string, profile: TranscodeProfile, keyInfoPath?: string): Promise<void>;
export declare function purgeRawMasterIfVerified(rawMasterPath: string, verifiedHlsPlaylistPath: string): Promise<boolean>;
export declare function uploadDirectoryToR2WithDedup(localDir: string, r2Prefix: string): Promise<{
    file: string;
    sha256: string;
    bytes: number;
}[]>;
export declare function pollNextTranscodeJob(): Promise<import("pg").QueryResultRow>;

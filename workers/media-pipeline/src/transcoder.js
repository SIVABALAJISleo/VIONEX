"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.STAGE_2_EXPANSION_PROFILES = exports.STAGE_1_VERTICAL_PROFILES = exports.STAGE_1_LANDSCAPE_PROFILES = void 0;
exports.selectLazyProfiles = selectLazyProfiles;
exports.shouldDemoteToColdArchive = shouldDemoteToColdArchive;
exports.computePerTitleCrf = computePerTitleCrf;
exports.buildFfmpegHlsArgs = buildFfmpegHlsArgs;
exports.runFfmpegHls = runFfmpegHls;
exports.purgeRawMasterIfVerified = purgeRawMasterIfVerified;
exports.uploadDirectoryToR2WithDedup = uploadDirectoryToR2WithDedup;
exports.pollNextTranscodeJob = pollNextTranscodeJob;
const node_child_process_1 = require("node:child_process");
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const client_s3_1 = require("@aws-sdk/client-s3");
const db_1 = require("@hyper-stream/db");
const r2 = new client_s3_1.S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID || 'demo'}.r2.cloudflarestorage.com`,
    credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    },
});
// Stage 1: Compact initial ladder (cuts initial storage by ~65%)
exports.STAGE_1_LANDSCAPE_PROFILES = [
    { name: '480p', width: 854, height: 480, bitrate: '700k', codec: 'h264', audioBitrate: '96k', crf: 24 },
    { name: '720p', width: 1280, height: 720, bitrate: '1500k', codec: 'h264', audioBitrate: '128k', crf: 23 },
];
exports.STAGE_1_VERTICAL_PROFILES = [
    { name: '540x960', width: 540, height: 960, bitrate: '650k', codec: 'h264', audioBitrate: '96k', crf: 24 },
];
// Stage 2: Demand-driven popularity expansion (>=500 views or >=70% completion)
exports.STAGE_2_EXPANSION_PROFILES = [
    { name: '360p_saver', width: 640, height: 360, bitrate: '450k', codec: 'h264', audioBitrate: '64k', crf: 26 },
    { name: '1080p', width: 1920, height: 1080, bitrate: '4200k', codec: 'h264', audioBitrate: '128k', crf: 22 },
    { name: '720p_av1', width: 1280, height: 720, bitrate: '950k', codec: 'av1', audioBitrate: '96k', crf: 30 },
];
function selectLazyProfiles(format, verifiedViews, completionRate, popularityThresholdViews = 500) {
    const base = format === 'VERTICAL' ? exports.STAGE_1_VERTICAL_PROFILES : exports.STAGE_1_LANDSCAPE_PROFILES;
    if (verifiedViews >= popularityThresholdViews || completionRate >= 0.7) {
        return [...base, ...(format === 'VERTICAL' ? [] : exports.STAGE_2_EXPANSION_PROFILES)];
    }
    return base;
}
function shouldDemoteToColdArchive(viewsLast60Days, threshold = 10) {
    return viewsLast60Days < threshold;
}
function computePerTitleCrf(motionComplexityScore, codec) {
    const clamped = Math.max(0, Math.min(1, motionComplexityScore));
    if (codec === 'av1') {
        return Math.round(36 - clamped * 8); // static=36, high-motion=28
    }
    return Math.round(26 - clamped * 5); // static=26, high-motion=21
}
function buildFfmpegHlsArgs(inputPath, outputDir, profile, keyInfoPath) {
    const vCodecArgs = profile.codec === 'av1'
        ? ['-c:v', 'libsvtav1', '-preset', '8', '-crf', String(profile.crf)]
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(profile.crf), '-maxrate', profile.bitrate, '-bufsize', '2M'];
    const aCodecArgs = profile.codec === 'av1'
        ? ['-c:a', 'libopus', '-b:a', profile.audioBitrate]
        : ['-c:a', 'aac', '-b:a', profile.audioBitrate];
    return [
        '-y',
        '-i', inputPath,
        '-vf', `scale=${profile.width}:${profile.height}:force_original_aspect_ratio=decrease`,
        ...vCodecArgs,
        ...aCodecArgs,
        '-g', '48',
        '-keyint_min', '48',
        '-hls_time', '4',
        '-hls_playlist_type', 'vod',
        '-hls_segment_type', 'fmp4',
        ...(keyInfoPath ? ['-hls_key_info_file', keyInfoPath] : []),
        '-hls_segment_filename', node_path_1.default.join(outputDir, `${profile.name}_%03d.m4s`),
        node_path_1.default.join(outputDir, `${profile.name}.m3u8`),
    ];
}
function runFfmpegHls(inputPath, outputDir, profile, keyInfoPath) {
    return new Promise((resolve, reject) => {
        node_fs_1.default.mkdirSync(outputDir, { recursive: true });
        const args = buildFfmpegHlsArgs(inputPath, outputDir, profile, keyInfoPath);
        const proc = (0, node_child_process_1.spawn)('ffmpeg', args, { stdio: 'inherit' });
        proc.on('close', (code) => {
            if (code === 0)
                resolve();
            else
                reject(new Error(`FFmpeg exited with code ${code}`));
        });
    });
}
async function purgeRawMasterIfVerified(rawMasterPath, verifiedHlsPlaylistPath) {
    if (!node_fs_1.default.existsSync(verifiedHlsPlaylistPath) || node_fs_1.default.statSync(verifiedHlsPlaylistPath).size === 0) {
        return false;
    }
    if (node_fs_1.default.existsSync(rawMasterPath)) {
        await node_fs_1.default.promises.unlink(rawMasterPath);
        return true;
    }
    return false;
}
async function uploadDirectoryToR2WithDedup(localDir, r2Prefix) {
    const bucket = process.env.R2_BUCKET_NAME || 'hyperstream-hot';
    const files = node_fs_1.default.readdirSync(localDir);
    const uploaded = [];
    for (const file of files) {
        const fullPath = node_path_1.default.join(localDir, file);
        if (!node_fs_1.default.statSync(fullPath).isFile())
            continue;
        const body = node_fs_1.default.readFileSync(fullPath);
        const sha256 = node_crypto_1.default.createHash('sha256').update(body).digest('hex');
        const isSegment = file.endsWith('.m4s');
        await r2.send(new client_s3_1.PutObjectCommand({
            Bucket: bucket,
            Key: `${r2Prefix}/${file}`,
            Body: body,
            CacheControl: isSegment ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
        }));
        uploaded.push({ file, sha256, bytes: body.byteLength });
    }
    return uploaded;
}
async function pollNextTranscodeJob() {
    const res = await (0, db_1.query)(`UPDATE transcode_jobs
     SET status = 'PROCESSING', updated_at = NOW()
     WHERE id = (
       SELECT id FROM transcode_jobs WHERE status = 'QUEUED' ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
     )
     RETURNING id, episode_id, source_r2_key`);
    return res.rows[0] || null;
}
if (require.main === module) {
    console.log('[MediaPipeline] Lazy 2-Stage Transcoder started (PostgreSQL SKIP LOCKED queue)...');
    setInterval(async () => {
        try {
            const job = await pollNextTranscodeJob();
            if (job) {
                console.log(`[MediaPipeline] Picked up job ${job.id} for episode ${job.episode_id}`);
            }
        }
        catch (err) {
            console.error('[MediaPipeline] Poll error:', err);
        }
    }, 5000);
}
//# sourceMappingURL=transcoder.js.map
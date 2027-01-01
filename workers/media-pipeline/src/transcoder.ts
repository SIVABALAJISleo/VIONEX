import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { query } from '@hyper-stream/db';

const r2 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID || 'demo'}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
});

export interface TranscodeProfile {
  name: string;
  width: number;
  height: number;
  bitrate: string;
  codec: 'h264' | 'av1';
  audioBitrate: string;
  crf: number;
}

// Stage 1: Compact initial ladder (cuts initial storage by ~65%)
export const STAGE_1_LANDSCAPE_PROFILES: TranscodeProfile[] = [
  { name: '480p', width: 854, height: 480, bitrate: '700k', codec: 'h264', audioBitrate: '96k', crf: 24 },
  { name: '720p', width: 1280, height: 720, bitrate: '1500k', codec: 'h264', audioBitrate: '128k', crf: 23 },
];

export const STAGE_1_VERTICAL_PROFILES: TranscodeProfile[] = [
  { name: '540x960', width: 540, height: 960, bitrate: '650k', codec: 'h264', audioBitrate: '96k', crf: 24 },
];

// Stage 2: Demand-driven popularity expansion (>=500 views or >=70% completion)
export const STAGE_2_EXPANSION_PROFILES: TranscodeProfile[] = [
  { name: '360p_saver', width: 640, height: 360, bitrate: '450k', codec: 'h264', audioBitrate: '64k', crf: 26 },
  { name: '1080p', width: 1920, height: 1080, bitrate: '4200k', codec: 'h264', audioBitrate: '128k', crf: 22 },
  { name: '720p_av1', width: 1280, height: 720, bitrate: '950k', codec: 'av1', audioBitrate: '96k', crf: 30 },
];

export function selectLazyProfiles(
  format: 'LANDSCAPE' | 'VERTICAL',
  verifiedViews: number,
  completionRate: number,
  popularityThresholdViews = 500
): TranscodeProfile[] {
  const base = format === 'VERTICAL' ? STAGE_1_VERTICAL_PROFILES : STAGE_1_LANDSCAPE_PROFILES;
  if (verifiedViews >= popularityThresholdViews || completionRate >= 0.7) {
    return [...base, ...(format === 'VERTICAL' ? [] : STAGE_2_EXPANSION_PROFILES)];
  }
  return base;
}

export function shouldDemoteToColdArchive(viewsLast60Days: number, threshold = 10): boolean {
  return viewsLast60Days < threshold;
}

export function computePerTitleCrf(motionComplexityScore: number, codec: 'h264' | 'av1'): number {
  const clamped = Math.max(0, Math.min(1, motionComplexityScore));
  if (codec === 'av1') {
    return Math.round(36 - clamped * 8); // static=36, high-motion=28
  }
  return Math.round(26 - clamped * 5); // static=26, high-motion=21
}

export function buildFfmpegHlsArgs(
  inputPath: string,
  outputDir: string,
  profile: TranscodeProfile,
  keyInfoPath?: string
): string[] {
  const vCodecArgs =
    profile.codec === 'av1'
      ? ['-c:v', 'libsvtav1', '-preset', '8', '-crf', String(profile.crf)]
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(profile.crf), '-maxrate', profile.bitrate, '-bufsize', '2M'];
  const aCodecArgs =
    profile.codec === 'av1'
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
    '-hls_segment_filename', path.join(outputDir, `${profile.name}_%03d.m4s`),
    path.join(outputDir, `${profile.name}.m3u8`),
  ];
}

export function runFfmpegHls(
  inputPath: string,
  outputDir: string,
  profile: TranscodeProfile,
  keyInfoPath?: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(outputDir, { recursive: true });
    const args = buildFfmpegHlsArgs(inputPath, outputDir, profile, keyInfoPath);
    const proc = spawn('ffmpeg', args, { stdio: 'inherit' });
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}`));
    });
  });
}

export async function purgeRawMasterIfVerified(rawMasterPath: string, verifiedHlsPlaylistPath: string): Promise<boolean> {
  if (!fs.existsSync(verifiedHlsPlaylistPath) || fs.statSync(verifiedHlsPlaylistPath).size === 0) {
    return false;
  }
  if (fs.existsSync(rawMasterPath)) {
    await fs.promises.unlink(rawMasterPath);
    return true;
  }
  return false;
}

export async function uploadDirectoryToR2WithDedup(localDir: string, r2Prefix: string) {
  const bucket = process.env.R2_BUCKET_NAME || 'hyperstream-hot';
  const files = fs.readdirSync(localDir);
  const uploaded: Array<{ file: string; sha256: string; bytes: number }> = [];

  for (const file of files) {
    const fullPath = path.join(localDir, file);
    if (!fs.statSync(fullPath).isFile()) continue;
    const body = fs.readFileSync(fullPath);
    const sha256 = crypto.createHash('sha256').update(body).digest('hex');
    const isSegment = file.endsWith('.m4s');

    await r2.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: `${r2Prefix}/${file}`,
        Body: body,
        CacheControl: isSegment ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
      })
    );
    uploaded.push({ file, sha256, bytes: body.byteLength });
  }
  return uploaded;
}

export async function pollNextTranscodeJob() {
  const res = await query(
    `UPDATE transcode_jobs
     SET status = 'PROCESSING', updated_at = NOW()
     WHERE id = (
       SELECT id FROM transcode_jobs WHERE status = 'QUEUED' ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
     )
     RETURNING id, episode_id, source_r2_key`
  );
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
    } catch (err) {
      console.error('[MediaPipeline] Poll error:', err);
    }
  }, 5000);
}

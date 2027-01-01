import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

export interface ChunkValidationResult {
  index: number;
  sha256: string;
  byteSize: number;
  path: string;
}

export function sortChunkFilenamesNumerically(filenames: string[]): string[] {
  const chunkPattern = /^chunk_(\d+)\.part$/;
  return filenames
    .filter((name) => chunkPattern.test(name))
    .sort((a, b) => {
      const idxA = parseInt(a.match(chunkPattern)![1], 10);
      const idxB = parseInt(b.match(chunkPattern)![1], 10);
      return idxA - idxB;
    });
}

export async function writeAndVerifyChunk(
  uploadDir: string,
  chunkIndex: number,
  data: Buffer,
  expectedSha256?: string
): Promise<ChunkValidationResult> {
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new Error('chunkIndex must be a non-negative integer');
  }
  const actualSha256 = crypto.createHash('sha256').update(data).digest('hex');
  if (expectedSha256 && actualSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
    throw new Error(`Chunk ${chunkIndex} checksum mismatch`);
  }

  fs.mkdirSync(uploadDir, { recursive: true });
  const target = path.join(uploadDir, `chunk_${chunkIndex}.part`);
  await fs.promises.writeFile(target, data);

  return {
    index: chunkIndex,
    sha256: actualSha256,
    byteSize: data.byteLength,
    path: target,
  };
}

/**
 * Streaming chunk assembler: fixes VIONEX-main's lexicographic sort bug
 * (`chunk_10` before `chunk_2`), eliminates full-file RAM buffering, and
 * verifies final SHA-256 digest before returning.
 */
export async function assembleChunksStreaming(
  uploadDir: string,
  outputPath: string,
  expectedTotalSha256?: string
): Promise<{ totalBytes: number; sha256: string; partsAssembled: number }> {
  const entries = await fs.promises.readdir(uploadDir);
  const sortedParts = sortChunkFilenamesNumerically(entries);
  if (sortedParts.length === 0) {
    throw new Error('No upload chunks found to assemble');
  }

  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
  const writeStream = fs.createWriteStream(outputPath);
  const hasher = crypto.createHash('sha256');
  let totalBytes = 0;

  try {
    for (const partName of sortedParts) {
      const partPath = path.join(uploadDir, partName);
      const readStream = fs.createReadStream(partPath);
      readStream.on('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hasher.update(buf);
        totalBytes += buf.byteLength;
      });
      await pipeline(readStream, writeStream, { end: false });
    }
    await new Promise<void>((resolve, reject) => {
      writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    writeStream.destroy();
    throw err;
  }

  const finalHash = hasher.digest('hex');
  if (expectedTotalSha256 && finalHash.toLowerCase() !== expectedTotalSha256.toLowerCase()) {
    await fs.promises.unlink(outputPath).catch(() => {});
    throw new Error('Assembled master SHA-256 checksum mismatch');
  }

  // Cleanup ephemeral chunk files immediately so we never double-store chunks + master
  for (const partName of sortedParts) {
    await fs.promises.unlink(path.join(uploadDir, partName)).catch(() => {});
  }

  return { totalBytes, sha256: finalHash, partsAssembled: sortedParts.length };
}

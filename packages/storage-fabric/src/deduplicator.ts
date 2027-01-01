import crypto from 'node:crypto';

export interface BlobRecord {
  sha256Hash: string;
  poolId: string;
  objectKey: string;
  byteSize: number;
  refCount: number;
}

export class InMemoryDeduplicator {
  private blobs = new Map<string, BlobRecord>();

  static hashBuffer(buf: Buffer): string {
    return crypto.createHash('sha256').update(buf).digest('hex');
  }

  putOrDeduplicate(
    buf: Buffer,
    poolId: string,
    objectKey: string
  ): { deduplicated: boolean; record: BlobRecord } {
    const hash = InMemoryDeduplicator.hashBuffer(buf);
    const existing = this.blobs.get(hash);
    if (existing) {
      existing.refCount += 1;
      return { deduplicated: true, record: existing };
    }
    const record: BlobRecord = {
      sha256Hash: hash,
      poolId,
      objectKey,
      byteSize: buf.byteLength,
      refCount: 1,
    };
    this.blobs.set(hash, record);
    return { deduplicated: false, record };
  }

  get(hash: string): BlobRecord | undefined {
    return this.blobs.get(hash);
  }
}

import * as argon2 from 'argon2';
import * as crypto from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { prisma } from '@vionex/database';

const IS_PROD = process.env.NODE_ENV === 'production';

function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET;
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (IS_PROD) {
    throw new Error('CRITICAL SECURITY: JWT_SECRET (>=32 chars) must be set in production');
  }
  return crypto.createHash('sha256').update(`hyper-stream-dev-${process.pid}-${osHostname()}`).digest('hex');
}

function osHostname(): string {
  try {
    return require('node:os').hostname();
  } catch {
    return 'localhost';
  }
}

const JWT_SECRET = resolveJwtSecret();
const JWT_EXPIRES_IN = '15m';
const REFRESH_EXPIRES_DAYS = 7;

export type Permission =
  | 'VIEW_PUBLIC_VIDEO'
  | 'UPLOAD_VIDEO'
  | 'EDIT_OWN_VIDEO'
  | 'DELETE_OWN_VIDEO'
  | 'MODERATE_CHANNEL'
  | 'MANAGE_COMPLIANCE'
  | 'MANAGE_FINANCE'
  | 'MANAGE_STORAGE'
  | 'ADMIN_ALL';

const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  USER: ['VIEW_PUBLIC_VIDEO'],
  CREATOR: ['VIEW_PUBLIC_VIDEO', 'UPLOAD_VIDEO', 'EDIT_OWN_VIDEO', 'DELETE_OWN_VIDEO', 'MODERATE_CHANNEL'],
  PARTNER: ['VIEW_PUBLIC_VIDEO', 'UPLOAD_VIDEO', 'EDIT_OWN_VIDEO', 'DELETE_OWN_VIDEO', 'MODERATE_CHANNEL'],
  MODERATOR: ['VIEW_PUBLIC_VIDEO', 'MODERATE_CHANNEL'],
  COMPLIANCE_OFFICER: ['VIEW_PUBLIC_VIDEO', 'MANAGE_COMPLIANCE', 'MODERATE_CHANNEL'],
  CONTENT_OPS: ['VIEW_PUBLIC_VIDEO', 'UPLOAD_VIDEO', 'EDIT_OWN_VIDEO', 'MODERATE_CHANNEL'],
  FINANCE_OPS: ['VIEW_PUBLIC_VIDEO', 'MANAGE_FINANCE'],
  ADMIN: ['VIEW_PUBLIC_VIDEO', 'UPLOAD_VIDEO', 'EDIT_OWN_VIDEO', 'DELETE_OWN_VIDEO', 'MODERATE_CHANNEL', 'MANAGE_COMPLIANCE', 'MANAGE_FINANCE', 'MANAGE_STORAGE', 'ADMIN_ALL'],
  SUPER_ADMIN: ['VIEW_PUBLIC_VIDEO', 'UPLOAD_VIDEO', 'EDIT_OWN_VIDEO', 'DELETE_OWN_VIDEO', 'MODERATE_CHANNEL', 'MANAGE_COMPLIANCE', 'MANAGE_FINANCE', 'MANAGE_STORAGE', 'ADMIN_ALL'],
};

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
  sessionId: string;
}

export class AuthService {
  static hasPermission(role: string, permission: Permission): boolean {
    const perms = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.USER;
    return perms.includes('ADMIN_ALL') || perms.includes(permission);
  }

  static async hashPassword(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });
  }

  static async verifyPassword(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  static generateAccessToken(payload: TokenPayload): string {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
  }

  static verifyAccessToken(token: string): TokenPayload | null {
    try {
      return jwt.verify(token, JWT_SECRET) as TokenPayload;
    } catch {
      return null;
    }
  }

  static generateOpaqueToken(bytes = 48): string {
    return crypto.randomBytes(bytes).toString('base64url');
  }

  static async createSession(userId: string, ipAddress: string, userAgent: string) {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_EXPIRES_DAYS);
    // CSPRNG opaque refresh token (replaces insecure Math.random)
    const rawToken = this.generateOpaqueToken(48);
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const session = await prisma.userSession.create({
      data: {
        userId,
        tokenHash,
        ipAddress,
        userAgent,
        expiresAt,
      },
    });

    return { session, rawToken };
  }

  static async validateSession(sessionId: string): Promise<boolean> {
    const session = await prisma.userSession.findUnique({
      where: { id: sessionId },
    });
    if (!session || session.isRevoked || session.expiresAt < new Date()) {
      return false;
    }
    return true;
  }

  static async revokeSession(sessionId: string): Promise<void> {
    await prisma.userSession.update({
      where: { id: sessionId },
      data: { isRevoked: true },
    });
  }

  static async revokeSessionByRawToken(rawToken: string): Promise<boolean> {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const result = await prisma.userSession.updateMany({
      where: { tokenHash, isRevoked: false },
      data: { isRevoked: true },
    });
    return result.count > 0;
  }
}

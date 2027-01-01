import crypto from 'node:crypto';
import os from 'node:os';
import jwt from 'jsonwebtoken';

export type UserRole =
  | 'USER'
  | 'CREATOR'
  | 'PARTNER'
  | 'MODERATOR'
  | 'COMPLIANCE_OFFICER'
  | 'CONTENT_OPS'
  | 'FINANCE_OPS'
  | 'ADMIN'
  | 'SUPER_ADMIN';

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

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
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

const devFallbackSecret = crypto
  .createHash('sha256')
  .update(`hyper-stream-ephemeral-${process.pid}-${os.hostname()}`)
  .digest('hex');

export function getJwtAccessSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_ACCESS_SECRET (>=32 chars) must be configured in production');
  }
  return devFallbackSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hexKey, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hasPermission(role: string, permission: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role as UserRole] || ROLE_PERMISSIONS.USER;
  return perms.includes('ADMIN_ALL') || perms.includes(permission);
}

export function isOwnerOrAdmin(resourceOwnerId: string, actorUserId: string, actorRole: string): boolean {
  return resourceOwnerId === actorUserId || hasPermission(actorRole, 'ADMIN_ALL');
}

export function signAccessToken(payload: { userId: string; email: string; role: string; sessionId: string }): string {
  return jwt.sign(payload, getJwtAccessSecret(), { expiresIn: '15m' });
}

export function verifyAccessToken(token: string): { userId: string; email: string; role: string; sessionId: string } | null {
  try {
    return jwt.verify(token, getJwtAccessSecret()) as { userId: string; email: string; role: string; sessionId: string };
  } catch {
    return null;
  }
}

export function hashPin(pin: string): string {
  if (!/^\d{4}$/.test(pin)) throw new Error('Parental PIN must be exactly 4 digits');
  return hashPassword(pin);
}

export function verifyPin(pin: string, pinHash: string): boolean {
  if (!/^\d{4}$/.test(pin)) return false;
  return verifyPassword(pin, pinHash);
}

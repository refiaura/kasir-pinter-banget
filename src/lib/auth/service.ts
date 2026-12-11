import { and, asc, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { auditLogs, sessions, stores, users, type Role, type User } from "@/lib/db/schema";
import { hashPassword, passwordProblem, verifyPassword } from "./password";

export type Db = DrizzleD1Database<Record<string, never>>;

/** Rate limit login (FR-3): 5 gagal beruntun -> kunci 5 menit. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MS = 5 * 60 * 1000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "kasir_session";

export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSeconds?: number,
    /** Pesan validasi per kolom (mis. harga negatif), kunci = nama kolom. */
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export interface SessionUser {
  id: string;
  storeId: string;
  storeName: string;
  name: string;
  emailOrUsername: string;
  role: Role;
}

function normalizeIdentifier(identifier: string): string {
  return identifier.trim().toLowerCase();
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function createSession(
  db: Db,
  user: Pick<User, "id" | "storeId">,
  now: number,
): Promise<string> {
  const token = newSessionToken();
  await db.insert(sessions).values({
    id: await sha256Hex(token),
    userId: user.id,
    storeId: user.storeId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    revokedAt: null,
  });
  return token;
}

function audit(
  db: Db,
  storeId: string,
  actorId: string | null,
  action: string,
  detail: Record<string, unknown> | null,
  now: number,
) {
  return db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    storeId,
    actorId,
    action,
    detail: detail ? JSON.stringify(detail) : null,
    createdAt: now,
  });
}

export interface RegisterInput {
  storeName: string;
  name: string;
  email: string;
  password: string;
}

/** US-001 / FR-1: daftar pemilik + buat toko, atomik lewat batch D1. */
export async function registerOwner(
  db: Db,
  input: RegisterInput,
  now = Date.now(),
): Promise<{ user: SessionUser; token: string }> {
  const storeName = input.storeName.trim();
  const name = input.name.trim();
  const email = normalizeIdentifier(input.email);
  if (!storeName) throw new AuthError(422, "Nama toko wajib diisi.");
  if (!name) throw new AuthError(422, "Nama pemilik wajib diisi.");
  if (!isEmail(email)) throw new AuthError(422, "Format email tidak valid.");
  const problem = passwordProblem(input.password);
  if (problem) throw new AuthError(422, problem);

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.emailOrUsername, email))
    .limit(1);
  if (existing.length > 0) throw new AuthError(409, "Email sudah terpakai. Silakan masuk.");

  const storeId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const token = newSessionToken();
  const passwordHash = await hashPassword(input.password);
  await db.batch([
    db
      .insert(stores)
      .values({ id: storeId, name: storeName, timezone: "Asia/Jakarta", createdAt: now }),
    db.insert(users).values({
      id: userId,
      storeId,
      name,
      emailOrUsername: email,
      passwordHash,
      role: "owner",
      isActive: true,
      failedLoginCount: 0,
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(sessions).values({
      id: await sha256Hex(token),
      userId,
      storeId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      revokedAt: null,
    }),
    audit(db, storeId, userId, "auth.register", null, now),
  ]);
  return {
    user: { id: userId, storeId, storeName, name, emailOrUsername: email, role: "owner" },
    token,
  };
}

/** US-002 / FR-2, FR-3, FR-4: login akun, rate limit, akun nonaktif ditolak. */
export async function login(
  db: Db,
  identifier: string,
  password: string,
  now = Date.now(),
): Promise<{ user: SessionUser; token: string }> {
  const generic = new AuthError(401, "Email/username atau password salah.");
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.emailOrUsername, normalizeIdentifier(identifier)))
    .limit(1);
  const user = rows[0];
  if (!user) throw generic;

  if (user.lockedUntil && user.lockedUntil > now) {
    throw new AuthError(
      429,
      "Terlalu banyak percobaan login gagal. Coba lagi nanti.",
      Math.ceil((user.lockedUntil - now) / 1000),
    );
  }

  const ok = user.isActive && (await verifyPassword(password, user.passwordHash));
  if (!ok) {
    const failed = user.failedLoginCount + 1;
    const lockedUntil = failed >= MAX_FAILED_LOGINS ? now + LOCK_MS : null;
    await db.batch([
      db
        .update(users)
        .set({ failedLoginCount: lockedUntil ? 0 : failed, lockedUntil, updatedAt: now })
        .where(eq(users.id, user.id)),
      audit(db, user.storeId, user.id, "auth.login_failed", { locked: Boolean(lockedUntil) }, now),
    ]);
    if (lockedUntil) {
      throw new AuthError(
        429,
        "Terlalu banyak percobaan login gagal. Coba lagi nanti.",
        Math.ceil(LOCK_MS / 1000),
      );
    }
    throw generic;
  }

  await db
    .update(users)
    .set({ failedLoginCount: 0, lockedUntil: null, updatedAt: now })
    .where(eq(users.id, user.id));
  const token = await createSession(db, user, now);
  await audit(db, user.storeId, user.id, "auth.login", null, now);
  const storeRows = await db
    .select({ name: stores.name })
    .from(stores)
    .where(eq(stores.id, user.storeId))
    .limit(1);
  return {
    user: {
      id: user.id,
      storeId: user.storeId,
      storeName: storeRows[0]?.name ?? "",
      name: user.name,
      emailOrUsername: user.emailOrUsername,
      role: user.role,
    },
    token,
  };
}

/** Sesi dari token cookie; null bila tidak ada/kedaluwarsa/dicabut/nonaktif. */
export async function getSessionUser(
  db: Db,
  token: string | undefined,
  now = Date.now(),
): Promise<SessionUser | null> {
  if (!token) return null;
  const rows = await db
    .select({
      sessionStoreId: sessions.storeId,
      expiresAt: sessions.expiresAt,
      revokedAt: sessions.revokedAt,
      userId: users.id,
      userStoreId: users.storeId,
      name: users.name,
      emailOrUsername: users.emailOrUsername,
      role: users.role,
      isActive: users.isActive,
      storeName: stores.name,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(stores, eq(stores.id, sessions.storeId))
    .where(eq(sessions.id, await sha256Hex(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.revokedAt || row.expiresAt <= now) return null;
  if (!row.isActive) return null;
  // store_id selalu dari sesi (FR-6), dan harus cocok dengan toko pengguna.
  if (row.sessionStoreId !== row.userStoreId) return null;
  return {
    id: row.userId,
    storeId: row.sessionStoreId,
    storeName: row.storeName,
    name: row.name,
    emailOrUsername: row.emailOrUsername,
    role: row.role,
  };
}

export async function logout(db: Db, token: string | undefined, now = Date.now()): Promise<void> {
  if (!token) return;
  const id = await sha256Hex(token);
  const rows = await db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
  const session = rows[0];
  if (!session || session.revokedAt) return;
  await db.batch([
    db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, id)),
    audit(db, session.storeId, session.userId, "auth.logout", null, now),
  ]);
}

export function requireLogin(user: SessionUser | null): SessionUser {
  if (!user) throw new AuthError(401, "Silakan masuk terlebih dahulu.");
  return user;
}

export function requireOwner(user: SessionUser | null): SessionUser {
  if (!user) throw new AuthError(401, "Silakan masuk terlebih dahulu.");
  if (user.role !== "owner") throw new AuthError(403, "Hanya pemilik yang boleh melakukan ini.");
  return user;
}

export interface PublicUser {
  id: string;
  name: string;
  emailOrUsername: string;
  role: Role;
  isActive: boolean;
  createdAt: number;
}

/** US-003: daftar pengguna toko pemilik yang login (isolasi tenant). */
export async function listUsers(db: Db, owner: SessionUser): Promise<PublicUser[]> {
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.storeId, owner.storeId))
    .orderBy(asc(users.createdAt));
  return rows.map((u) => ({
    id: u.id,
    name: u.name,
    emailOrUsername: u.emailOrUsername,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt,
  }));
}

export async function createCashier(
  db: Db,
  owner: SessionUser,
  input: { name: string; identifier: string; password: string },
  now = Date.now(),
): Promise<PublicUser> {
  const name = input.name.trim();
  const identifier = normalizeIdentifier(input.identifier);
  if (!name) throw new AuthError(422, "Nama kasir wajib diisi.");
  if (!identifier || /\s/.test(identifier))
    throw new AuthError(422, "Username/email kasir tidak valid.");
  const problem = passwordProblem(input.password);
  if (problem) throw new AuthError(422, problem);
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.emailOrUsername, identifier))
    .limit(1);
  if (existing.length > 0) throw new AuthError(409, "Username/email sudah terpakai.");

  const id = crypto.randomUUID();
  await db.batch([
    db.insert(users).values({
      id,
      storeId: owner.storeId,
      name,
      emailOrUsername: identifier,
      passwordHash: await hashPassword(input.password),
      role: "cashier",
      isActive: true,
      failedLoginCount: 0,
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
    }),
    audit(db, owner.storeId, owner.id, "users.create_cashier", { targetUserId: id }, now),
  ]);
  return { id, name, emailOrUsername: identifier, role: "cashier", isActive: true, createdAt: now };
}

/**
 * US-003: nonaktifkan/aktifkan kasir atau reset password-nya.
 * Target wajib kasir di toko yang sama (isolasi tenant); penonaktifan dan
 * reset password memutus semua sesi aktif target (FR-4).
 */
export async function updateCashier(
  db: Db,
  owner: SessionUser,
  input: { userId: string; isActive?: boolean; password?: string },
  now = Date.now(),
): Promise<PublicUser> {
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.id, input.userId), eq(users.storeId, owner.storeId)))
    .limit(1);
  const target = rows[0];
  if (!target) throw new AuthError(404, "Pengguna tidak ditemukan di toko ini.");
  if (target.role !== "cashier")
    throw new AuthError(422, "Akun pemilik tidak bisa diubah dari menu pengguna.");

  const patch: Partial<User> = { updatedAt: now };
  if (input.isActive !== undefined) patch.isActive = input.isActive;
  if (input.password !== undefined) {
    const problem = passwordProblem(input.password);
    if (problem) throw new AuthError(422, problem);
    patch.passwordHash = await hashPassword(input.password);
    patch.failedLoginCount = 0;
    patch.lockedUntil = null;
  }
  const revokeSessions = input.isActive === false || input.password !== undefined;
  const update = db.update(users).set(patch).where(eq(users.id, target.id));
  const log = audit(
    db,
    owner.storeId,
    owner.id,
    input.password !== undefined ? "users.reset_password" : "users.set_active",
    { targetUserId: target.id, isActive: patch.isActive ?? target.isActive },
    now,
  );
  if (revokeSessions) {
    await db.batch([
      update,
      log,
      db
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.userId, target.id), isNull(sessions.revokedAt))),
    ]);
  } else {
    await db.batch([update, log]);
  }
  return {
    id: target.id,
    name: target.name,
    emailOrUsername: target.emailOrUsername,
    role: target.role,
    isActive: patch.isActive ?? target.isActive,
    createdAt: target.createdAt,
  };
}

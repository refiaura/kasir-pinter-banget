import { beforeEach, describe, expect, it } from "vitest";
import {
  AuthError,
  createCashier,
  getSessionUser,
  listUsers,
  login,
  logout,
  registerOwner,
  requireOwner,
  updateCashier,
  type Db,
} from "@/lib/auth/service";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { createTestDb } from "./helpers/d1-shim";

let db: Db;
const T0 = 1_700_000_000_000;

beforeEach(() => {
  db = createTestDb();
});

async function register(email = "pemilik@toko.id", storeName = "Warung Berkah") {
  return registerOwner(db, { storeName, name: "Refi", email, password: "password-kuat" }, T0);
}

describe("password PBKDF2", () => {
  it("hash berformat tercatat dan terverifikasi", async () => {
    const hash = await hashPassword("rahasia-123");
    expect(hash).toMatch(/^pbkdf2-sha256\$210000\$/);
    expect(await verifyPassword("rahasia-123", hash)).toBe(true);
    expect(await verifyPassword("salah", hash)).toBe(false);
  });
});

describe("US-001 daftar pemilik dan buat toko", () => {
  it("membuat toko + pemilik dan sesi langsung aktif", async () => {
    const { user, token } = await register();
    expect(user.role).toBe("owner");
    expect(user.storeName).toBe("Warung Berkah");
    const session = await getSessionUser(db, token, T0 + 1000);
    expect(session?.id).toBe(user.id);
    expect(session?.storeId).toBe(user.storeId);
  });

  it("menolak email duplikat (409) dan password lemah (422)", async () => {
    await register();
    await expect(register()).rejects.toMatchObject({ status: 409 });
    await expect(
      registerOwner(
        db,
        { storeName: "Lain", name: "X", email: "lain@toko.id", password: "pendek" },
        T0,
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
});

describe("US-002 login akun", () => {
  it("login benar, password salah generik, logout memutus sesi", async () => {
    await register();
    const { user, token } = await login(db, "PEMILIK@toko.id", "password-kuat", T0 + 1);
    expect(user.role).toBe("owner");
    await expect(login(db, "pemilik@toko.id", "salah-password", T0 + 2)).rejects.toMatchObject({
      status: 401,
      message: "Email/username atau password salah.",
    });
    await expect(login(db, "tidak-ada@toko.id", "password-kuat", T0 + 3)).rejects.toMatchObject({
      status: 401,
      message: "Email/username atau password salah.",
    });
    await logout(db, token, T0 + 4);
    expect(await getSessionUser(db, token, T0 + 5)).toBeNull();
  });

  it("rate limit: 5 gagal mengunci 5 menit dengan sisa waktu (FR-3)", async () => {
    await register();
    for (let i = 0; i < 4; i++) {
      await expect(login(db, "pemilik@toko.id", "salah", T0 + i)).rejects.toMatchObject({
        status: 401,
      });
    }
    const locked = await login(db, "pemilik@toko.id", "salah", T0 + 10).catch((e) => e);
    expect(locked).toBeInstanceOf(AuthError);
    expect(locked.status).toBe(429);
    expect(locked.retryAfterSeconds).toBe(300);
    // Password benar pun ditolak selama terkunci.
    await expect(login(db, "pemilik@toko.id", "password-kuat", T0 + 60_000)).rejects.toMatchObject({
      status: 429,
    });
    // Setelah kunci lewat, login benar berhasil lagi.
    const after = await login(db, "pemilik@toko.id", "password-kuat", T0 + 10 + 5 * 60 * 1000 + 1);
    expect(after.user.role).toBe("owner");
  });
});

describe("US-003 kelola akun kasir", () => {
  it("kasir bisa login; penonaktifan memutus sesi dan menolak login", async () => {
    const { user: owner } = await register();
    const cashier = await createCashier(
      db,
      owner,
      { name: "Budi", identifier: "budi", password: "kasir-kuat-1" },
      T0,
    );
    const { user: loggedIn, token } = await login(db, "budi", "kasir-kuat-1", T0 + 1);
    expect(loggedIn.role).toBe("cashier");
    expect(loggedIn.storeId).toBe(owner.storeId);

    await updateCashier(db, owner, { userId: cashier.id, isActive: false }, T0 + 2);
    expect(await getSessionUser(db, token, T0 + 3)).toBeNull();
    await expect(login(db, "budi", "kasir-kuat-1", T0 + 4)).rejects.toMatchObject({
      status: 401,
    });
  });

  it("reset password: password lama gugur, sesi lama putus", async () => {
    const { user: owner } = await register();
    const cashier = await createCashier(
      db,
      owner,
      { name: "Budi", identifier: "budi", password: "kasir-kuat-1" },
      T0,
    );
    const { token } = await login(db, "budi", "kasir-kuat-1", T0 + 1);
    await updateCashier(db, owner, { userId: cashier.id, password: "kasir-baru-99" }, T0 + 2);
    expect(await getSessionUser(db, token, T0 + 3)).toBeNull();
    await expect(login(db, "budi", "kasir-kuat-1", T0 + 4)).rejects.toMatchObject({ status: 401 });
    const relogin = await login(db, "budi", "kasir-baru-99", T0 + 5);
    expect(relogin.user.role).toBe("cashier");
  });

  it("kasir ditolak fungsi pemilik di server (403)", async () => {
    const { user: owner } = await register();
    await createCashier(
      db,
      owner,
      { name: "Budi", identifier: "budi", password: "kasir-kuat-1" },
      T0,
    );
    const { user: cashier } = await login(db, "budi", "kasir-kuat-1", T0 + 1);
    expect(() => requireOwner(cashier)).toThrowError(expect.objectContaining({ status: 403 }));
    expect(() => requireOwner(null)).toThrowError(expect.objectContaining({ status: 401 }));
  });
});

describe("isolasi tenant (FR-6)", () => {
  it("pemilik toko lain tidak melihat/mengubah kasir toko ini", async () => {
    const { user: ownerA } = await register("a@toko.id", "Toko A");
    const cashierA = await createCashier(
      db,
      ownerA,
      { name: "Budi", identifier: "budi-a", password: "kasir-kuat-1" },
      T0,
    );
    const { user: ownerB } = await register("b@toko.id", "Toko B");

    const usersB = await listUsers(db, ownerB);
    expect(usersB.map((u) => u.id)).toEqual([ownerB.id]);
    expect(usersB.some((u) => u.id === cashierA.id)).toBe(false);

    await expect(
      updateCashier(db, ownerB, { userId: cashierA.id, isActive: false }, T0 + 1),
    ).rejects.toMatchObject({ status: 404 });

    // Kasir A tetap bisa login: tidak tersentuh pemilik B.
    const { user } = await login(db, "budi-a", "kasir-kuat-1", T0 + 2);
    expect(user.storeId).toBe(ownerA.storeId);
  });
});

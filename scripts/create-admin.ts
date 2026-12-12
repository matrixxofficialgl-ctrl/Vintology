/**
 * Create (or promote) the first super-admin on the database in DATABASE_URL.
 *
 *   DATABASE_URL=... npx tsx --conditions=react-server scripts/create-admin.ts you@example.com "Your Name"
 *
 * A new account gets a strong random password, printed once — sign in and change it.
 * An existing account keeps its password and is given the super_admin role.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { db } from "../src/server/db";
import { hashPassword } from "../src/server/auth/crypto";

async function main() {
  const [emailArg, ...nameParts] = process.argv.slice(2);
  const email = emailArg?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Usage: create-admin.ts <email> "<name>"');
  const name = nameParts.join(" ").trim() || "Administrator";
  const role = await db.role.findUniqueOrThrow({ where: { key: "super_admin" } });

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    await db.userRole.upsert({
      where: { userId_roleId: { userId: existing.id, roleId: role.id } },
      update: {},
      create: { userId: existing.id, roleId: role.id },
    });
    console.log(`✓ ${email} is now a super admin (password unchanged).`);
    return;
  }

  const password = randomBytes(12).toString("base64url");
  await db.user.create({
    data: {
      email,
      name,
      passwordHash: await hashPassword(password),
      emailVerifiedAt: new Date(),
      profile: { create: { displayName: name } },
      roles: { create: [{ roleId: role.id }] },
    },
  });
  console.log(`✓ Super admin created: ${email}`);
  console.log(`  Temporary password: ${password}`);
  console.log("  Sign in and change it from Account → Security.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

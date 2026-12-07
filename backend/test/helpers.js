import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Aponta o banco e os uploads para uma pasta temporária. Chamar antes de importar src/. */
export async function setupTestEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vychat-test-"));
  process.env.DATABASE_FILE = path.join(dir, "test.sqlite");
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  process.env.JWT_SECRET = "test-secret";
  process.env.SEED_DEMO_USERS = "false";
  process.env.ADMIN_PASSWORD = "test-admin-pass";
  const { migrate } = await import("../src/db/database.js");
  migrate();
  return { dir };
}

/** Cria usuários e conversas de teste. */
export async function fixtures() {
  const repo = await import("../src/db/repository.js");
  const n = Math.random().toString(36).slice(2, 8);
  const admin = repo.createUser({ username: `adm${n}`, displayName: "Ana", password: "x12345" });
  const member = repo.createUser({ username: `mem${n}`, displayName: "Beto", password: "x12345" });
  const group = repo.createConversation({ type: "group", title: "Grupo", memberIds: [admin.id, member.id], createdBy: admin.id });
  const direct = repo.ensureDirectConversation(admin.id, member.id);
  return { repo, admin, member, group, direct };
}

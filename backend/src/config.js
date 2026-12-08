import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..", "..");

dotenv.config({ path: path.resolve(rootDir, ".env") });

export const config = {
  rootDir,
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT || 3000),
  uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR || "uploads"),
  maxUploadSize: Number(process.env.MAX_UPLOAD_SIZE || 2147483648),
  appUrl: process.env.APP_URL || "http://localhost:3000",
  trustProxy: process.env.TRUST_PROXY === "true",
  jwtSecret: process.env.JWT_SECRET || "dev-secret-change-me",
  databaseFile: path.resolve(rootDir, process.env.DATABASE_FILE || "backend/data/chat.sqlite"),
  adminUsername: process.env.ADMIN_USERNAME || "admin",
  adminPassword: process.env.ADMIN_PASSWORD || "admin123",
  seedDemoUsers: process.env.SEED_DEMO_USERS !== "false",
  frontendDist: path.resolve(rootDir, process.env.FRONTEND_DIST || "frontend/dist")
};

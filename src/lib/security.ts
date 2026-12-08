import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { OrderEvidenceEvent, UserRole } from "./types";

interface RuntimeSecrets {
  sessionSecret: string;
  evidenceSecret: string;
}

const g = globalThis as typeof globalThis & {
  __corsoSecrets?: RuntimeSecrets;
  __corsoRateBuckets?: Map<string, { count: number; resetAt: number }>;
};

function getRuntimeSecrets(): RuntimeSecrets {
  if (g.__corsoSecrets) return g.__corsoSecrets;

  const envSession = process.env.CORSO_SESSION_SECRET;
  const envEvidence = process.env.CORSO_EVIDENCE_SECRET;
  if (envSession && envSession.length >= 32 && envEvidence && envEvidence.length >= 32) {
    g.__corsoSecrets = { sessionSecret: envSession, evidenceSecret: envEvidence };
    return g.__corsoSecrets;
  }

  const dataDir = process.env.VERCEL
    ? os.tmpdir()
    : path.join(process.cwd(), "data");
  const secretFile = path.join(dataDir, ".runtime-secrets.json");
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (fs.existsSync(secretFile)) {
      const parsed = JSON.parse(fs.readFileSync(secretFile, "utf8")) as Partial<RuntimeSecrets>;
      if (parsed.sessionSecret && parsed.evidenceSecret) {
        g.__corsoSecrets = {
          sessionSecret: envSession || parsed.sessionSecret,
          evidenceSecret: envEvidence || parsed.evidenceSecret,
        };
        return g.__corsoSecrets;
      }
    }
    const generated: RuntimeSecrets = {
      sessionSecret: envSession || crypto.randomBytes(48).toString("hex"),
      evidenceSecret: envEvidence || crypto.randomBytes(48).toString("hex"),
    };
    fs.writeFileSync(secretFile, JSON.stringify(generated, null, 2), { mode: 0o600 });
    g.__corsoSecrets = generated;
    return generated;
  } catch {
    g.__corsoSecrets = {
      sessionSecret: envSession || crypto.randomBytes(48).toString("hex"),
      evidenceSecret: envEvidence || crypto.randomBytes(48).toString("hex"),
    };
    return g.__corsoSecrets;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const stored = Buffer.from(hexDigest, "hex");
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export interface SessionTokenPayload {
  sid: string;
  uid: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  const { sessionSecret } = getRuntimeSecrets();
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", sessionSecret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const { sessionSecret } = getRuntimeSecrets();
  const expectedSig = crypto.createHmac("sha256", sessionSecret).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionTokenPayload;
    if (!decoded.sid || !decoded.uid || !decoded.role || typeof decoded.exp !== "number") {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export interface EvidenceHashInput {
  orderId: string;
  seq: number;
  stage: string;
  title: string;
  actorRole: string;
  tempC: number;
  tiltDeg: number;
  sealStatus: string;
  evidenceType: string;
  createdAt: string;
  prevHash: string;
}

export function computeEvidenceHash(input: EvidenceHashInput): string {
  const { evidenceSecret } = getRuntimeSecrets();
  const canonical = [
    input.orderId,
    String(input.seq),
    input.stage,
    input.title,
    input.actorRole,
    input.tempC.toFixed(2),
    input.tiltDeg.toFixed(2),
    input.sealStatus,
    input.evidenceType,
    input.createdAt,
    input.prevHash,
  ].join("|");
  return crypto.createHmac("sha256", evidenceSecret).update(canonical, "utf8").digest("hex");
}

export function verifyEvidenceChain(events: OrderEvidenceEvent[]): boolean {
  if (events.length === 0) return false;
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let expectedPrev = "GENESIS_00000000000000000000000000000000";
  for (const ev of sorted) {
    if (ev.prevHash !== expectedPrev) return false;
    const recomputed = computeEvidenceHash({
      orderId: ev.orderId,
      seq: ev.seq,
      stage: ev.stage,
      title: ev.title,
      actorRole: ev.actorRole,
      tempC: ev.tempC,
      tiltDeg: ev.tiltDeg,
      sealStatus: ev.sealStatus,
      evidenceType: ev.evidenceType,
      createdAt: ev.createdAt,
      prevHash: ev.prevHash,
    });
    const a = Buffer.from(ev.eventHash, "utf8");
    const b = Buffer.from(recomputed, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return false;
    }
    expectedPrev = ev.eventHash;
  }
  return true;
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOtp4(): string {
  return String(crypto.randomInt(1000, 9999));
}

export function generateSealCode(): string {
  const hex = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SEAL-${hex}`;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  if (!g.__corsoRateBuckets) {
    g.__corsoRateBuckets = new Map();
  }
  const buckets = g.__corsoRateBuckets;
  const now = Date.now();

  if (buckets.size > 2000) {
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSec: 0,
  };
}

export function luhnCheck(cardDigits: string): boolean {
  const clean = cardDigits.replace(/\D/g, "");
  if (clean.length < 13 || clean.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = clean.length - 1; i >= 0; i -= 1) {
    let digit = parseInt(clean[i], 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function sanitizeText(input: string, maxLength = 2000): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

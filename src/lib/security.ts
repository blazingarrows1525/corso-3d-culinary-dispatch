import crypto from "node:crypto";
import type { OrderEvidenceEvent, UserRole } from "./types";

interface RuntimeSecrets {
  sessionSecret: string;
  evidenceSecret: string;
}

const g = globalThis as typeof globalThis & {
  __corsoSecrets?: RuntimeSecrets;
  __corsoRateBuckets?: Map<string, { count: number; resetAt: number }>;
};

export function validateSecretsConfigured(): RuntimeSecrets {
  if (g.__corsoSecrets) return g.__corsoSecrets;

  const envSession = process.env.CORSO_SESSION_SECRET?.trim() || "";
  const envEvidence = process.env.CORSO_EVIDENCE_SECRET?.trim() || "";

  if (envSession.length >= 32 && envEvidence.length >= 32) {
    g.__corsoSecrets = { sessionSecret: envSession, evidenceSecret: envEvidence };
    return g.__corsoSecrets;
  }

  const isBuildPhase = process.env.NEXT_PHASE?.includes("build");
  const isProdRuntime = process.env.NODE_ENV === "production" && !isBuildPhase;

  if (isProdRuntime) {
    throw new Error(
      "FATAL SECURITY ERROR: CORSO_SESSION_SECRET and CORSO_EVIDENCE_SECRET (>= 32 chars) must be set when NODE_ENV=production."
    );
  }

  // Development, build-time static analysis, and unit test ephemeral CSPRNG secrets (no disk fallback)
  g.__corsoSecrets = {
    sessionSecret: envSession.length >= 32 ? envSession : crypto.randomBytes(48).toString("hex"),
    evidenceSecret: envEvidence.length >= 32 ? envEvidence : crypto.randomBytes(48).toString("hex"),
  };
  return g.__corsoSecrets;
}

function getRuntimeSecrets(): RuntimeSecrets {
  return validateSecretsConfigured();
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
  detail: string;
  actorRole: string;
  actorName: string;
  tempC: number;
  tiltDeg: number;
  sealStatus: string;
  evidenceType: string;
  createdAt: string;
  prevHash: string;
}

const signEvidence = (text: string) =>
  crypto.createHmac("sha256", getRuntimeSecrets().evidenceSecret).update(text, "utf8").digest("hex");

/** Signs everything a customer can read about a step, together with the signature of the step before. */
export function computeEvidenceHash(e: EvidenceHashInput): string {
  return signEvidence(
    JSON.stringify([
      e.orderId, e.seq, e.stage, e.title, e.detail, e.actorRole, e.actorName,
      e.tempC.toFixed(2), e.tiltDeg.toFixed(2), e.sealStatus, e.evidenceType, e.createdAt, e.prevHash,
    ])
  );
}

/** Steps signed before 22 December 2026 left out `detail` and `actorName`. New steps never match this. */
function legacyEvidenceHash(e: EvidenceHashInput): string {
  return signEvidence(
    [
      e.orderId, e.seq, e.stage, e.title, e.actorRole,
      e.tempC.toFixed(2), e.tiltDeg.toFixed(2), e.sealStatus, e.evidenceType, e.createdAt, e.prevHash,
    ].join("|")
  );
}

export const CHAIN_START = "GENESIS_00000000000000000000000000000000";

/** One answer per step, in order: is it unedited, and does it follow the step before it? */
export function checkEvidenceChain(events: OrderEvidenceEvent[]): boolean[] {
  let prev = CHAIN_START;
  return [...events]
    .sort((a, b) => a.seq - b.seq)
    .map((ev) => {
      const ok =
        ev.prevHash === prev &&
        [computeEvidenceHash(ev), legacyEvidenceHash(ev)].some((h) => safeEqualString(h, ev.eventHash));
      prev = ev.eventHash;
      return ok;
    });
}

export function verifyEvidenceChain(events: OrderEvidenceEvent[]): boolean {
  return events.length > 0 && checkEvidenceChain(events).every(Boolean);
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOtp6(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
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

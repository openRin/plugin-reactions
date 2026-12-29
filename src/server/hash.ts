import { isMissingTableError } from "./storage.ts";

const TEXT_ENCODER = new TextEncoder();
const AUTH_SIGNING_SECRET_KEY = "auth.signing_secret";

export interface ExtractClientIpOptions {
  readonly trustForwardedFor?: boolean;
}

export interface VoterSaltEnv {
  readonly JWT_SECRET?: string;
  readonly SITE_ORIGIN?: string;
}

export async function resolveVoterHashSalt(
  db: D1Database,
  env?: VoterSaltEnv,
): Promise<string | undefined> {
  const envSecret = env?.JWT_SECRET?.trim();
  if (envSecret) return envSecret;
  try {
    const row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(AUTH_SIGNING_SECRET_KEY)
      .first<{ value_json?: string }>();
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json) as unknown;
      if (typeof parsed === "string" && parsed.trim()) {
        return parsed.trim();
      }
      if (parsed && typeof parsed === "object") {
        const secret = (parsed as { secret?: unknown }).secret;
        if (typeof secret === "string" && secret.trim()) return secret.trim();
      }
    }
  } catch (err) {
    if (!(err instanceof SyntaxError) && !isMissingTableError(err)) {
      throw err;
    }
  }
  const siteOrigin = env?.SITE_ORIGIN?.trim();
  return siteOrigin || undefined;
}

export function getUtcDayBucket(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getUtcCutoffDayBucket(daysAgo = 7, now = new Date()): string {
  const cutoffMs = now.getTime() - daysAgo * 86_400_000;
  return new Date(cutoffMs).toISOString().slice(0, 10);
}

export async function computeVoterHash(
  ip: string,
  ua: string,
  dayBucket: string,
  secret?: string,
): Promise<string> {
  const normalizedSecret = secret?.trim();
  const payload = normalizedSecret
    ? `${ip}|${ua}|${dayBucket}|${normalizedSecret}|rin-reactions`
    : `${ip}|${ua}|${dayBucket}|rin-reactions`;
  const digest = await crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(payload));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export function extractClientIp(
  headers: {
    get?: (name: string) => string | null | undefined;
  },
  options?: ExtractClientIpOptions,
): string {
  const cfIp = headers.get?.("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  if (options?.trustForwardedFor) {
    const forwarded = headers.get?.("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded.slice(0, 64);
  }
  return "anon";
}

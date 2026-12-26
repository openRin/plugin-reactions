const TEXT_ENCODER = new TextEncoder();

export interface ExtractClientIpOptions {
  readonly trustForwardedFor?: boolean;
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

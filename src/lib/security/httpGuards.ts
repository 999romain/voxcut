import dns from "node:dns/promises";
import net from "node:net";
import { NextResponse } from "next/server";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let val = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith("::ffff:")) {
    const rest = ip.slice(7);
    if (net.isIPv4(rest)) {
      return isPrivateOrReservedIp(rest);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const mapped = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIp(mapped);
    }
  }

  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    const a = (n >>> 24) & 255;
    const b = (n >>> 16) & 255;
    // 0.0.0.0/8 (current network)
    if (a === 0) return true;
    // 10.0.0.0/8 (RFC1918)
    if (a === 10) return true;
    // 100.64.0.0/10 (CGNAT RFC6598)
    if (a === 100 && b >= 64 && b <= 127) return true;
    // 127.0.0.0/8 (loopback)
    if (a === 127) return true;
    // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 169 && b === 254) return true;
    // 172.16.0.0/12 (RFC1918)
    if (a === 172 && b >= 16 && b <= 31) return true;
    // 192.0.0.0/24, 192.0.2.0/24
    if (a === 192 && b === 0) return true;
    // 192.168.0.0/16 (RFC1918)
    if (a === 192 && b === 168) return true;
    // 198.18.0.0/15 (benchmarking)
    if (a === 198 && (b === 18 || b === 19)) return true;
    // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved/broadcast
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    // Loopback ::1, unspecified ::
    if (ip === "::1" || ip === "::" || /^0+(:0+)*:0*1?$/.test(ip)) return true;
    const firstHextet = ip.split(":")[0] || "";
    const firstVal = parseInt(firstHextet, 16);
    if (Number.isNaN(firstVal)) return true;
    // Unique local fc00::/7
    if ((firstVal & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((firstVal & 0xffc0) === 0xfe80) return true;
    // Multicast ff00::/8
    if ((firstVal & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

/**
 * Fast synchronous check for obviously unsafe URLs (non-http(s), localhost, private IP literals).
 */
export function isObviouslyUnsafeUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return true;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return true;
  }
  if (parsed.username || parsed.password) {
    return true;
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  const stripped = host.replace(/^\[|\]$/g, "");
  if (net.isIP(stripped) !== 0) {
    return isPrivateOrReservedIp(stripped);
  }

  // Reject decimal/octal/hex obfuscated IPv4 hostnames like http://2130706433/ or http://0x7f000001/
  if (/^(0x[0-9a-f]+|\d+)$/i.test(stripped)) {
    return true;
  }

  return false;
}

/**
 * Full SSRF validation: verifies http/https scheme, blocks private/loopback/link-local hostnames
 * and resolves DNS to ensure no A/AAAA record points to an internal or reserved IP address.
 */
export async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error("URL invalide ou trop longue.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL invalide (http:// ou https:// requis).");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Seules les URL http:// et https:// publiques sont autorisées.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Les identifiants intégrés dans l'URL ne sont pas autorisés.");
  }
  if (isObviouslyUnsafeUrl(parsed.toString())) {
    throw new Error("Accès refusé aux adresses locales ou privées.");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIP(host) === 0) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      throw new Error(`Impossible de résoudre l'hôte "${host}".`);
    }
    if (!records || records.length === 0) {
      throw new Error(`Impossible de résoudre l'hôte "${host}".`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error("Accès refusé : cet hôte pointe vers une adresse réseau privée.");
      }
    }
  }

  return parsed;
}

/**
 * Downloads a remote public resource with manual SSRF-checked redirects and incremental
 * streaming byte limit so oversized responses are aborted before exhausting memory.
 */
export async function fetchPublicBinaryWithLimit(
  rawUrl: string,
  options: {
    maxBytes: number;
    maxRedirects?: number;
    timeoutMs?: number;
    userAgent?: string;
  }
): Promise<{ buffer: Buffer; contentType: string; finalUrl: URL }> {
  const maxRedirects = options.maxRedirects ?? 4;
  const timeoutMs = options.timeoutMs ?? 25000;
  let currentUrl = await assertSafePublicHttpUrl(rawUrl);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": options.userAgent ?? "Mozilla/5.0 VoxCutAudioFetcher/1.0",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hop === maxRedirects) {
        throw new Error("Trop de redirections ou redirection invalide.");
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafePublicHttpUrl(nextUrl);
      continue;
    }

    if (!res.ok) {
      throw new Error(`Impossible de télécharger le fichier (HTTP ${res.status}).`);
    }

    const contentType = res.headers.get("content-type") || "";
    const contentLengthHeader = res.headers.get("content-length");
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > options.maxBytes) {
        throw new Error(
          `Fichier distant trop volumineux (max ${Math.round(options.maxBytes / (1024 * 1024))} Mo).`
        );
      }
    }

    if (!res.body) {
      throw new Error("Réponse distante vide.");
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > options.maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(
            `Fichier distant trop volumineux (max ${Math.round(options.maxBytes / (1024 * 1024))} Mo).`
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    if (totalBytes === 0) {
      throw new Error("Fichier distant vide.");
    }

    return {
      buffer: Buffer.concat(chunks, totalBytes),
      contentType,
      finalUrl: currentUrl,
    };
  }

  throw new Error("Trop de redirections.");
}

/**
 * CSRF & Content-Type guard for mutating local API endpoints (POST/PATCH/DELETE).
 * Blocks cross-origin browser requests and HTML form / text/plain simple requests.
 */
export function verifyMutationRequest(
  request: Request,
  options: { requireJson?: boolean } = {}
): NextResponse | null {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Requête cross-site refusée." },
      { status: 403 }
    );
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const reqHost = (request.headers.get("host") || "").toLowerCase();
      const originHost = originUrl.host.toLowerCase();
      const isSameHost = reqHost && originHost === reqHost;
      const isLoopbackOrigin =
        originUrl.hostname === "localhost" ||
        originUrl.hostname === "127.0.0.1" ||
        originUrl.hostname === "[::1]";
      const reqPort = reqHost.includes(":") ? reqHost.split(":").pop() : "";
      const originPort = originUrl.port || (originUrl.protocol === "https:" ? "443" : "80");

      if (!isSameHost && !(isLoopbackOrigin && (!reqPort || reqPort === originPort))) {
        return NextResponse.json(
          { error: "Origine non autorisée." },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "En-tête Origin invalide." },
        { status: 403 }
      );
    }
  }

  if (options.requireJson) {
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return NextResponse.json(
        { error: "Content-Type application/json requis." },
        { status: 415 }
      );
    }
  }

  return null;
}

/**
 * Resolves a safe local base URL for Remotion server-side rendering without trusting arbitrary Host headers.
 */
export function resolveSafeRenderBaseUrl(request: Request): string {
  const envUrl = process.env.VOXCUT_BASE_URL?.trim();
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // Fall through to safe loopback default
    }
  }

  try {
    const reqUrl = new URL(request.url);
    const host = reqUrl.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") {
      return reqUrl.origin;
    }
  } catch {
    // Ignore malformed request URL
  }

  const port = process.env.PORT && /^\d+$/.test(process.env.PORT) ? process.env.PORT : "3000";
  return `http://127.0.0.1:${port}`;
}

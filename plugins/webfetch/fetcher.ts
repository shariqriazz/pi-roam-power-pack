// SSRF-safe HTTP/HTTPS fetcher with DNS-pinned sockets, redirect-scoped cookies, and decoded byte limits.

import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import type { Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { htmlToMarkdown, htmlToText } from "./html-to-markdown.ts";

export type FetchFormat = "markdown" | "text" | "html";

export type FetchOptions = {
	readonly url: string;
	readonly format: FetchFormat;
	readonly timeoutSeconds: number;
	readonly maxBytes: number;
	readonly allowPrivate: boolean;
	readonly userAgent?: string;
	readonly signal?: AbortSignal;
};

export type FetchResult = {
	readonly url: string;
	readonly finalUrl: string;
	readonly status: number;
	readonly contentType: string;
	readonly format: FetchFormat;
	readonly content: string;
	readonly bytes: number;
	readonly truncated: boolean;
};

const MAX_REDIRECTS = 10;
const DEFAULT_USER_AGENT = "PiRoamPowerPack/0.1 (+https://github.com/shariqriazz/pi-roam-power-pack)";

/** Checks whether an IPv4 address belongs to a private, loopback, link-local, or reserved range. */
export function isBlockedIpv4(ip: string): boolean {
	const parts = ip.split(".").map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
	const [a, b] = parts as [number, number, number, number];
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
	if (a === 169 && b === 254) return true; // link-local & cloud metadata
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 192 && b === 0) return true;
	if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
	if (a >= 224) return true; // multicast & reserved
	return false;
}

/** Parses an IPv6 address (with optional `::` compression and trailing IPv4 dotted-quad) into 8 16-bit hextets. */
function parseIpv6Hextets(raw: string): number[] | undefined {
	let ip = raw.toLowerCase().split("%")[0] ?? "";
	if (ip === "") return undefined;

	// Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) into two hex hextets.
	const lastColon = ip.lastIndexOf(":");
	if (lastColon !== -1 && ip.slice(lastColon + 1).includes(".")) {
		const ipv4 = ip.slice(lastColon + 1);
		const octets = ipv4.split(".").map(Number);
		if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return undefined;
		const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
		const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
		ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
	}

	const parts = ip.split("::");
	if (parts.length > 2) return undefined;

	const parseSide = (side: string): number[] | undefined => {
		if (side === "") return [];
		const groups = side.split(":");
		const out: number[] = [];
		for (const group of groups) {
			if (!/^[0-9a-f]{1,4}$/.test(group)) return undefined;
			out.push(Number.parseInt(group, 16));
		}
		return out;
	};

	const left = parseSide(parts[0]!);
	if (left === undefined) return undefined;
	if (parts.length === 1) return left.length === 8 ? left : undefined;

	const right = parseSide(parts[1]!);
	if (right === undefined) return undefined;
	const missing = 8 - left.length - right.length;
	if (missing < 1) return undefined;
	return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function hextetsToIpv4(hi: number, lo: number): string {
	return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

/** Checks whether an IPv6 address (including transitional, mapped, 6to4, Teredo, and non-canonical forms) is non-public. */
export function isBlockedIpv6(raw: string): boolean {
	const h = parseIpv6Hextets(raw);
	if (h === undefined) return true;
	const [h0, h1, h2, h3, h4, h5, h6, h7] = h as [number, number, number, number, number, number, number, number];

	// ::/96 (unspecified ::, loopback ::1, and IPv4-compatible ::a.b.c.d)
	if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) return true;
	// ::ffff:0:0/96 (IPv4-mapped) -> delegate embedded IPv4
	if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
		return isBlockedIpv4(hextetsToIpv4(h6, h7));
	}
	// ::ffff:0:0:0/96 (RFC 2765 IPv4-translated)
	if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) return true;
	// 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
	if (h0 === 0x0064 && h1 === 0xff9b && (h2 === 0 || h2 === 1)) return true;
	// 100::/64 (discard-only)
	if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;
	// 2001::/32 (Teredo) and 2001:db8::/32 (documentation)
	if (h0 === 0x2001 && (h1 === 0x0000 || h1 === 0x0db8)) return true;
	// 2002::/16 (6to4 embedding IPv4)
	if (h0 === 0x2002) return true;
	// fc00::/7 (unique local)
	if ((h0 & 0xfe00) === 0xfc00) return true;
	// fe80::/10 (link-local) and fec0::/10 (deprecated site-local)
	if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) return true;
	// ff00::/8 (multicast)
	if ((h0 & 0xff00) === 0xff00) return true;

	return false;
}

/** Checks whether any IPv4 or IPv6 address is blocked when private addresses are disallowed. */
export function isBlockedIp(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return isBlockedIpv4(address);
	if (family === 6) return isBlockedIpv6(address);
	return true;
}

type ResolvedTarget = { readonly address: string; readonly family: 4 | 6 };

async function lookupWithAbort(
	hostname: string,
	signal: AbortSignal,
): Promise<readonly { readonly address: string; readonly family: number }[]> {
	if (signal.aborted) throw new Error("webfetch: request aborted or timed out");
	return await new Promise((resolve, reject) => {
		const onAbort = () => reject(new Error("webfetch: DNS lookup aborted or timed out"));
		signal.addEventListener("abort", onAbort, { once: true });
		lookup(hostname, { all: true, verbatim: true }).then(
			(records) => {
				signal.removeEventListener("abort", onAbort);
				resolve(records);
			},
			(err) => {
				signal.removeEventListener("abort", onAbort);
				reject(err);
			},
		);
	});
}

async function resolveAndValidateHost(
	hostname: string,
	allowPrivate: boolean,
	signal: AbortSignal,
): Promise<readonly ResolvedTarget[]> {
	const bare = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
	const literalFamily = isIP(bare);
	if (literalFamily === 4 || literalFamily === 6) {
		if (!allowPrivate && isBlockedIp(bare)) {
			throw new Error(`webfetch: blocked non-public IP address ${bare}`);
		}
		return [{ address: bare, family: literalFamily }];
	}
	const lower = bare.toLowerCase();
	if (!allowPrivate && (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local"))) {
		throw new Error(`webfetch: blocked local hostname ${hostname}`);
	}
	const records = await lookupWithAbort(bare, signal);
	if (records.length === 0) throw new Error(`webfetch: could not resolve ${hostname}`);
	const targets: ResolvedTarget[] = [];
	for (const record of records) {
		if (!allowPrivate && isBlockedIp(record.address)) {
			throw new Error(`webfetch: ${hostname} resolved to blocked address ${record.address}`);
		}
		targets.push({ address: record.address, family: record.family === 6 ? 6 : 4 });
	}
	return targets;
}

function parseCharset(contentType: string): string {
	const match = /charset\s*=\s*"?([a-z0-9._-]+)"?/i.exec(contentType);
	return match?.[1]?.toLowerCase() ?? "utf-8";
}

function decodeBuffer(buffer: Buffer, contentType: string): string {
	const charset = parseCharset(contentType);
	try {
		return new TextDecoder(charset).decode(buffer);
	} catch {
		return new TextDecoder("utf-8").decode(buffer);
	}
}

type StoredCookie = {
	readonly value: string;
	readonly secure: boolean;
	readonly path: string;
	readonly expiresAt: number | undefined;
};

type CookieJar = Map<string, Map<string, StoredCookie>>;

function defaultCookiePath(pathname: string): string {
	if (!pathname.startsWith("/") || pathname === "/") return "/";
	const slash = pathname.lastIndexOf("/");
	return slash <= 0 ? "/" : pathname.slice(0, slash);
}

function updateCookies(jar: CookieJar, url: URL, setCookie: string[] | undefined): void {
	if (setCookie === undefined || setCookie.length === 0) return;
	let hostJar = jar.get(url.host);
	if (hostJar === undefined) {
		hostJar = new Map();
		jar.set(url.host, hostJar);
	}
	const now = Date.now();
	for (const raw of setCookie) {
		const segments = raw.split(";");
		const pair = segments[0]?.trim();
		if (pair === undefined) continue;
		const eq = pair.indexOf("=");
		if (eq <= 0) continue;
		const name = pair.slice(0, eq).trim();
		const value = pair.slice(eq + 1).trim();
		let secure = false;
		let path = defaultCookiePath(url.pathname);
		let expiresAt: number | undefined;
		let expired = false;

		for (const attrRaw of segments.slice(1)) {
			const trimmed = attrRaw.trim();
			if (trimmed === "") continue;
			const sep = trimmed.indexOf("=");
			const attrName = (sep === -1 ? trimmed : trimmed.slice(0, sep)).trim().toLowerCase();
			const attrVal = sep === -1 ? "" : trimmed.slice(sep + 1).trim();
			if (attrName === "secure") {
				secure = true;
			} else if (attrName === "path" && attrVal.startsWith("/")) {
				path = attrVal;
			} else if (attrName === "max-age") {
				const secs = Number.parseInt(attrVal, 10);
				if (Number.isFinite(secs)) {
					if (secs <= 0) expired = true;
					else expiresAt = now + secs * 1000;
				}
			} else if (attrName === "expires" && expiresAt === undefined) {
				const parsed = Date.parse(attrVal);
				if (Number.isFinite(parsed)) {
					if (parsed <= now) expired = true;
					else expiresAt = parsed;
				}
			}
		}

		if (expired) hostJar.delete(name);
		else hostJar.set(name, { value, secure, path, expiresAt });
	}
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
	if (requestPath === cookiePath) return true;
	if (!requestPath.startsWith(cookiePath)) return false;
	return cookiePath.endsWith("/") || requestPath[cookiePath.length] === "/";
}

function cookieHeader(jar: CookieJar, targetUrl: URL): string | undefined {
	const hostJar = jar.get(targetUrl.host);
	if (hostJar === undefined || hostJar.size === 0) return undefined;
	const now = Date.now();
	const pairs: string[] = [];
	for (const [name, cookie] of hostJar.entries()) {
		if (cookie.expiresAt !== undefined && cookie.expiresAt <= now) {
			hostJar.delete(name);
			continue;
		}
		if (cookie.secure && targetUrl.protocol !== "https:") continue;
		if (!pathMatches(targetUrl.pathname, cookie.path)) continue;
		pairs.push(`${name}=${cookie.value}`);
	}
	return pairs.length === 0 ? undefined : pairs.join("; ");
}

type HopResponse = {
	readonly status: number;
	readonly headers: http.IncomingHttpHeaders;
	readonly body: Buffer;
	readonly truncated: boolean;
};

async function performHop(
	targetUrl: URL,
	resolved: readonly ResolvedTarget[],
	cookies: string | undefined,
	userAgent: string,
	maxBytes: number,
	signal: AbortSignal,
): Promise<HopResponse> {
	return new Promise<HopResponse>((resolve, reject) => {
		if (signal.aborted) {
			reject(new Error("webfetch: request aborted or timed out"));
			return;
		}
		const client = targetUrl.protocol === "https:" ? https : http;
		const headers: Record<string, string> = {
			"User-Agent": userAgent,
			Accept: "text/html,application/xhtml+xml,text/markdown,text/plain,application/json;q=0.9,*/*;q=0.8",
			"Accept-Encoding": "gzip, deflate, br",
		};
		if (cookies !== undefined) headers.Cookie = cookies;

		let settled = false;
		let activeRes: http.IncomingMessage | undefined;
		let activeZlib: Transform | undefined;

		const teardown = () => {
			if (activeRes !== undefined && activeZlib !== undefined) {
				activeRes.unpipe(activeZlib);
			}
			activeZlib?.destroy();
			activeRes?.destroy();
			req.destroy();
		};

		const onAbort = () => {
			if (settled) return;
			settled = true;
			teardown();
			reject(new Error("webfetch: request aborted or timed out"));
		};
		signal.addEventListener("abort", onAbort, { once: true });

		const finish = (response: HopResponse) => {
			if (settled) return;
			settled = true;
			signal.removeEventListener("abort", onAbort);
			resolve(response);
		};
		const fail = (error: Error) => {
			if (settled) return;
			settled = true;
			signal.removeEventListener("abort", onAbort);
			teardown();
			reject(error);
		};

		const req = client.request(
			{
				protocol: targetUrl.protocol,
				hostname: targetUrl.hostname,
				port: targetUrl.port === "" ? undefined : Number(targetUrl.port),
				path: `${targetUrl.pathname}${targetUrl.search}`,
				method: "GET",
				headers,
				signal,
				// Pin all validated DNS results so DNS rebinding cannot reach a private IP while keeping Happy Eyeballs intact.
				lookup: (_host, options, callback) => {
					if (typeof options === "object" && options !== null && "all" in options && options.all) {
						callback(
							null,
							resolved.map((entry) => ({ address: entry.address, family: entry.family })),
						);
					} else {
						const first = resolved[0]!;
						callback(null, first.address, first.family);
					}
				},
			},
			(res) => {
				activeRes = res;
				const status = res.statusCode ?? 0;
				if (status >= 300 && status < 400 && res.headers.location !== undefined) {
					res.on("error", () => {});
					res.destroy();
					finish({ status, headers: res.headers, body: Buffer.alloc(0), truncated: false });
					return;
				}

				const encoding = (res.headers["content-encoding"] ?? "").toLowerCase().trim();
				const zlibOpts = { maxOutputLength: maxBytes + 1 };
				const zlibStream: Transform | undefined =
					encoding === "gzip"
						? createGunzip(zlibOpts)
						: encoding === "deflate"
							? createInflate(zlibOpts)
							: encoding === "br"
								? createBrotliDecompress(zlibOpts)
								: undefined;
				activeZlib = zlibStream;

				// Cap raw wire bytes before decompression so zero-output compressed headers cannot stream indefinitely.
				const maxWireBytes = Math.max(maxBytes * 2, 1024 * 1024);
				let rawBytes = 0;
				const chunks: Buffer[] = [];
				let total = 0;
				let truncated = false;

				const completeTruncated = () => {
					truncated = true;
					teardown();
					finish({ status, headers: res.headers, body: Buffer.concat(chunks), truncated: true });
				};

				res.on("data", (rawChunk: Buffer) => {
					if (settled) return;
					rawBytes += rawChunk.byteLength;
					if (rawBytes > maxWireBytes) completeTruncated();
				});
				res.on("error", (err) => {
					if (truncated) finish({ status, headers: res.headers, body: Buffer.concat(chunks), truncated: true });
					else fail(err);
				});
				res.on("close", () => {
					if (!settled && !res.complete) {
						fail(new Error("webfetch: upstream connection closed prematurely"));
					}
				});

				const stream: NodeJS.ReadableStream = zlibStream === undefined ? res : res.pipe(zlibStream);
				stream.on("data", (chunk: Buffer) => {
					if (settled) return;
					if (total + chunk.byteLength > maxBytes) {
						const remaining = maxBytes - total;
						if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
						total = maxBytes;
						completeTruncated();
						return;
					}
					chunks.push(chunk);
					total += chunk.byteLength;
				});
				stream.on("end", () => finish({ status, headers: res.headers, body: Buffer.concat(chunks), truncated }));
				stream.on("error", (err) => {
					if (truncated) {
						finish({ status, headers: res.headers, body: Buffer.concat(chunks), truncated: true });
						return;
					}
					// Node zlib throws ERR_BUFFER_TOO_LARGE when maxOutputLength (maxBytes + 1) is exceeded on a zip bomb.
					const code = (err as NodeJS.ErrnoException).code;
					if (code === "ERR_BUFFER_TOO_LARGE") {
						completeTruncated();
						return;
					}
					fail(err);
				});
			},
		);
		req.on("error", (err) => fail(err));
		req.end();
	});
}

/** Fetches `options.url` with SSRF validation, shared timeout across redirects, and format conversion. */
export async function fetchUrl(options: FetchOptions): Promise<FetchResult> {
	let current: URL;
	try {
		current = new URL(options.url);
	} catch {
		throw new Error(`webfetch: invalid URL ${options.url}`);
	}
	if (current.protocol !== "http:" && current.protocol !== "https:") {
		throw new Error(`webfetch: only http:// and https:// URLs are allowed (got ${current.protocol})`);
	}

	const timeoutSignal = AbortSignal.timeout(options.timeoutSeconds * 1000);
	const signal = options.signal === undefined ? timeoutSignal : AbortSignal.any([options.signal, timeoutSignal]);
	// Per-request cookie jar scoped to this redirect chain only; never persisted across calls.
	const cookies: CookieJar = new Map();
	const userAgent = options.userAgent?.trim() || DEFAULT_USER_AGENT;

	for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
		const resolved = await resolveAndValidateHost(current.hostname, options.allowPrivate, signal);
		const response = await performHop(
			current,
			resolved,
			cookieHeader(cookies, current),
			userAgent,
			options.maxBytes,
			signal,
		);
		updateCookies(cookies, current, response.headers["set-cookie"]);

		if (response.status >= 300 && response.status < 400 && response.headers.location !== undefined) {
			if (hops === MAX_REDIRECTS) throw new Error(`webfetch: exceeded ${MAX_REDIRECTS} redirects`);
			const next = new URL(response.headers.location, current);
			if (next.protocol !== "http:" && next.protocol !== "https:") {
				throw new Error(`webfetch: redirect target uses disallowed scheme ${next.protocol}`);
			}
			current = next;
			continue;
		}

		const contentType = String(response.headers["content-type"] ?? "application/octet-stream");
		const decoded = decodeBuffer(response.body, contentType);
		const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType);
		const content = !isHtml
			? decoded
			: options.format === "html"
				? decoded
				: options.format === "text"
					? htmlToText(decoded)
					: htmlToMarkdown(decoded, current.href);

		return {
			url: options.url,
			finalUrl: current.href,
			status: response.status,
			contentType,
			format: options.format,
			content,
			bytes: response.body.byteLength,
			truncated: response.truncated,
		};
	}

	throw new Error("webfetch: redirect loop terminated unexpectedly");
}

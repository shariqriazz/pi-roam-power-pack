// Pure helpers for media MIME classification, size validation, and region bounds checking.

export const IMAGE_MIME_BY_EXT: Readonly<Record<string, string>> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
};

export const VIDEO_MIME_BY_EXT: Readonly<Record<string, string>> = {
	".mp4": "video/mp4",
	".mpeg": "video/mpeg",
	".mpg": "video/mpeg",
	".mov": "video/quicktime",
	".avi": "video/x-msvideo",
	".flv": "video/x-flv",
	".webm": "video/webm",
	".wmv": "video/x-ms-wmv",
	".3gp": "video/3gpp",
};

export const AUDIO_MIME_BY_EXT: Readonly<Record<string, string>> = {
	".wav": "audio/wav",
	".mp3": "audio/mpeg",
	".aiff": "audio/aiff",
	".aac": "audio/aac",
	".ogg": "audio/ogg",
	".flac": "audio/flac",
	".m4a": "audio/mp4",
};

export function extensionOf(path: string): string {
	const dot = path.lastIndexOf(".");
	return dot === -1 ? "" : path.slice(dot).toLowerCase();
}

export function mimeForKind(path: string, kind: "image" | "video" | "audio"): string | undefined {
	const ext = extensionOf(path);
	if (kind === "image") return IMAGE_MIME_BY_EXT[ext];
	if (kind === "video") return VIDEO_MIME_BY_EXT[ext];
	return AUDIO_MIME_BY_EXT[ext];
}

export type CropRegion = readonly [number, number, number, number];

/** Validates `[x1, y1, x2, y2]` pixel crop coordinates. */
export function validateRegion(region: readonly number[]): CropRegion {
	if (region.length !== 4 || region.some((n) => !Number.isFinite(n) || n < 0)) {
		throw new Error("media: region must be [x1, y1, x2, y2] with non-negative pixel coordinates");
	}
	const [x1, y1, x2, y2] = region.map((n) => Math.round(n)) as [number, number, number, number];
	if (x2 <= x1 || y2 <= y1) {
		throw new Error("media: region requires x2 > x1 and y2 > y1");
	}
	return [x1, y1, x2, y2];
}

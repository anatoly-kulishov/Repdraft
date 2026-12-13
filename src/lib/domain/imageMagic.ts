/**
 * Sniff image type from leading bytes. Do not trust `File.type` or the extension
 * alone on upload routes that pay for a vision model call.
 */

export type SniffedImageMime =
	| 'image/jpeg'
	| 'image/png'
	| 'image/webp'
	| 'image/gif'
	| 'image/heic'
	| 'image/heif';

/** Vision path: still photos only. Animated GIF is a cheap DoS vector. */
export const VISION_IMAGE_MIME = new Set<SniffedImageMime>([
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/heic',
	'image/heif'
]);

function asciiAt(bytes: Uint8Array, offset: number, expect: string): boolean {
	if (offset + expect.length > bytes.length) return false;
	for (let i = 0; i < expect.length; i++) {
		if (bytes[offset + i] !== expect.charCodeAt(i)) return false;
	}
	return true;
}

/** ISO-BMFF brand inside `ftyp` (HEIC / HEIF / AVIF family). */
function ftypBrand(bytes: Uint8Array): string | null {
	if (bytes.length < 12) return null;
	if (!asciiAt(bytes, 4, 'ftyp')) return null;
	return String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
}

export function sniffImageMime(bytes: Uint8Array): SniffedImageMime | null {
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}
	/* 89 50 4E 47 0D 0A 1A 0A */
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}
	if (
		bytes.length >= 6 &&
		asciiAt(bytes, 0, 'GIF8') &&
		(bytes[4] === 0x39 || bytes[4] === 0x37) &&
		bytes[5] === 0x61
	) {
		return 'image/gif';
	}
	if (bytes.length >= 12 && asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP')) {
		return 'image/webp';
	}

	const brand = ftypBrand(bytes);
	if (!brand) return null;
	const b = brand.toLowerCase();
	if (b === 'heic' || b === 'heix' || b === 'hevc' || b === 'hevx') return 'image/heic';
	if (b === 'mif1' || b === 'msf1' || b === 'heif' || b === 'heim' || b === 'heis') {
		return 'image/heif';
	}
	return null;
}

export function isVisionImageBytes(bytes: Uint8Array): SniffedImageMime | null {
	const mime = sniffImageMime(bytes);
	if (!mime || !VISION_IMAGE_MIME.has(mime)) return null;
	return mime;
}

/** Guards magic sniff against common spoofed headers. */
export function runImageMagicSelfCheck(): void {
	const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);
	if (sniffImageMime(jpeg) !== 'image/jpeg') throw new Error('imageMagic: jpeg');

	const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0);
	if (sniffImageMime(png) !== 'image/png') throw new Error('imageMagic: png');

	const gif = new TextEncoder().encode('GIF89a......');
	if (sniffImageMime(gif) !== 'image/gif') throw new Error('imageMagic: gif');
	if (isVisionImageBytes(gif) !== null) throw new Error('imageMagic: gif must fail vision');

	const webp = new Uint8Array(12);
	webp.set(new TextEncoder().encode('RIFF'), 0);
	webp.set(new TextEncoder().encode('WEBP'), 8);
	if (sniffImageMime(webp) !== 'image/webp') throw new Error('imageMagic: webp');

	const heic = new Uint8Array(12);
	heic[3] = 0x18;
	heic.set(new TextEncoder().encode('ftyp'), 4);
	heic.set(new TextEncoder().encode('heic'), 8);
	if (sniffImageMime(heic) !== 'image/heic') throw new Error('imageMagic: heic');

	const spoof = new TextEncoder().encode('not-an-image!!!!');
	if (sniffImageMime(spoof) !== null) throw new Error('imageMagic: spoof accepted');
	if (isVisionImageBytes(jpeg) !== 'image/jpeg') throw new Error('imageMagic: vision jpeg');
}

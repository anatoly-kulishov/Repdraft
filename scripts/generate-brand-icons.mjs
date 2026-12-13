/**
 * Rebuild PWA / favicon / brand mark rasters from the pulse master.
 *
 * Source: src/lib/assets/brand/app-icon-master-pulse.png (full-bleed 1600)
 * Output: static/*-v3.png, favicon.ico, brand-mark-pulse.png, mark-pulse.png,
 *         icon.svg, mark.svg, app-icon-master.svg, og-image.jpg, og-square.jpg
 *
 * Usage: npm run icons:pwa
 *
 * In-app BrandMark / boot splash must use the same MARK_INSET as icon.svg.
 */
import sharp from 'sharp';
import { copyFileSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = join(root, 'src/lib/assets/brand');
const MASTER = join(brandDir, 'app-icon-master-pulse.png');
const PURPLE = { r: 124, g: 58, b: 237 }; // #7c3aed

/** Shared SVG / BrandMark placement for mark-pulse.png (512 viewBox). Mark is pre-padded. */
const MARK_INSET = { x: 0, y: 0, width: 512, height: 512 };

/** Slight zoom so RP reads at home-screen / favicon sizes without looking cramped. */
const ANY_ZOOM = 1.12;

/*
 * Search engines render the favicon at 16px: at ANY_ZOOM the RP mark is a
 * blurry smudge. Extra zoom for the small favicon renders only (larger icons
 * keep ANY_ZOOM); above ~1.55 the italic P clips on the right.
 */
const FAVICON_ZOOM = 1.52;
/** Bumped when search favicon assets change (Yandex / Google cache bust). */
const FAVICON_CACHE_BUST = '17';

function pngsToIco(pngBuffers) {
	const count = pngBuffers.length;
	const header = Buffer.alloc(6);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(count, 4);
	const entries = [];
	let offset = 6 + count * 16;
	for (const png of pngBuffers) {
		const entry = Buffer.alloc(16);
		const w = png.readUInt32BE(16);
		const h = png.readUInt32BE(20);
		entry.writeUInt8(w >= 256 ? 0 : w, 0);
		entry.writeUInt8(h >= 256 ? 0 : h, 1);
		entry.writeUInt16LE(1, 4);
		entry.writeUInt16LE(32, 6);
		entry.writeUInt32LE(png.length, 8);
		entry.writeUInt32LE(offset, 12);
		entries.push(entry);
		offset += png.length;
	}
	return Buffer.concat([header, ...entries, ...pngBuffers]);
}

/** Crop to center then scale up (zoom into the mark). */
async function zoomedSquare(input, size, zoom) {
	const meta = await sharp(input).metadata();
	const src = Math.min(meta.width ?? size, meta.height ?? size);
	const crop = Math.round(src / zoom);
	const left = Math.round((src - crop) / 2);
	const top = Math.round((src - crop) / 2);
	return sharp(input)
		.extract({ left, top, width: crop, height: crop })
		.resize(size, size)
		.png()
		.toBuffer();
}

async function anyIcon(fullBleed, size, out, zoom = ANY_ZOOM) {
	const zoomed = await zoomedSquare(fullBleed, size, zoom);
	/* Optical Y: italic forms sit slightly high in the mass; nudge down less than before. */
	const shift = Math.round(size * 0.004);
	await sharp({
		create: { width: size, height: size, channels: 3, background: PURPLE }
	})
		.composite([{ input: zoomed, top: shift, left: 0 }])
		.png()
		.toFile(out);
}

function svgPlate(markHref, { embedBase64 = false } = {}) {
	const { x, y, width, height } = MARK_INSET;
	const imageTag = embedBase64
		? `<image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${markHref}" xlink:href="data:image/png;base64,${markHref}"/>`
		: `<image href="${markHref}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet"/>`;
	const ns = embedBase64
		? 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
		: 'xmlns="http://www.w3.org/2000/svg"';
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg ${ns} viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/>
      <stop offset="0.62" stop-color="#a78bfa"/>
      <stop offset="1" stop-color="#c4b5fd"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="114" fill="url(#bg)"/>
  ${imageTag}
</svg>
`;
}

const fullBleed = await sharp(MASTER).png().toBuffer();
const { data, info } = await sharp(fullBleed).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

await anyIcon(fullBleed, 512, join(root, 'static/icon-512-v3.png'));
await anyIcon(fullBleed, 192, join(root, 'static/icon-192-v3.png'));
await anyIcon(fullBleed, 180, join(root, 'static/apple-touch-icon-v3.png'));
copyFileSync(
	join(root, 'static/apple-touch-icon-v3.png'),
	join(root, 'static/apple-touch-icon-precomposed-v3.png')
);

/* Maskable: keep ~10% safe zone; mild zoom so RP stays readable after OS crop. */
const pad = Math.round(512 * 0.1);
const innerSize = 512 - pad * 2;
const inner = await zoomedSquare(fullBleed, innerSize, 1.06);
const innerShift = Math.round(innerSize * 0.012);
await sharp({
	create: { width: 512, height: 512, channels: 3, background: PURPLE }
})
	.composite([{ input: inner, left: pad, top: pad + innerShift }])
	.png()
	.toFile(join(root, 'static/icon-maskable-512-v3.png'));

/* Extract white RP → tight bbox (ignore sparse edge noise) → pack into 512. */
const markRaw = Buffer.alloc(data.length);
const colHits = new Uint32Array(info.width);
const rowHits = new Uint32Array(info.height);
for (let i = 0; i < data.length; i += 4) {
	const r = data[i];
	const g = data[i + 1];
	const b = data[i + 2];
	const lum = (r + g + b) / 3;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const sat = max === 0 ? 0 : (max - min) / max;
	const isMark = lum > 235 && sat < 0.08 && Math.abs(r - g) < 12 && Math.abs(g - b) < 12;
	markRaw[i] = 255;
	markRaw[i + 1] = 255;
	markRaw[i + 2] = 255;
	markRaw[i + 3] = isMark ? 255 : 0;
	if (isMark) {
		const px = (i / 4) | 0;
		const x = px % info.width;
		const y = (px / info.width) | 0;
		colHits[x]++;
		rowHits[y]++;
	}
}

function span(hist, minHits) {
	let lo = 0;
	let hi = hist.length - 1;
	while (lo < hist.length && hist[lo] < minHits) lo++;
	while (hi > lo && hist[hi] < minHits) hi--;
	return [lo, hi];
}

const [rawMinX, rawMaxX] = span(colHits, 12);
const [rawMinY, rawMaxY] = span(rowHits, 12);
const padX = Math.max(2, Math.round((rawMaxX - rawMinX + 1) * 0.02));
const padY = Math.max(2, Math.round((rawMaxY - rawMinY + 1) * 0.02));
const minX = Math.max(0, rawMinX - padX);
const maxX = Math.min(info.width - 1, rawMaxX + padX);
const minY = Math.max(0, rawMinY - padY);
const maxY = Math.min(info.height - 1, rawMaxY + padY);
const bw = maxX - minX + 1;
const bh = maxY - minY + 1;
if (bw < 32 || bh < 32) {
	throw new Error(`generate-brand-icons: mark bbox too small (${bw}x${bh})`);
}

const markCrop = await sharp(markRaw, {
	raw: { width: info.width, height: info.height, channels: 4 }
})
	.extract({ left: minX, top: minY, width: bw, height: bh })
	.png()
	.toBuffer();

/* Pack wide RP into 512 with ~10% side pad; optical nudge for italic letterforms. */
const sidePad = Math.round(512 * 0.1);
const targetW = 512 - sidePad * 2;
const scale = targetW / bw;
const targetH = Math.round(bh * scale);
/* Italic RP reads left-heavy; mild right nudge. Keep vertical mathematically centered. */
const opticalX = Math.round(512 * 0.014);
const opticalY = 0;
const left = Math.round((512 - targetW) / 2) + opticalX;
const top = Math.round((512 - targetH) / 2) + opticalY;
const resizedMark = await sharp(markCrop).resize(targetW, targetH).png().toBuffer();
const mark512 = await sharp({
	create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
})
	.composite([{ input: resizedMark, left, top }])
	.png()
	.toBuffer();
writeFileSync(join(brandDir, 'mark-pulse.png'), mark512);
writeFileSync(join(root, 'static/brand-mark-pulse.png'), mark512);

const markB64 = mark512.toString('base64');

/* Social share card (og:image / twitter:image): 1200×630, JPEG.
 * Lockup sits entirely inside the center ~630×630 crop window (x 285-915) so
 * a Google SERP tile that still picks the wide card keeps icon + full word.
 * Side gutters are gradient only. */
{
	const plate = 300;
	const plateX = 330; // ≥ 285 (left edge of center crop)
	const plateY = Math.round((630 - plate) / 2); // 165
	/* Word ends before x≈900 so a 630 center crop keeps the full name. */
	const ogSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="og-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/>
      <stop offset="0.62" stop-color="#a78bfa"/>
      <stop offset="1" stop-color="#c4b5fd"/>
    </linearGradient>
    <linearGradient id="og-plate" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7c3aed"/>
      <stop offset="1" stop-color="#6d28d9"/>
    </linearGradient>
    <clipPath id="og-clip"><rect x="${plateX}" y="${plateY}" width="${plate}" height="${plate}" rx="68" ry="68"/></clipPath>
  </defs>
  <rect width="1200" height="630" fill="url(#og-bg)"/>
  <g clip-path="url(#og-clip)">
    <rect x="${plateX}" y="${plateY}" width="${plate}" height="${plate}" fill="url(#og-plate)"/>
    <image href="data:image/png;base64,${markB64}" x="${plateX}" y="${plateY}" width="${plate}" height="${plate}" preserveAspectRatio="xMidYMid meet"/>
  </g>
  <text x="670" y="352" font-family="Helvetica, Arial, sans-serif" font-size="56" font-weight="700" fill="#4c1d95" letter-spacing="-1">Repdraft</text>
</svg>`);
	await sharp(ogSvg).jpeg({ quality: 85 }).toFile(join(root, 'static/og-image.jpg'));
}

/* Square mark for Google's result thumbnail. The wide card crops through the
 * word; this file is only the icon, so a square slot stays whole. */
{
	const size = 1200;
	const zoomed = await zoomedSquare(fullBleed, size, ANY_ZOOM);
	const shift = Math.round(size * 0.004);
	await sharp({
		create: { width: size, height: size, channels: 3, background: PURPLE }
	})
		.composite([{ input: zoomed, top: shift, left: 0 }])
		.jpeg({ quality: 85 })
		.toFile(join(root, 'static/og-square.jpg'));
}

writeFileSync(join(root, 'static/icon.svg'), svgPlate(markB64, { embedBase64: true }));

/*
 * Search favicons reuse the rounded gradient plate (icon.svg) so the tab icon
 * matches the brand mark. Supersample + light sharpen keeps the RP readable.
 */
const faviconPlate = Buffer.from(svgPlate(markB64, { embedBase64: true }));
const favPngs = [];
/*
 * Google asks for a square favicon that is a multiple of 48px (48 / 96 / 144 /
 * 192) and scales down from the largest one; 16/32 stay for browser tabs and
 * the ICO. 120 is Safari's old bookmark size — not a multiple of 48.
 */
for (const size of [16, 32, 48, 96, 120, 144]) {
	const out = join(root, `static/favicon-${size}x${size}.png`);
	const over = Math.max(size * 8, 512);
	const sigma = size <= 16 ? 1.0 : size <= 48 ? 0.7 : 0.45;
	await sharp(faviconPlate, { density: 384 })
		.resize(over, over)
		.resize(size, size, { kernel: 'lanczos3' })
		.sharpen({ sigma })
		.png()
		.toFile(out);
	if (size <= 48) favPngs.push(await sharp(out).png().toBuffer());
}
/*
 * ICO is served by `src/routes/favicon.ico/+server.ts` (not static/): mrmime has
 * no .ico entry, so a static file ships with an empty Content-Type and Yandex
 * keeps a 1×1 stub. Embed bytes so the route always returns `image/x-icon`
 * in e2e (`node build`) and on Vercel.
 */
const icoBuf = pngsToIco(favPngs);
writeFileSync(join(brandDir, 'favicon.ico'), icoBuf);
writeFileSync(
	join(brandDir, 'faviconIco.generated.ts'),
	`/** Auto-generated by \`npm run icons:pwa\`. Do not edit. */\n` +
		`export const FAVICON_ICO = Uint8Array.from(\n` +
		`\tatob('${icoBuf.toString('base64')}'),\n` +
		`\t(c) => c.charCodeAt(0)\n` +
		`);\n`
);
try {
	unlinkSync(join(root, 'static/favicon.ico'));
} catch {
	/* already route-only */
}
writeFileSync(join(brandDir, 'mark.svg'), svgPlate('./mark-pulse.png'));
writeFileSync(join(brandDir, 'app-icon-master.svg'), svgPlate('./mark-pulse.png'));

/* Maskable SVG preview: keep safe-zone framing. */
const maskableSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/>
      <stop offset="0.62" stop-color="#a78bfa"/>
      <stop offset="1" stop-color="#c4b5fd"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="#7c3aed"/>
  <rect x="51" y="51" width="410" height="410" rx="91" fill="url(#bg)"/>
  <image href="./mark-pulse.png" x="51" y="51" width="410" height="410" preserveAspectRatio="xMidYMid meet"/>
</svg>
`;
writeFileSync(join(brandDir, 'app-icon-maskable.svg'), maskableSvg);

/*
 * iOS standalone launch: themed bg + boot-matched mark (same SVG as HTML #pwa-boot).
 * Light OS → #F2F2F7; dark OS → #0B0B0C.
 * Limit: media queries use prefers-color-scheme (OS), not in-app theme.
 */
const SPLASH_BG_DARK = { r: 11, g: 11, b: 12 }; // #0B0B0C
const SPLASH_BG_LIGHT = { r: 242, g: 242, b: 247 }; // #F2F2F7
const SPLASH_CACHE_BUST = '12';
const splashDir = join(root, 'static/splash');
mkdirSync(splashDir, { recursive: true });

/** CSS width×height @ DPR → PNG pixel size. Portrait only (gym phone). */
const APPLE_SPLASH = [
	{ w: 1320, h: 2868, dw: 440, dh: 956, dpr: 3, file: '1320x2868' },
	{ w: 1206, h: 2622, dw: 402, dh: 874, dpr: 3, file: '1206x2622' },
	{ w: 1290, h: 2796, dw: 430, dh: 932, dpr: 3, file: '1290x2796' },
	{ w: 1179, h: 2556, dw: 393, dh: 852, dpr: 3, file: '1179x2556' },
	{ w: 1170, h: 2532, dw: 390, dh: 844, dpr: 3, file: '1170x2532' },
	{ w: 1284, h: 2778, dw: 428, dh: 926, dpr: 3, file: '1284x2778' },
	{ w: 1125, h: 2436, dw: 375, dh: 812, dpr: 3, file: '1125x2436' },
	{ w: 1242, h: 2688, dw: 414, dh: 896, dpr: 3, file: '1242x2688' },
	{ w: 828, h: 1792, dw: 414, dh: 896, dpr: 2, file: '828x1792' },
	{ w: 750, h: 1334, dw: 375, dh: 667, dpr: 2, file: '750x1334' },
	{ w: 640, h: 1136, dw: 320, dh: 568, dpr: 2, file: '640x1136' }
];
const pulseB64 = mark512.toString('base64');
/* Same plate as app.html #pwa-boot SVG (gradient + RP, rx 114). */
async function bootMatchedMark(size) {
	const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="512" y2="512">
      <stop offset="0%" stop-color="#8b5cf6"/>
      <stop offset="62%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#c4b5fd"/>
    </linearGradient>
    <clipPath id="c"><rect width="512" height="512" rx="114" ry="114"/></clipPath>
  </defs>
  <g clip-path="url(#c)">
    <rect width="512" height="512" fill="url(#g)"/>
    <image href="data:image/png;base64,${pulseB64}" x="0" y="0" width="512" height="512" preserveAspectRatio="xMidYMid meet"/>
  </g>
</svg>`);
	return sharp(svg).png().toBuffer();
}
const splashLinks = [];
for (const s of APPLE_SPLASH) {
	const markSize = Math.round(120 * s.dpr);
	const mark = await bootMatchedMark(markSize);
	const darkFile = `apple-splash-${s.file}-dark.png`;
	const lightFile = `apple-splash-${s.file}-light.png`;
	const legacyFile = `apple-splash-${s.file}.png`;
	const writeSplash = async (out, bg) => {
		await sharp({
			create: {
				width: s.w,
				height: s.h,
				channels: 4,
				background: { ...bg, alpha: 1 }
			}
		})
			.composite([
				{
					input: mark,
					top: Math.round((s.h - markSize) / 2),
					left: Math.round((s.w - markSize) / 2)
				}
			])
			.png()
			.toFile(join(splashDir, out));
	};
	await writeSplash(darkFile, SPLASH_BG_DARK);
	await writeSplash(lightFile, SPLASH_BG_LIGHT);
	await writeSplash(legacyFile, SPLASH_BG_DARK);
	const mediaBase = `(device-width: ${s.dw}px) and (device-height: ${s.dh}px) and (-webkit-device-pixel-ratio: ${s.dpr})`;
	splashLinks.push(
		[
			`/splash/${lightFile}?v=${SPLASH_CACHE_BUST}`,
			`(prefers-color-scheme: light) and ${mediaBase}`
		],
		[
			`/splash/${darkFile}?v=${SPLASH_CACHE_BUST}`,
			`(prefers-color-scheme: dark) and ${mediaBase}`
		],
		[`/splash/${darkFile}?v=${SPLASH_CACHE_BUST}`, mediaBase]
	);
}

/*
 * Splash links live in static/boot/splash-links.js (not inline in app.html) so
 * the first HTML document stays under the RF ~16KB gzip truncation budget.
 */
const bootDir = join(root, 'static/boot');
mkdirSync(bootDir, { recursive: true });
const splashJsLines = splashLinks.map(
	([href, media]) => `\t\t[${JSON.stringify(href)}, ${JSON.stringify(media)}]`
);
const splashJs = [
	'/* iOS PWA apple-touch-startup-image. Regenerated by npm run icons:pwa. */',
	'(function () {',
	'\tvar head = document.head;',
	'\tif (!head) return;',
	'\tvar links = [',
	splashJsLines.join(',\n'),
	'\t];',
	'\tfor (var i = 0; i < links.length; i++) {',
	"\t\tvar el = document.createElement('link');",
	"\t\tel.rel = 'apple-touch-startup-image';",
	'\t\tel.href = links[i][0];',
	'\t\tel.media = links[i][1];',
	'\t\thead.appendChild(el);',
	'\t}',
	'})();',
	''
].join('\n');
writeFileSync(join(bootDir, 'splash-links.js'), splashJs);

const appHtmlPath = join(root, 'src/app.html');
let appHtml = readFileSync(appHtmlPath, 'utf8');

/*
 * Root-relative URLs so the tab icon always comes from the app's own origin —
 * localhost dev shows the freshly built assets, not the deployed prod ones.
 * Crawlers resolve them against the canonical host (apex 308 → www).
 * SVG stays last so crawlers prefer ICO/PNG.
 */
const v = FAVICON_CACHE_BUST;
const searchFaviconBlock = [
	'\t\t<!-- search-favicon-links:start -->',
	'\t\t<!-- Root-relative + cache bust. Regenerated by npm run icons:pwa. -->',
	`\t\t<link rel="shortcut icon" href="/favicon.ico?v=${v}" type="image/x-icon" />`,
	// No `sizes="any"`: that tells crawlers "scalable, use me at any size" and a
	// 16/32/48 ICO then wins — Google upscales it into a blurry search logo.
	`\t\t<link rel="icon" href="/favicon.ico?v=${v}" type="image/x-icon" sizes="16x16 32x32 48x48" />`,
	`\t\t<link rel="icon" href="/favicon-16x16.png?v=${v}" type="image/png" sizes="16x16" />`,
	`\t\t<link rel="icon" href="/favicon-32x32.png?v=${v}" type="image/png" sizes="32x32" />`,
	`\t\t<link rel="icon" href="/favicon-48x48.png?v=${v}" type="image/png" sizes="48x48" />`,
	`\t\t<link rel="icon" href="/favicon-96x96.png?v=${v}" type="image/png" sizes="96x96" />`,
	`\t\t<link rel="icon" href="/favicon-120x120.png?v=${v}" type="image/png" sizes="120x120" />`,
	`\t\t<link rel="icon" href="/favicon-144x144.png?v=${v}" type="image/png" sizes="144x144" />`,
	`\t\t<link rel="icon" href="/icon-192-v3.png?v=${v}" type="image/png" sizes="192x192" />`,
	'\t\t<link rel="icon" href="/icon.svg" type="image/svg+xml" />',
	'\t\t<!-- search-favicon-links:end -->'
].join('\n');
if (!appHtml.includes('<!-- search-favicon-links:start -->')) {
	throw new Error('generate-brand-icons: missing search-favicon-links markers in src/app.html');
}
appHtml = appHtml.replace(
	/[ \t]*<!-- search-favicon-links:start -->[\s\S]*?<!-- search-favicon-links:end -->/,
	searchFaviconBlock
);
writeFileSync(appHtmlPath, appHtml);

console.log('generate-brand-icons: ok', {
	MARK_INSET,
	ANY_ZOOM,
	FAVICON_ZOOM,
	faviconCacheBust: FAVICON_CACHE_BUST,
	markBBox: { minX, minY, maxX, maxY, bw, bh },
	appleSplash: APPLE_SPLASH.length,
	splashThemes: ['light', 'dark'],
	splashCacheBust: SPLASH_CACHE_BUST,
	splashLinksOut: 'static/boot/splash-links.js'
});

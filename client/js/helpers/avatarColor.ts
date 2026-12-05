// The main colour of an avatar image, for profile banners (--profile-color)

const cache = new Map<string, Promise<string | null>>();

// The first url(...) in a background-image value
export function cssUrl(value: string): string | null {
	const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(value);
	return match ? match[2] : null;
}

// The most common colour, counting bright saturated pixels more so a logo on a
// white or black background gives the logo's colour
export function dominantColor(pixels: Uint8ClampedArray): string | null {
	const buckets = new Map<number, {weight: number; r: number; g: number; b: number}>();

	for (let i = 0; i < pixels.length; i += 4) {
		const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];

		if (a < 128) {
			continue;
		}

		const max = Math.max(r, g, b);
		const min = Math.min(r, g, b);
		const saturation = max === 0 ? 0 : (max - min) / max;
		// Dark pixels (shadows, backgrounds) count least; grey ones still
		// count a little, so a grey avatar gives grey
		const weight = 0.05 + saturation * (max / 255) ** 2;
		const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
		const bucket = buckets.get(key) ?? {weight: 0, r: 0, g: 0, b: 0};
		bucket.weight += weight;
		bucket.r += r * weight;
		bucket.g += g * weight;
		bucket.b += b * weight;
		buckets.set(key, bucket);
	}

	let best: {weight: number; r: number; g: number; b: number} | undefined;

	for (const bucket of buckets.values()) {
		if (!best || bucket.weight > best.weight) {
			best = bucket;
		}
	}

	if (!best) {
		return null;
	}

	const {weight, r, g, b} = best;
	return (
		"#" +
		[r, g, b]
			.map((c) =>
				Math.round(c / weight)
					.toString(16)
					.padStart(2, "0")
			)
			.join("")
	);
}

export function avatarColor(url: string): Promise<string | null> {
	let result = cache.get(url);

	if (!result) {
		result = new Promise((resolve) => {
			const image = new Image();
			image.crossOrigin = "anonymous";

			image.onload = () => {
				try {
					const size = 24;
					const canvas = document.createElement("canvas");
					canvas.width = size;
					canvas.height = size;
					const ctx = canvas.getContext("2d", {willReadFrequently: true});

					if (!ctx) {
						resolve(null);
						return;
					}

					ctx.drawImage(image, 0, 0, size, size);
					resolve(dominantColor(ctx.getImageData(0, 0, size, size).data));
				} catch {
					// A cross-origin image without CORS can't be read
					resolve(null);
				}
			};

			image.onerror = () => resolve(null);
			image.src = url;
		});
		cache.set(url, result);
	}

	return result;
}

// The avatar a theme or package drew on `element`, as a background on it or
// on its ::before or ::after
export function elementAvatarUrl(element: Element): string | null {
	for (const pseudo of [null, "::before", "::after"]) {
		const url = cssUrl(getComputedStyle(element, pseudo).backgroundImage);

		if (url) {
			return url;
		}
	}

	return null;
}

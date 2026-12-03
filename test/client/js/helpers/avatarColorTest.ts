import {expect} from "vitest";
import {cssUrl, dominantColor} from "../../../../client/js/helpers/avatarColor";

const pixels = (...colors: [number, number, number, number, number][]) =>
	new Uint8ClampedArray(
		colors.flatMap(([r, g, b, a, count]) =>
			Array.from({length: count}, () => [r, g, b, a]).flat()
		)
	);

describe("Avatar colour", function () {
	it("reads the url out of a background-image value", function () {
		expect(cssUrl('url("https://x.test/a.png")')).toBe("https://x.test/a.png");
		expect(cssUrl("linear-gradient(red, blue), url(a.png)")).toBe("a.png");
		expect(cssUrl("none")).toBeNull();
	});

	it("picks the logo's colour over a larger dark or white background", function () {
		const color = dominantColor(
			pixels([10, 10, 12, 255, 300], [255, 255, 255, 255, 100], [40, 120, 230, 255, 60])
		);
		expect(color).toBe("#2878e6");
	});

	it("gives grey for a grey avatar and nothing for a transparent one", function () {
		expect(dominantColor(pixels([128, 128, 128, 255, 10]))).toBe("#808080");
		expect(dominantColor(pixels([255, 0, 0, 0, 10]))).toBeNull();
	});
});

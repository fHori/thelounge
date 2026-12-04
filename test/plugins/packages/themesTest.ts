import {expect} from "vitest";
import themes from "../../../server/plugins/packages/themes";

describe("themes", function () {
	it("lists the built-in themes first, in order, with their names, colours and styles", function () {
		themes.loadLocalThemes();
		const all = themes.getAll();

		expect(all.slice(0, 7).map((theme) => theme.displayName)).toEqual([
			"Default",
			"Morning",
			"Horizon",
			"xseek",
			"Midnight",
			"Graphite",
			"Daylight",
		]);
		expect(all.find((theme) => theme.name === "default")).toEqual({
			displayName: "Default",
			name: "default",
			themeColor: null,
		});
		expect(all.find((theme) => theme.name === "xseek")).toEqual({
			displayName: "xseek",
			name: "xseek",
			themeColor: "#020202",
			styles: ["font", "rounded", "glow", "shadows", "layout", "ripples"],
		});
	});
});

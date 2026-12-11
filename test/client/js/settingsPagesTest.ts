// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

import {store} from "../../../client/js/store.js";
import {
	searchSettings,
	settingsIndex,
	settingsPages,
} from "../../../client/js/helpers/settingsPages";

describe("Settings pages", function () {
	const setConfig = (config: Record<string, unknown>) => {
		store.state.serverConfiguration = config as never;
	};

	it("hides Uploads without file uploads, and Account in public mode", function () {
		setConfig({public: true, fileUpload: false});
		expect(settingsPages().map((p) => p.name)).toEqual([
			"Appearance",
			"Messages",
			"Stylesheets",
			"Input and typing",
			"Notifications",
			"Trackers",
		]);

		setConfig({public: false, fileUpload: true});
		expect(settingsPages().map((p) => p.path)).toContain("uploads");
		expect(settingsPages().map((p) => p.path)).toContain("account");
	});

	it("finds settings by label or other words, on pages that are shown", function () {
		setConfig({public: false, fileUpload: false});
		expect(searchSettings("away").map((e) => e.label)).toEqual([
			"Online status dots",
			"Status style",
			"Away message",
		]);
		expect(searchSettings("zzz").map((e) => e.setting)).toEqual(["statusStyle"]);
		expect(searchSettings("12-hour")[0].setting).toBe("use12hClock");
		expect(searchSettings("exif")).toEqual([]);
		expect(searchSettings("  ")).toEqual([]);
	});

	it("only points at pages that exist", function () {
		setConfig({public: false, fileUpload: true});
		const paths = new Set(settingsPages().map((p) => p.path));

		for (const entry of settingsIndex) {
			expect(paths.has(entry.page), entry.label).toBe(true);
		}
	});
});

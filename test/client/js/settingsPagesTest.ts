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
			"Accessibility",
			"Stylesheets",
			"Input and typing",
			"Notifications",
			"User actions",
			"Trackers",
		]);

		setConfig({public: false, fileUpload: true});
		expect(settingsPages().map((p) => p.path)).toContain("uploads");
		expect(settingsPages().map((p) => p.path)).toContain("account");
		expect(settingsPages().map((p) => p.path)).toContain("highlights");
	});

	it("shows Link previews only when the server fetches previews", function () {
		setConfig({public: false, prefetch: false});
		expect(settingsPages().map((p) => p.path)).not.toContain("previews");
		expect(searchSettings("blocklist")).toEqual([]);

		setConfig({public: false, prefetch: true});
		expect(settingsPages().map((p) => p.name)).toEqual([
			"Appearance",
			"Messages",
			"Link previews",
			"Accessibility",
			"Stylesheets",
			"Input and typing",
			"Notifications",
			"User actions",
			"Highlights",
			"Trackers",
			"Bouncers",
			"Account",
			"Experimental",
		]);
		expect(searchSettings("blocklist").map((e) => e.setting)).toEqual([
			"previewBlockDomains",
			"previewBlockNicks",
		]);
	});

	it("puts Experimental under a divider", function () {
		setConfig({public: false});
		expect(settingsPages().at(-1)).toMatchObject({name: "Experimental", group: ""});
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
		expect(searchSettings("alias").map((e) => e.page)).toEqual(["user-actions"]);
	});

	it("only points at pages that exist", function () {
		setConfig({public: false, fileUpload: true, prefetch: true});
		const paths = new Set(settingsPages().map((p) => p.path));

		for (const entry of settingsIndex) {
			expect(paths.has(entry.page), entry.label).toBe(true);
		}
	});
});

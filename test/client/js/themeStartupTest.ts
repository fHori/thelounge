// @vitest-environment jsdom
import fs from "fs";
import path from "path";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
	loadThemeStartup,
	saveThemeStartup,
	setThemeModuleLoading,
	themeLoaded,
	type ThemeStartup,
} from "../../../client/js/themeStartup";

const script = fs.readFileSync(
	path.join(import.meta.dirname, "../../../client/public/js/loading-error-handlers.js"),
	"utf-8"
);

const startup: ThemeStartup = {
	theme: "some-theme",
	attributes: {"data-theme-look": "ash", onclick: "x"},
	vars: {"--gap": "4px"},
	stylesheets: ["packages/some-theme/a.css", "packages/some-theme/b.css", "https://other/c.css"],
	module: "packages/some-theme/client.js",
};

const links = (selector: string) =>
	[...document.querySelectorAll(selector)].map((link) => link.getAttribute("href"));

describe("theme startup", function () {
	beforeEach(function () {
		document.head.innerHTML =
			'<link id="theme" rel="stylesheet" href="themes/default.css" data-server-theme="default">';
		localStorage.setItem("settings", JSON.stringify({theme: "some-theme"}));
	});

	afterEach(function () {
		vi.useRealTimers();
		localStorage.clear();
		document.documentElement.removeAttribute("data-theme-look");
		document.documentElement.removeAttribute("style");
	});

	// The page runs it as a plain script
	const run = () => {
		new Function(script)(); // eslint-disable-line @typescript-eslint/no-implied-eval
	};

	it("puts the theme's options back before the app starts, in order", function () {
		saveThemeStartup(startup);
		run();

		const root = document.documentElement;
		expect(root.getAttribute("data-theme-look")).to.equal("ash");
		expect(root.hasAttribute("onclick")).to.equal(false);
		expect(root.style.getPropertyValue("--gap")).to.equal("4px");
		expect(links("link[rel=stylesheet]")).to.deep.equal([
			"themes/some-theme.css",
			"packages/some-theme/a.css",
			"packages/some-theme/b.css",
		]);
		expect(links("link[rel=modulepreload]")).to.deep.equal(["packages/some-theme/client.js"]);
	});

	it("leaves out what another theme had", function () {
		saveThemeStartup({...startup, theme: "other-theme"});
		run();

		expect(document.documentElement.hasAttribute("data-theme-look")).to.equal(false);
		expect(links("link[data-theme-option], link[rel=modulepreload]")).to.deep.equal([]);
	});

	it("reads damaged data as none", function () {
		localStorage.setItem("thelounge.theme", "{");
		expect(loadThemeStartup()).to.equal(null);
		run();
		expect(links("#theme")).to.deep.equal(["themes/some-theme.css"]);
	});

	it("waits for the module, but not for ever", async function () {
		vi.useFakeTimers();
		document.head.innerHTML = "";
		let done = false;

		const wait = () => {
			done = false;
			void themeLoaded(2000).then(() => (done = true));
		};

		let finish = () => {};

		setThemeModuleLoading(new Promise<void>((resolve) => (finish = resolve)));
		wait();
		await vi.advanceTimersByTimeAsync(1000);
		expect(done).to.equal(false);
		finish();
		await vi.advanceTimersByTimeAsync(100);
		expect(done).to.equal(true);

		setThemeModuleLoading(new Promise(() => {}));
		wait();
		await vi.advanceTimersByTimeAsync(1900);
		expect(done).to.equal(false);
		await vi.advanceTimersByTimeAsync(200);
		expect(done).to.equal(true);
	});
});

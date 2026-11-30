import {expect} from "vitest";
import fs from "fs";
import path from "path";

describe("public folder", function () {
	const publicFolder = path.join(process.cwd(), "public");

	it("font awesome files are bundled", function () {
		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		expect(assets.some((f: string) => f.includes("fa-solid-900") && f.endsWith(".woff2"))).to.be
			.true;
		expect(assets.some((f: string) => f.includes("fa-regular-400") && f.endsWith(".woff2"))).to
			.be.true;
	});

	it("files in root folder are copied", function () {
		expect(fs.existsSync(path.join(publicFolder, "favicon.ico"))).to.be.true;
		expect(fs.existsSync(path.join(publicFolder, "robots.txt"))).to.be.true;
		expect(fs.existsSync(path.join(publicFolder, "service-worker.js"))).to.be.true;
		expect(fs.existsSync(path.join(publicFolder, "thelounge.webmanifest"))).to.be.true;
	});

	it("audio files are bundled as assets", function () {
		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		expect(assets.some((f: string) => f.includes("pop") && f.endsWith(".wav"))).to.be.true;
	});

	it("index HTML is built with Vite-injected assets", function () {
		expect(fs.existsSync(path.join(publicFolder, "index.html"))).to.be.true;

		const html = fs.readFileSync(path.join(publicFolder, "index.html"), "utf-8");
		expect(html).to.include("</head>");
		expect(html).to.include('<script type="module"');
	});

	it("javascript assets are built", function () {
		expect(fs.existsSync(path.join(publicFolder, "assets"))).to.be.true;

		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		expect(assets.some((f: string) => f.endsWith(".js"))).to.be.true;

		// Emoji data should be split into its own chunk
		expect(assets.some((f: string) => f.startsWith("emoji-") && f.endsWith(".js"))).to.be.true;
	});

	it("style files are built", function () {
		expect(fs.existsSync(path.join(publicFolder, "themes", "default.css"))).to.be.true;
		expect(fs.existsSync(path.join(publicFolder, "themes", "morning.css"))).to.be.true;

		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		expect(assets.some((f: string) => f.endsWith(".css"))).to.be.true;
	});

	it("the stylesheet uses the icon font subsets, and the page preloads one", function () {
		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		const css = assets
			.filter((f) => f.endsWith(".css"))
			.map((f) => fs.readFileSync(path.join(publicFolder, "assets", f), "utf8"))
			.join("\n");

		expect(css).to.match(/url\(\.\/fa-solid-900-[\w-]+\.woff2\)/);
		expect(css).to.match(/url\(\.\/fa-regular-400-[\w-]+\.woff2\)/);
		// The full fonts only cover what the subsets leave out
		expect(css).to.match(/url\(\.\/fa-solid-900-full-[\w-]+\.woff2\)/);
		expect(css).to.include("unicode-range");
		expect(css).to.include(".tooltipped{position:relative}");

		const html = fs.readFileSync(path.join(publicFolder, "index.html"), "utf-8");
		expect(html).to.match(
			/<link rel="preload" as="font" type="font\/woff2" crossorigin href="\.\/assets\/fa-solid-900-[\w-]+\.woff2">/
		);
	});

	it("loads the autocompletion's emoji map on first use, not with the page", function () {
		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		const map = assets.find((f) => f.startsWith("simplemap-") && f.endsWith(".js"));
		expect(map).to.be.a("string");

		const html = fs.readFileSync(path.join(publicFolder, "index.html"), "utf-8");
		expect(html).to.not.include(map);
	});

	it("text assets are precompressed", function () {
		const assets = fs.readdirSync(path.join(publicFolder, "assets"));
		const js = assets.find((f) => f.startsWith("index-") && f.endsWith(".js"));
		expect(assets).to.include(`${js}.br`);
		expect(assets).to.include(`${js}.gz`);
	});

	it("loading-error-handlers.js is copied and hashed", function () {
		const jsFiles = fs.readdirSync(path.join(publicFolder, "js"));
		expect(
			jsFiles.some(
				(f: string) => f.startsWith("loading-error-handlers-") && f.endsWith(".js")
			)
		).to.be.true;
	});

	it("service worker has cacheName set", function () {
		const contents = fs.readFileSync(path.join(publicFolder, "service-worker.js"), "utf8");
		expect(contents.includes("const cacheName")).to.be.true;
		expect(contents.includes("__HASH__")).to.be.false;
	});
});

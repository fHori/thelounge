import {defineConfig, type Plugin} from "vite";
import vue from "@vitejs/plugin-vue";
import * as path from "path";
import * as fs from "fs";
import * as crypto from "crypto";
import {execSync} from "child_process";
import * as zlib from "zlib";
import {themableLogo} from "./client/js/themableLogo";

const rootDir = import.meta.dirname;

// Same as getVersion() in server/helper.ts: a git checkout reports its commit,
// Docker builds have no .git and pass the commit in THELOUNGE_BUILD_COMMIT
function getVersion(): string {
	const pkg = JSON.parse(fs.readFileSync(path.resolve(rootDir, "package.json"), "utf-8")) as {
		version: string;
	};
	const version = `v${pkg.version}`;
	let gitCommit: string | null = null;

	try {
		// --git-dir ".git" only checks this folder, it doesn't walk up to a parent repository
		gitCommit = execSync('git --git-dir ".git" rev-parse --short HEAD', {
			cwd: rootDir,
			encoding: "utf-8",
			timeout: 2000,
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {
		// Not a git repository or git is not installed
	}

	if (gitCommit) {
		return `source (${gitCommit} / ${version})`;
	}

	const buildCommit = process.env.THELOUNGE_BUILD_COMMIT?.slice(0, 7);
	return buildCommit ? `${version} (${buildCommit})` : version;
}

// Names the service worker's cache: a new version starts a new one
function getVersionCacheBust(): string {
	return crypto.createHash("sha256").update(getVersion()).digest("hex").substring(0, 10);
}

// This file can't be a module (it must run synchronously before the bundle loads),
// so Vite won't process it.
function hashLoadingHandlersPlugin(): Plugin {
	return {
		name: "hash-loading-handlers",
		writeBundle() {
			const srcPath = path.resolve(rootDir, "public/js/loading-error-handlers.js");

			if (!fs.existsSync(srcPath)) {
				return;
			}

			const content = fs.readFileSync(srcPath, "utf-8");
			const hash = crypto.createHash("sha256").update(content).digest("hex").substring(0, 8);
			const hashedName = `loading-error-handlers-${hash}.js`;

			// Copy to assets/
			fs.writeFileSync(path.resolve(rootDir, "public/js", hashedName), content);
			fs.unlinkSync(srcPath);

			// Update HTML
			const htmlPath = path.resolve(rootDir, "public/index.html");
			const html = fs.readFileSync(htmlPath, "utf-8");
			fs.writeFileSync(
				htmlPath,
				html.replace(/js\/loading-error-handlers\.js/g, `js/${hashedName}`)
			);
		},
	};
}

function serviceWorkerPlugin(mode: string): Plugin {
	return {
		name: "service-worker-hash",
		writeBundle() {
			const sw = fs.readFileSync(path.resolve(rootDir, "client/service-worker.js"), "utf-8");
			const hash = mode === "production" ? getVersionCacheBust() : "dev";
			fs.writeFileSync(
				path.resolve(rootDir, "public/service-worker.js"),
				sw.replace("__HASH__", hash)
			);
		},
	};
}

// Writes .br and .gz next to each text asset; server/staticAssets.ts serves them.
// index.html is left out: the server reads it and fills it in per request.
function precompressPlugin(): Plugin {
	const outDir = path.resolve(rootDir, "public");

	const walk = (dir: string): string[] =>
		fs.readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
			const file = path.join(dir, entry.name);
			return entry.isDirectory() ? walk(file) : [file];
		});

	return {
		name: "precompress",
		apply: "build",
		closeBundle() {
			// A watch build is for development and rebuilds all the time
			if (this.meta.watchMode) {
				return;
			}

			for (const file of walk(outDir)) {
				if (!/\.(js|css|svg|ico|webmanifest|json)$/.test(file)) {
					continue;
				}

				const input = fs.readFileSync(file);

				if (input.length < 1024) {
					continue;
				}

				fs.writeFileSync(
					`${file}.br`,
					zlib.brotliCompressSync(input, {
						params: {[zlib.constants.BROTLI_PARAM_QUALITY]: 11},
					})
				);
				fs.writeFileSync(`${file}.gz`, zlib.gzipSync(input, {level: 9}));
			}
		},
	};
}

// The loading screen shows before any script runs, so its logo is inlined here
// (an <img> can't take the theme's colours) and follows the accent like the app's
function inlineLoadingLogoPlugin(): Plugin {
	const logo = (file: string, className: string) =>
		themableLogo(
			fs.readFileSync(path.resolve(rootDir, "client/public/img", file), "utf-8"),
			`class="${className}" width="256" height="170"`
		);

	return {
		name: "inline-loading-logo",
		transformIndexHtml(html) {
			const replaced = html.replace(
				/<img\s+src="img\/logo-vertical-transparent-bg(-inverted)?\.svg"\s+class="(logo|logo-inverted)"[^>]*\/>/g,
				(_match, inverted: string | undefined, className: string) =>
					logo(`logo-vertical-transparent-bg${inverted ?? ""}.svg`, className)
			);

			if (replaced === html) {
				throw new Error("the loading screen logo was not found in index.html");
			}

			return replaced;
		},
	};
}

// The icon font is only found once the stylesheet is parsed; preloading it
// draws the icons with the first paint. scripts/subset-icons.mjs keeps the
// subset small enough for that to be worth it.
function preloadIconFontPlugin(): Plugin {
	return {
		name: "preload-icon-font",
		apply: "build",
		transformIndexHtml: {
			order: "post",
			handler(_html, ctx) {
				const font = Object.values(ctx.bundle ?? {}).find(
					(file) =>
						file.type === "asset" &&
						file.originalFileNames.some((name) =>
							name.endsWith("fonts/font-awesome/fa-solid-900.woff2")
						)
				);

				if (!font) {
					throw new Error("the Font Awesome solid subset is missing from the build");
				}

				return [
					{
						tag: "link",
						attrs: {
							rel: "preload",
							as: "font",
							type: "font/woff2",
							crossorigin: true,
							href: `./${font.fileName}`,
						},
						injectTo: "head",
					},
				];
			},
		},
	};
}

export default defineConfig(({mode}) => ({
	root: path.resolve(rootDir, "client"),
	publicDir: path.resolve(rootDir, "client/public"),
	// Ensures the app works when mounted at a subpath by a reverse proxy
	base: "./",

	build: {
		outDir: path.resolve(rootDir, "public"),
		emptyOutDir: true,
		sourcemap: true,
		rollupOptions: {
			output: {
				manualChunks: (id) => {
					// highlight.js loads the first time a code block names its
					// language; in the vendor chunk it would load with the page
					if (id.includes("node_modules/highlight.js/")) {
						return "highlighter";
					}

					if (id.includes("node_modules")) {
						return "vendor";
					}

					// The emoji names messages are drawn with (~45kB), cached on
					// their own. Not simplemap.json, the autocompletion's map: in
					// this chunk it would load with the page instead of on first use.
					if (id.includes("fullnamemap.json")) {
						return "emoji";
					}
				},
			},
		},
	},

	resolve: {
		extensions: [".ts", ".js", ".vue"],
		alias: {
			debug: path.resolve(rootDir, "scripts/noop.js"),
		},
	},

	css: {
		lightningcss: {
			// primer-tooltips uses @media hacks for old IE — strip them instead of failing
			errorRecovery: true,
		},
	},

	define: {
		__VUE_PROD_DEVTOOLS__: false,
		__VUE_OPTIONS_API__: false,
	},

	plugins: [
		vue({
			template: {
				compilerOptions: {
					preserveWhitespace: false,
				},
				transformAssetUrls: false,
			},
		}),
		serviceWorkerPlugin(mode),
		hashLoadingHandlersPlugin(),
		inlineLoadingLogoPlugin(),
		preloadIconFontPlugin(),
		...(mode === "production" ? [precompressPlugin()] : []),
	],
}));

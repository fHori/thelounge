import log from "../server/log.js";
import Config from "../server/config.js";
import {expect, vi} from "vitest";
import io from "socket.io-client";
import changelog from "../server/plugins/changelog.js";
import storage from "../server/plugins/storage.js";
import packages from "../server/plugins/packages/index.js";
import fs from "fs";
import path from "path";

import sinon from "sinon";
import type {AddressInfo} from "net";
import ClientManager from "../server/clientManager.js";
import Client from "../server/client.js";

describe("Server", function () {
	let serverInstance: import("../server/server.js").ServerInstance;
	let logInfoStub: sinon.SinonStub<string[], void>;
	let logWarnStub: sinon.SinonStub<string[], void>;
	let checkForUpdatesStub: sinon.SinonStub<[manager: ClientManager], void>;

	beforeAll(async function () {
		logInfoStub = sinon.stub(log, "info");
		logWarnStub = sinon.stub(log, "warn").callsFake((...args: string[]) => {
			// vapid.json permissions do not survive in git
			if (args.length > 1 && args[1] === "is world readable.") {
				return;
			}

			if (args.length > 0 && args[0].startsWith("run `chmod")) {
				return;
			}

			// eslint-disable-next-line no-console
			console.error(`Unhandled log.warn in server tests: ${args.join(" ")}`);
		});

		checkForUpdatesStub = sinon.stub(changelog, "checkForUpdates");
		serverInstance = await (await import("../server/server.js")).default({dev: false});
	});

	afterAll(async function () {
		logInfoStub.restore();
		logWarnStub.restore();
		checkForUpdatesStub.restore();
		// Use stop() method which properly closes Socket.IO then HTTP server
		await new Promise<void>((resolve, reject) =>
			serverInstance.stop((err) => (err ? reject(err) : resolve()))
		);

		await vi.dynamicImportSettled();
	});

	// The address the server under test actually listens on
	const webURL = () => {
		const {address, port} = serverInstance.httpServer.address() as AddressInfo;
		return `http://${address}:${port}/`;
	};

	describe("Express", () => {
		it("should run a web server", async () => {
			const response = await fetch(webURL());
			const body = await response.text();
			expect(response.status).to.equal(200);
			expect(body).to.include("<title>The Lounge</title>");
			expect(body).to.include('type="module"');
			// Previews are on in the test config, so the inline YouTube player may load
			expect(response.headers.get("content-security-policy")).to.include(
				"frame-src https://www.youtube-nocookie.com"
			);
		});

		it("serves stored preview images so that an SVG can't act as a page", async () => {
			const store = (data: string, extension: string) =>
				new Promise<string>((resolve) => storage.store(data, extension, resolve));
			const svg = await store("<svg xmlns='http://www.w3.org/2000/svg'/>", "svg");
			const png = await store("png", "png");

			try {
				const response = await fetch(webURL() + svg);
				expect(response.status).to.equal(200);
				expect(response.headers.get("content-type")).to.include("image/svg+xml");
				expect(response.headers.get("content-disposition")).to.equal("attachment");
				expect(response.headers.get("content-security-policy")).to.include("sandbox");
				const image = await fetch(webURL() + png);
				expect(image.headers.get("content-disposition")).to.equal(null);
			} finally {
				storage.dereference(svg);
				storage.dereference(png);
			}
		});

		it("lets only the service worker fetch from other sites", async () => {
			const policy = async (page: string) =>
				(await fetch(webURL() + page)).headers.get("content-security-policy");

			expect(await policy("service-worker.js")).to.include("connect-src 'self' https:;");
			expect(await policy("")).to.include("connect-src 'self' ws: wss:;");
		});

		it("should serve static content correctly", async () => {
			const response = await fetch(webURL() + "thelounge.webmanifest");
			const body = (await response.json()) as {name: string};

			expect(response.status).to.equal(200);
			expect(body.name).to.equal("The Lounge");
			expect(response.headers.get("content-type")).to.match(
				/^application\/manifest\+json(?:;\s*charset=utf-8)?$/
			);
		});

		it("should not serve package files outside the package list", async () => {
			const response = await fetch(
				webURL() + "packages/thelounge-theme-x/..%2F..%2Fconfig.js"
			);

			expect(response.status).to.equal(404);
		});

		it("serves listed package files in folders, and nothing outside the package", async () => {
			const name = "thelounge-package-foo";
			const folder = path.join(Config.getPackageModulePath(name), "assets");
			const listed = sinon
				.stub(packages, "getFiles")
				.returns([`${name}/assets/fonts/a.css`, `${name}/../../package.json`]);
			const get = (file: string) => fetch(`${webURL()}packages/${name}/${file}`);

			fs.mkdirSync(path.join(folder, "fonts"), {recursive: true});
			fs.writeFileSync(path.join(folder, "fonts", "a.css"), "a {}");
			fs.writeFileSync(path.join(folder, "secret.css"), "b {}");

			try {
				const response = await get("assets/fonts/a.css");
				expect(response.status).to.equal(200);
				expect(await response.text()).to.equal("a {}");
				expect((await get("assets/secret.css")).status).to.equal(404);
				expect((await get("assets/fonts")).status).to.equal(404);
				// Listed, but outside the package's folder
				expect((await get("..%2F..%2Fpackage.json")).status).to.equal(403);
			} finally {
				listed.restore();
				fs.rmSync(folder, {recursive: true, force: true});
			}
		});

		it("should rate limit single sign-on requests", async () => {
			const statuses: number[] = [];

			for (let i = 0; i < 31; i++) {
				statuses.push((await fetch(webURL() + "auth/oidc/start")).status);
			}

			// Single sign-on is off here, so each answer below the limit is a 404
			expect(statuses.slice(0, 30).every((status) => status === 404)).to.equal(true);
			expect(statuses[30]).to.equal(429);
		});
	});

	describe("WebSockets", function () {
		let client: ReturnType<typeof io>;

		beforeEach(() => {
			client = io(webURL(), {
				path: "/socket.io/",
				autoConnect: false,
				reconnection: false,
				timeout: 1000,
				transports: ["websocket"],
			});

			// Server emits events faster than the test can bind them
			setTimeout(() => {
				client.open();
			}, 1);
		});

		afterEach(() => {
			client.close();
		});

		it("should emit authorized message", () =>
			new Promise<void>((resolve) => {
				client.on("auth:success", () => resolve());
			}));

		it("should create network", () =>
			new Promise<void>((resolve) => {
				client.on("init", () => {
					client.emit("network:new", {
						username: "test-user",
						realname: "The Lounge Test",
						nick: "test-user",
						join: "#thelounge, #spam",
						name: "Test Network",
						host: Config.values.host,
						port: 6667,
					});
				});

				client.on("network", (data) => {
					expect(data.network).to.exist;
					expect(data.network.nick).to.equal("test-user");
					expect(data.network.name).to.equal("Test Network");
					expect(data.network.channels).to.have.lengthOf(3);
					expect(data.network.channels[0].name).to.equal("Test Network");
					expect(data.network.channels[1].name).to.equal("#thelounge");
					expect(data.network.channels[2].name).to.equal("#spam");
					resolve();
				});
			}));

		it("should emit configuration message", () =>
			new Promise<void>((resolve) => {
				client.on("configuration", (data) => {
					// Private key defined in vapid.json is "01020304050607080910111213141516" for this public key.
					expect(data.applicationServerKey).to.equal(
						"BM0eTDpvDnH7ewlHuXWcPTE1NjlJ06XWIS1cQeBTZmsg4EDx5sOpY7kdX1pniTo8RakL3UdfFuIbC8_zog_BWIM"
					);

					expect(data.public).to.equal(true);
					expect(data.defaultTheme).to.equal("default");
					expect(data.themes).to.be.an("array");
					expect(data.lockNetwork).to.equal(false);
					expect(data.useHexIp).to.equal(false);
					expect(data.youtubeEmbed).to.equal(true);

					resolve();
				});
			}));

		it("says which history request it answers", async () => {
			await new Promise<void>((resolve) => client.on("init", () => resolve()));
			const answer = new Promise<unknown>((resolve) => client.on("messages:after", resolve));
			client.emit("messages:after", {target: 12345, request: 7, afterTime: 0});

			expect(await answer).to.deep.equal({
				chan: 12345,
				request: 7,
				messages: [],
				hasMore: false,
			});
		});

		it("dismisses only the mention asked for", async () => {
			// eslint-disable-next-line @typescript-eslint/unbound-method
			const original = Client.prototype.connect;
			let serverClient: Client | undefined;
			const connectStub = sinon.stub(Client.prototype, "connect").callsFake(function (
				this: Client
			) {
				// eslint-disable-next-line @typescript-eslint/no-this-alias
				serverClient = this;
				return original.call(this);
			});

			try {
				await new Promise<void>((resolve) => client.on("init", () => resolve()));
				const mentions = [{msgId: 1}, {msgId: 2}, {msgId: 3}];
				serverClient!.mentions = mentions as unknown as Client["mentions"];

				client.emit("mentions:dismiss", 99);
				client.emit("mentions:dismiss", 2);
				await vi.waitFor(() => expect(serverClient!.mentions).to.not.have.lengthOf(3));
				expect(serverClient!.mentions.map((m) => m.msgId)).to.deep.equal([1, 3]);
			} finally {
				connectStub.restore();
			}
		});

		it("should emit push subscription state message", () =>
			new Promise<void>((resolve) => {
				client.on("push:issubscribed", (data) => {
					expect(data).to.be.false;

					resolve();
				});
			}));

		it("should emit init message", () =>
			new Promise<void>((resolve) => {
				client.on("init", (data) => {
					expect(data.active).to.equal(-1);
					expect(data.networks).to.be.an("array");
					expect(data.networks).to.be.empty;
					expect(data.token).to.be.undefined;
					expect(data.user, "public mode has no account").to.be.undefined;

					resolve();
				});
			}));
	});
});

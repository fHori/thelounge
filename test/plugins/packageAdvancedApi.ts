import {expect} from "chai";
import {
	advancedApiFor,
	callMethod,
	emitEvent,
	forgetPackage,
	allowedPackages,
	isAllowed,
	routeFor,
	setAllowed,
	wantsAdvancedApi,
} from "../../server/plugins/packages/advanced.js";
import type Client from "../../server/client.js";
import {clientView} from "../../server/plugins/packages/packageViews.js";

describe("advanced package API", function () {
	afterEach(function () {
		forgetPackage("test-pkg");
		setAllowed("test-pkg", null);
	});

	it("is only for packages that ask for it and are allowed", function () {
		expect(wantsAdvancedApi({api: ["server"]})).to.equal(true);
		expect(wantsAdvancedApi({api: []})).to.equal(false);
		expect(wantsAdvancedApi(undefined)).to.equal(false);

		expect(isAllowed("test-pkg")).to.equal(false);
		setAllowed("test-pkg", "1.0.0");
		// Upgrades keep the approval
		expect(isAllowed("test-pkg")).to.equal(true);
		expect(allowedPackages()).to.deep.equal(["test-pkg@1.0.0"]);
		setAllowed("test-pkg", null);
		expect(isAllowed("test-pkg")).to.equal(false);
	});

	it("routes requests under a package's path to its handler", function () {
		const api = advancedApiFor("test-pkg");
		api.routes.getPublic("img", () => {});

		expect(routeFor("test-pkg", "img/abc.png")?.rest).to.equal("abc.png");
		expect(routeFor("test-pkg", "imgx/abc.png")).to.equal(null);
		expect(routeFor("other-pkg", "img/abc.png")).to.equal(null);
		expect(() => api.routes.getPublic("../up", () => {})).to.throw();
	});

	it("calls a package's methods with the caller, and reports failures", async function () {
		const api = advancedApiFor("test-pkg");
		api.rpc.register("echo", (ctx, args) => ({user: ctx.client.name, args}));
		api.rpc.register(
			"validated",
			() => true,
			(args) => typeof args === "number"
		);
		api.rpc.register("boom", () => {
			throw new Error("nope");
		});

		const client = {name: "alice", networks: []} as unknown as Client;

		expect(await callMethod(client, "s1", "test-pkg", "echo", 42)).to.deep.equal({
			result: {user: "alice", args: 42},
		});
		expect(await callMethod(client, "s1", "test-pkg", "boom", null)).to.deep.equal({
			error: "failed",
		});
		expect(await callMethod(client, "s1", "test-pkg", "validated", null)).to.deep.equal({
			error: "invalid arguments",
		});
		expect(
			await callMethod(client, "s1", "test-pkg", "echo", "x".repeat(64 * 1024))
		).to.deep.equal({
			error: "arguments too large",
		});
		// Binary data has a limit of its own, not counted as text
		const size = (bytes: number) =>
			callMethod(client, "s1", "test-pkg", "size", {id: "a", data: Buffer.alloc(bytes)});
		api.rpc.register("size", (_ctx, args) => (args as {data: Buffer}).data.length);
		expect(await size(512 * 1024)).to.deep.equal({result: 512 * 1024});
		expect(await size(769 * 1024)).to.deep.equal({error: "arguments too large"});
		expect(await callMethod(client, "s1", "test-pkg", "missing", null)).to.deep.equal({
			error: "no such method",
		});
	});

	it("delivers events, and a failing listener doesn't stop the others", function () {
		const api = advancedApiFor("test-pkg");
		const seen: string[] = [];

		api.events.on("socket:connect", () => {
			throw new Error("bad listener");
		});
		api.events.on("socket:connect", (e) => seen.push(e.socketId));

		emitEvent("socket:connect", {client: {name: "alice", networks: []}, socketId: "s9"});
		expect(seen).to.deep.equal(["s9"]);
	});

	it("shows packages networks without credentials or the models", async function () {
		const api = advancedApiFor("test-pkg");
		const network = {
			uuid: "n1",
			name: "Net",
			host: "irc.example.org",
			nick: "alice",
			password: "hunter2",
			saslPassword: "hunter3",
			irc: {connected: true},
			channels: [{id: 5, name: "#a", type: "channel", messages: ["private"], key: "k"}],
			getTrackers: () => [{id: "T", name: "Tracker"}],
		};
		const client = {name: "alice", config: {password: "x"}, networks: [network]};

		api.rpc.register("networks", (ctx) => ctx.client.networks);

		const {result} = await callMethod(
			client as unknown as Client,
			"s1",
			"test-pkg",
			"networks",
			null
		);
		expect(JSON.parse(JSON.stringify(result))).to.deep.equal([
			{
				uuid: "n1",
				name: "Net",
				host: "irc.example.org",
				nick: "alice",
				connected: true,
				channels: [{id: 5, name: "#a", type: "channel"}],
				trackers: [{id: "T", name: "Tracker"}],
			},
		]);

		// Live, and the same object each time
		const view = clientView(client as unknown as Client);
		network.nick = "alice2";
		expect(view.networks[0].nick).to.equal("alice2");
		expect(clientView(client as unknown as Client)).to.equal(view);
		expect(view.networks[0]).to.not.have.property("password");
	});
});

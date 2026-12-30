import {EventEmitter} from "events";
import nodeNet from "net";
import {expect, vi} from "vitest";
import sinon from "sinon";
import type {Client as IRCClient} from "irc-framework";
import Client, {type UserConfig} from "../../server/client.js";
import ClientManager from "../../server/clientManager.js";
import Config from "../../server/config.js";
import Bouncer, {
	describeChangeNetworkFailure,
	TEST_QUIT_GRACE_MS,
} from "../../server/models/bouncer.js";
import Network from "../../server/models/network.js";
import {BOUNCER_NETWORKS_CAP} from "../../server/plugins/bouncerAttrs.js";
import type {BouncerTestResult} from "../../shared/types/bouncer.js";
import {useFakeTimers} from "../fixtures/fakeTimers.js";

function createTestClient(userConfig: Partial<UserConfig> = {}) {
	const manager = new ClientManager();
	const emitted: Array<{event: string; data: unknown}> = [];
	const client = new Client(manager, "bouncer-test", {
		log: false,
		password: "hash",
		sessions: {},
		clientSettings: {},
		...userConfig,
	});
	client.emit = ((event: string, data: unknown) => {
		emitted.push({event, data});
	}) as Client["emit"];
	client.save = (() => {}) as unknown as Client["save"];

	return {manager, client, emitted};
}

function createFakeControlIrc(caps: string[]) {
	const raw: string[][] = [];
	let ended = false;
	let disposed = false;
	const irc = Object.assign(new EventEmitter(), {
		connected: false,
		options: {},
		network: {
			cap: {
				isEnabled: (cap: string) => caps.includes(cap),
			},
		},
		connection: {
			end() {
				ended = true;
			},
			transport: {
				disposeSocket() {
					disposed = true;
				},
			},
		},
		requestCap() {},
		connect() {},
		quit() {
			ended = true;
			raw.push(["QUIT"]);
		},
		changeNick(nick: string) {
			raw.push(["NICK", nick]);
		},
		raw(...args: string[]) {
			raw.push(args);
		},
		isEnded() {
			return ended;
		},
		isDisposed() {
			return disposed;
		},
	});

	return {irc, raw};
}

describe("Bouncer model and reconciliation", function () {
	let wasPublic: boolean;
	let wasLockNetwork: boolean;
	let prevDefaultsHost: string;

	beforeEach(function () {
		wasPublic = Config.values.public;
		wasLockNetwork = Config.values.lockNetwork;
		prevDefaultsHost = Config.values.defaults.host;
		Config.values.public = false;
		Config.values.lockNetwork = false;
	});

	afterEach(function () {
		Config.values.public = wasPublic;
		Config.values.lockNetwork = wasLockNetwork;
		Config.values.defaults.host = prevDefaultsHost;
		sinon.restore();
	});

	it("handles LISTNETWORKS batch, live add, rename preserving UUID, live delete, and reconnect diff", function () {
		const {client, emitted} = createTestClient();
		const bouncer = new Bouncer({
			uuid: "bouncer-1",
			name: "My Soju",
			host: "soju.example",
			port: 6697,
			tls: true,
			username: "alice",
			password: "secret",
			authMethod: "sasl",
			clientId: "thelounge",
		});
		client.bouncers.push(bouncer);

		// Prevent child network creation from opening real TCP sockets
		const connectToNetworkStub = sinon.stub(client, "connectToNetwork").callsFake((args) => {
			const net = client.networkFromConfig(args);
			net.getLobby().id = client.idChan++;
			client.networks.push(net);
		});

		const {irc, raw} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
		bouncer.connect(client, () => irc as unknown as IRCClient);

		irc.emit("registered");
		expect(raw).to.deep.equal([["BOUNCER", "LISTNETWORKS"]]);

		// Initial LISTNETWORKS batch
		irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
			id: "1",
			type: BOUNCER_NETWORKS_CAP,
			commands: [
				{
					command: "BOUNCER",
					params: [
						"NETWORK",
						"1",
						"name=Libera\\sChat;host=irc.libera.chat;nickname=alice",
					],
				},
				{
					command: "BOUNCER",
					params: ["NETWORK", "2", "name=OFTC;host=irc.oftc.net"],
				},
			],
		});

		expect(connectToNetworkStub.callCount).to.equal(2);
		expect(client.networks).to.have.lengthOf(2);
		const liberaUuid = client.networks[0].uuid;
		expect(client.networks[0].name).to.equal("Libera Chat");
		expect(client.networks[0].bouncerUuid).to.equal("bouncer-1");
		expect(client.networks[0].bouncerNetId).to.equal("1");

		// Duplicate batch is idempotent (no duplicate networks)
		irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
			id: "2",
			type: BOUNCER_NETWORKS_CAP,
			commands: [
				{
					command: "BOUNCER",
					params: ["NETWORK", "1", "name=Libera\\sChat;host=irc.libera.chat"],
				},
				{
					command: "BOUNCER",
					params: ["NETWORK", "2", "name=OFTC;host=irc.oftc.net"],
				},
			],
		});
		expect(client.networks).to.have.lengthOf(2);

		// Live update: rename netid=1 preserves UUID
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "1", "name=Libera\\;Renamed;host=irc.libera.chat"],
		});
		expect(client.networks[0].uuid).to.equal(liberaUuid);
		expect(client.networks[0].name).to.equal("Libera;Renamed");
		expect(client.networks[0].getLobby().name).to.equal("Libera;Renamed");
		expect(
			emitted.some(
				(e) =>
					e.event === "network:name" &&
					(e.data as {uuid: string; name: string}).uuid === liberaUuid &&
					(e.data as {uuid: string; name: string}).name === "Libera;Renamed"
			)
		).to.equal(true);

		// Live partial update without name= must preserve existing display name and UUID
		const emittedCountBeforePartial = emitted.length;
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "1", "state=connected;error"],
		});
		expect(client.networks[0].uuid).to.equal(liberaUuid);
		expect(client.networks[0].name).to.equal("Libera;Renamed");
		expect(client.networks[0].getLobby().name).to.equal("Libera;Renamed");
		expect(
			emitted.slice(emittedCountBeforePartial).some((e) => e.event === "network:name")
		).to.equal(false);

		// Live add: netid=3
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "3", "name=Ergo;host=ergo.local"],
		});
		expect(client.networks).to.have.lengthOf(3);
		expect(client.networks[2].bouncerNetId).to.equal("3");

		// Live delete: netid=2 with '*'
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "2", "*"],
		});
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1", "3"]);

		// Control socket disconnect must NOT remove child networks
		irc.emit("socket close");
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1", "3"]);
		expect(bouncer.status).to.equal("disconnected");
		bouncer.destroy();

		// Reconnect diff keeps netid=3 (missing from the list) disconnected, keeps netid=1 UUID
		const {irc: irc2} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
		bouncer.connect(client, () => irc2 as unknown as IRCClient);
		irc2.emit("registered");
		irc2.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
			id: "3",
			type: BOUNCER_NETWORKS_CAP,
			commands: [
				{
					command: "BOUNCER",
					params: ["NETWORK", "1", "name=Libera;host=irc.libera.chat"],
				},
			],
		});
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1", "3"]);
		expect(client.networks[0].uuid).to.equal(liberaUuid);
		expect(client.networks[0].name).to.equal("Libera");
		expect(client.networks[0].shouldConnect()).to.equal(true);
		expect(client.networks[1].shouldConnect()).to.equal(false);

		// netid=3 coming back reconnects the same network
		irc2.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "3", "name=Ergo;host=ergo.local"],
		});
		expect(client.networks).to.have.lengthOf(2);
		expect(client.networks[1].shouldConnect()).to.equal(true);

		bouncer.destroy();
	});

	describe("a network the bouncer stops listing", function () {
		const listed = new Map([["1", {name: "Libera", host: "irc.libera.chat"}]]);

		const setup = (saved: Partial<Network> = {}) => {
			const {client} = createTestClient();
			const bouncer = new Bouncer({
				uuid: "b1",
				host: "soju.example",
				username: "alice",
				password: "secret",
			});
			const network = client.networkFromConfig({
				name: "Libera",
				host: "soju.example",
				bouncerUuid: "b1",
				bouncerNetId: "1",
				...(saved as object),
			});
			const irc = {connect: sinon.spy(), quit: sinon.spy(), options: {}};
			network.irc = irc as unknown as Network["irc"];
			client.bouncers.push(bouncer);
			client.networks.push(network);
			return {client, bouncer, network, irc};
		};

		it("connects again once it is listed", function () {
			const {client, bouncer, network, irc} = setup();

			bouncer.reconcileSnapshot(client, new Map());
			expect(irc.quit.calledOnce).to.equal(true);
			expect(network.shouldConnect()).to.equal(false);

			bouncer.reconcileSnapshot(client, listed);
			expect(irc.connect.calledOnce).to.equal(true);
		});

		it("stays disconnected when the user had disconnected it", function () {
			const {client, bouncer, network, irc} = setup({userDisconnected: true});

			bouncer.reconcileSnapshot(client, new Map());
			bouncer.reconcileSnapshot(client, listed);

			expect(network.userDisconnected).to.equal(true);
			expect(irc.connect.called).to.equal(false);
		});

		it("keeps a connection the user made meanwhile", function () {
			const {client, bouncer, network, irc} = setup();

			bouncer.reconcileSnapshot(client, new Map());
			Object.assign(irc, {connected: true});
			bouncer.reconcileSnapshot(client, listed);

			expect(network.shouldConnect()).to.equal(true);
			expect(irc.connect.called).to.equal(false);
		});

		it("connects again when it is back after a restart", function () {
			const before = setup();
			before.bouncer.reconcileSnapshot(before.client, new Map());

			const {client, bouncer, network, irc} = setup(before.network.export());
			expect(network.shouldConnect()).to.equal(false);

			bouncer.reconcileSnapshot(client, listed);
			expect(network.shouldConnect()).to.equal(true);
			expect(irc.connect.calledOnce).to.equal(true);
			expect(network.export()).to.not.have.property("bouncerUnlisted");
		});
	});

	describe("connecting on startup", function () {
		const start = (then: (client: Client) => void) => {
			const clock = useFakeTimers();
			const connect = sinon.stub(Bouncer.prototype, "connect");

			try {
				const {client} = createTestClient({
					bouncers: [
						{uuid: "b1", host: "soju.example", username: "alice", password: "pw"},
					],
				} as Partial<UserConfig>);
				client.connect();
				then(client);
				clock.tick(60 * 1000);
				return connect.callCount;
			} finally {
				connect.restore();
				clock.restore();
			}
		};

		it("connects the saved bouncers", function () {
			expect(start(() => {})).to.equal(1);
		});

		it("leaves out a bouncer removed since", function () {
			expect(start((client) => client.removeBouncer("b1"))).to.equal(0);
		});
	});

	it("surfaces an error and stops retrying when server lacks soju.im/bouncer-networks", function () {
		const {client} = createTestClient();
		const bouncer = new Bouncer({
			host: "irc.example.com",
			username: "alice",
			password: "secret",
		});

		const {irc} = createFakeControlIrc([]);
		bouncer.connect(client, () => irc as unknown as IRCClient);
		irc.emit("registered");

		expect(bouncer.status).to.equal("error");
		expect(bouncer.error).to.include(BOUNCER_NETWORKS_CAP);
		expect(irc.isEnded()).to.equal(true);
		bouncer.destroy();
	});

	it("never leaks bouncer passwords in SharedBouncer or Network.exportForEdit()", function () {
		const {client} = createTestClient();
		const bouncer = new Bouncer({
			uuid: "b-1",
			name: "Soju",
			host: "soju.example",
			username: "alice",
			password: "super-secret-password",
		});
		client.bouncers.push(bouncer);

		const shared = bouncer.getFilteredClone(client);
		expect(shared).to.not.have.property("password");
		expect(JSON.stringify(shared)).to.not.include("super-secret-password");

		const child = new Network({
			name: "Ergo",
			host: "soju.example",
			password: "alice@thelounge:super-secret-password",
			sasl: "plain",
			saslAccount: "alice@thelounge",
			saslPassword: "super-secret-password",
			bouncerUuid: "b-1",
			bouncerNetId: "1",
		});
		const editPayload = child.exportForEdit() as unknown as Record<string, unknown>;
		expect(editPayload.bouncerManaged).to.equal(true);
		expect(editPayload).to.not.have.property("password");
		expect(editPayload).to.not.have.property("saslPassword");
	});

	it("enforces lockNetwork in Bouncer.validate()", function () {
		Config.values.lockNetwork = true;
		Config.values.defaults.host = "locked.bouncer.local";

		const bad = new Bouncer({
			host: "other.host",
			username: "alice",
			password: "pw",
		});
		expect(bad.validate()).to.include("not allowed");

		const good = new Bouncer({
			host: "locked.bouncer.local",
			username: "alice",
			password: "pw",
		});
		expect(good.validate()).to.equal(null);
	});

	it("maintains backwards compatibility for user configs without bouncers and persists bouncer metadata", async function () {
		const {manager, client} = createTestClient({
			networks: [
				{
					uuid: "11111111-1111-1111-1111-111111111111",
					awayMessage: "",
					name: "Plain Net",
					nick: "alice",
					host: "irc.example.org",
					port: 6667,
					tls: false,
					userDisconnected: true,
					rejectUnauthorized: true,
					password: "",
					username: "alice",
					realname: "alice",
					leaveMessage: "",
					sasl: "",
					saslAccount: "",
					saslPassword: "",
					commands: [],
					ignoreList: [],
					proxyHost: "",
					proxyPort: 1080,
					proxyUsername: "",
					proxyEnabled: false,
					proxyPassword: "",
					channels: [],
				},
			],
		});

		client.connect();
		// connectToNetwork loads its IRC event plugins in the background; let
		// them finish, or they load after the test file is torn down
		await vi.dynamicImportSettled();
		expect(client.bouncers).to.deep.equal([]);
		expect(client.networks).to.have.lengthOf(1);

		const bouncer = new Bouncer({
			uuid: "b-persist",
			name: "Soju",
			host: "soju.local",
			port: 6697,
			tls: true,
			username: "alice",
			password: "pw",
			authMethod: "sasl",
			clientId: "thelounge",
		});
		client.bouncers.push(bouncer);
		client.networks[0].bouncerUuid = "b-persist";
		client.networks[0].bouncerNetId = "7";

		const saved = JSON.parse(manager.getDataToSave(client).newUser);
		expect(saved.bouncers).to.have.lengthOf(1);
		expect(saved.bouncers[0].uuid).to.equal("b-persist");
		expect(saved.networks[0].bouncerUuid).to.equal("b-persist");
		expect(saved.networks[0].bouncerNetId).to.equal("7");
	});

	it("sends BOUNCER ADDNETWORK and forwards FAIL BOUNCER replies", function () {
		const {client, emitted} = createTestClient();
		const bouncer = new Bouncer({
			uuid: "b-add",
			name: "My Soju",
			host: "soju.example",
			port: 6697,
			tls: true,
			username: "alice",
			password: "pw",
		});

		expect(bouncer.addUpstreamNetwork({host: "irc.libera.chat"})).to.equal(
			"Bouncer is not connected."
		);

		const {irc, raw} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
		bouncer.connect(client, () => irc as unknown as IRCClient);
		irc.emit("registered");
		irc.connected = true;

		raw.length = 0;
		const err = bouncer.addUpstreamNetwork({
			name: "Libera Chat",
			host: "irc.libera.chat",
			port: 6697,
			tls: true,
			nick: "alice",
			realname: "Alice User",
		});
		expect(err).to.equal(null);
		expect(raw).to.deep.equal([
			[
				"BOUNCER",
				"ADDNETWORK",
				"name=Libera\\sChat;host=irc.libera.chat;port=6697;tls=1;nickname=alice;realname=Alice\\sUser",
			],
		]);

		irc.emit("standard reply", {
			type: "FAIL",
			command: "BOUNCER",
			code: "INVALID",
			description: "Network limit reached",
		});
		expect(
			emitted.some(
				(e) =>
					e.event === "bouncer:error" &&
					(e.data as {uuid?: string; message: string}).uuid === "b-add" &&
					(e.data as {uuid?: string; message: string}).message === "Network limit reached"
			)
		).to.equal(true);

		bouncer.destroy();
	});

	it("discovers without auto-adding in manual syncMode and supports attach/detach and mode switching", function () {
		const {client} = createTestClient();
		const bouncer = new Bouncer({
			uuid: "b-manual",
			name: "My Soju",
			host: "soju.example",
			port: 6697,
			tls: true,
			username: "alice",
			password: "secret",
			syncMode: "manual",
		});
		expect(bouncer.syncMode).to.equal("manual");
		expect(
			new Bouncer({host: "legacy.example", username: "u", password: "p"}).syncMode
		).to.equal("auto");
		client.bouncers.push(bouncer);

		sinon.stub(client, "connectToNetwork").callsFake((args) => {
			const net = client.networkFromConfig(args);
			net.getLobby().id = client.idChan++;
			client.networks.push(net);
		});

		const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
		bouncer.connect(client, () => irc as unknown as IRCClient);
		irc.emit("registered");
		irc.connected = true;

		// LISTNETWORKS populates discoveredNetworks with added=false, does NOT auto-add
		irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
			id: "1",
			type: BOUNCER_NETWORKS_CAP,
			commands: [
				{
					command: "BOUNCER",
					params: [
						"NETWORK",
						"1",
						"name=Libera;host=irc.libera.chat;port=6697;state=connected",
					],
				},
				{
					command: "BOUNCER",
					params: [
						"NETWORK",
						"2",
						"name=OFTC;host=irc.oftc.net;port=6697;state=connected",
					],
				},
			],
		});
		expect(client.networks).to.have.lengthOf(0);
		const shared = bouncer.getFilteredClone(client);
		expect(shared.syncMode).to.equal("manual");
		expect(shared.networkCount).to.equal(0);
		expect(shared.discoveredNetworks).to.deep.equal([
			{
				netId: "1",
				name: "Libera",
				host: "irc.libera.chat",
				port: 6697,
				state: "connected",
				added: false,
			},
			{
				netId: "2",
				name: "OFTC",
				host: "irc.oftc.net",
				port: 6697,
				state: "connected",
				added: false,
			},
		]);

		// Live BOUNCER NETWORK upsert also stays unattached
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "3", "name=Ergo;host=irc.ergo.chat;port=6697"],
		});
		expect(client.networks).to.have.lengthOf(0);
		expect(bouncer.getFilteredClone(client).discoveredNetworks).to.have.lengthOf(3);

		// Attach net 1 explicitly
		expect(client.attachBouncerNetwork("b-manual", "1")).to.equal(null);
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1"]);
		expect(bouncer.export().enabledNetIds).to.deep.equal(["1"]);

		// Reconnect LISTNETWORKS keeps net 1 and does not re-add net 2 or 3
		irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
			id: "2",
			type: BOUNCER_NETWORKS_CAP,
			commands: [
				{command: "BOUNCER", params: ["NETWORK", "1", "name=Libera;host=irc.libera.chat"]},
				{command: "BOUNCER", params: ["NETWORK", "2", "name=OFTC;host=irc.oftc.net"]},
				{command: "BOUNCER", params: ["NETWORK", "3", "name=Ergo;host=irc.ergo.chat"]},
			],
		});
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1"]);

		// Detach removes from client.networks and enabledNetIds without deleting on bouncer
		expect(client.detachBouncerNetwork("b-manual", "1")).to.equal(true);
		expect(client.networks).to.have.lengthOf(0);
		expect(bouncer.export().enabledNetIds).to.deep.equal([]);
		expect(
			bouncer.getFilteredClone(client).discoveredNetworks.find((n) => n.netId === "1")?.added
		).to.equal(false);

		// Removing a child network via removeNetwork in manual mode also clears enabledNetIds
		expect(client.attachBouncerNetwork("b-manual", "2")).to.equal(null);
		expect(client.networks).to.have.lengthOf(1);
		client.removeNetwork(client.networks[0]);
		expect(bouncer.export().enabledNetIds).to.deep.equal([]);

		// ADDNETWORK from Connect screen in manual mode auto-attaches the created network
		expect(bouncer.addUpstreamNetwork({name: "NewNet", host: "irc.new.example"})).to.equal(
			null
		);
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["ADDNETWORK", "4"],
		});
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "4", "name=NewNet;host=irc.new.example"],
		});
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["4"]);
		expect(bouncer.export().enabledNetIds).to.deep.equal(["4"]);

		// Switch manual -> auto: only networks listed later are added; the
		// ones already listed keep their state (no IRC reconnect either)
		const connectSpy = sinon.spy(bouncer, "connect");
		expect(client.editBouncer({uuid: "b-manual", syncMode: "auto"})).to.equal(null);
		expect(connectSpy.called).to.equal(false);
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["4"]);
		expect(bouncer.export().disabledNetIds).to.deep.equal(["1", "2", "3"]);
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "5", "name=Later;host=irc.later.example"],
		});
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["4", "5"]);

		// Switch auto -> manual (attached networks seeded into enabledNetIds)
		expect(client.editBouncer({uuid: "b-manual", syncMode: "manual"})).to.equal(null);
		expect(connectSpy.called).to.equal(false);
		expect(bouncer.export().enabledNetIds).to.deep.equal(["4", "5"]);

		bouncer.destroy();
	});

	function setupAutoBouncer(extra: Record<string, unknown> = {}) {
		const ctx = createTestClient(extra.userConfig as Partial<UserConfig>);
		const bouncer = new Bouncer({
			uuid: "b-auto",
			host: "soju.example",
			port: 6697,
			username: "alice",
			password: "secret",
			...(extra.bouncer as object),
		});
		ctx.client.bouncers.push(bouncer);
		sinon.stub(ctx.client, "connectToNetwork").callsFake((args) => {
			const net = ctx.client.networkFromConfig(args);
			net.getLobby().id = ctx.client.idChan++;
			ctx.client.networks.push(net);
		});
		const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
		bouncer.connect(ctx.client, () => irc as unknown as IRCClient);
		irc.emit("registered");
		const list = (ids: Array<[string, string]>) =>
			irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
				id: "x",
				type: BOUNCER_NETWORKS_CAP,
				commands: ids.map(([id, attrs]) => ({
					command: "BOUNCER",
					params: ["NETWORK", id, attrs],
				})),
			});

		return {...ctx, bouncer, irc, list};
	}

	it("keeps a network the user removed in auto mode from coming back", function () {
		const {client, bouncer, irc, list} = setupAutoBouncer();
		list([
			["1", "name=Libera"],
			["2", "name=OFTC"],
		]);
		expect(client.networks).to.have.lengthOf(2);

		// What /quit does
		client.removeNetwork(client.networks.find((n) => n.bouncerNetId === "2")!);
		expect(bouncer.export().disabledNetIds).to.deep.equal(["2"]);

		// Neither a state update nor a fresh list brings it back
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "2", "state=connected"],
		});
		list([
			["1", "name=Libera"],
			["2", "name=OFTC"],
		]);
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1"]);

		// Adding it again on purpose clears the removal
		expect(client.attachBouncerNetwork("b-auto", "2")).to.equal(null);
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1", "2"]);
		expect(bouncer.export().disabledNetIds).to.equal(undefined);

		// The removal survives a restart via the saved config
		client.removeNetwork(client.networks.find((n) => n.bouncerNetId === "2")!);
		const reloaded = new Bouncer(bouncer.export());
		expect(Array.from(reloaded.disabledNetIds)).to.deep.equal(["2"]);

		bouncer.destroy();
	});

	it("brings a removed network back under its old uuid, so its history shows", function () {
		const {client, bouncer, irc, list} = setupAutoBouncer();
		list([
			["1", "name=Libera"],
			["2", "name=OFTC"],
		]);
		const oldUuid = client.networks.find((n) => n.bouncerNetId === "2")!.uuid;

		// Switched off in the bouncer settings
		expect(client.detachBouncerNetwork("b-auto", "2")).to.equal(true);
		expect(bouncer.export().removedNetworks).to.deep.equal({
			"2": {uuid: oldUuid, position: 1},
		});

		// The uuid is remembered across a restart
		const reloaded = new Bouncer(bouncer.export());
		expect(reloaded.removedNetworks.get("2")).to.deep.equal({uuid: oldUuid, position: 1});

		// Switched back on: same uuid, and nothing left to remember
		expect(client.attachBouncerNetwork("b-auto", "2")).to.equal(null);
		expect(client.networks.find((n) => n.bouncerNetId === "2")!.uuid).to.equal(oldUuid);
		expect(bouncer.export().removedNetworks).to.equal(undefined);

		// /quit remembers it too
		client.removeNetwork(client.networks.find((n) => n.bouncerNetId === "2")!);
		expect(bouncer.removedNetworks.get("2")?.uuid).to.equal(oldUuid);

		// Back in its place in the list, not at the end
		list([
			["1", "name=Libera"],
			["2", "name=OFTC"],
			["3", "name=Ergo"],
		]);
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1", "3"]);
		expect(client.attachBouncerNetwork("b-auto", "2")).to.equal(null);
		expect(client.networks.map((n) => n.bouncerNetId)).to.deep.equal(["1", "2", "3"]);
		client.removeNetwork(client.networks.find((n) => n.bouncerNetId === "2")!);

		// A uuid another network now holds is not reused
		client.networks[0].uuid = oldUuid;
		expect(client.attachBouncerNetwork("b-auto", "2")).to.equal(null);
		expect(client.networks.find((n) => n.bouncerNetId === "2")!.uuid).to.not.equal(oldUuid);

		// Deleted on the bouncer: forgotten
		client.removeNetwork(client.networks.find((n) => n.bouncerNetId === "2")!);
		expect(bouncer.removedNetworks.has("2")).to.equal(true);
		irc.emit("unknown command", {
			command: "BOUNCER",
			params: ["NETWORK", "2", "*"],
		});
		expect(bouncer.removedNetworks.has("2")).to.equal(false);

		bouncer.destroy();
	});

	it("takes over a hand-made soju network instead of duplicating it", function () {
		const {client} = createTestClient();
		const handMade = client.networkFromConfig({
			name: "My Libera",
			host: "soju.example",
			port: 6697,
			tls: true,
			nick: "alice",
			sasl: "plain",
			saslAccount: "alice/libera@phone",
			saslPassword: "secret",
		});
		handMade.highlights = "important";
		client.networks.push(handMade);
		const other = client.networkFromConfig({
			name: "Someone else",
			host: "soju.example",
			port: 6697,
			nick: "bob",
			username: "bob/libera",
			password: "bob/libera:pw",
		});
		client.networks.push(other);

		const bouncer = new Bouncer({
			uuid: "b-adopt",
			host: "soju.example",
			port: 6697,
			username: "alice",
			password: "secret",
		});
		client.bouncers.push(bouncer);
		const connectStub = sinon.stub(client, "connectToNetwork").callsFake((args) => {
			const net = client.networkFromConfig(args);
			client.networks.push(net);
		});
		const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
		bouncer.connect(client, () => irc as unknown as IRCClient);
		irc.emit("registered");
		irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
			id: "1",
			type: BOUNCER_NETWORKS_CAP,
			commands: [
				{command: "BOUNCER", params: ["NETWORK", "7", "name=Libera;host=irc.libera.chat"]},
			],
		});

		expect(connectStub.called).to.equal(false);
		expect(client.networks).to.have.lengthOf(2);
		expect(handMade.bouncerUuid).to.equal("b-adopt");
		expect(handMade.bouncerNetId).to.equal("7");
		expect(handMade.saslAccount).to.equal("alice@thelounge");
		expect(handMade.highlights).to.equal("important");
		expect(other.bouncerUuid).to.equal(undefined);

		bouncer.destroy();
	});

	it("matches trackers from config.js by the upstream host it lists", function () {
		const savedTrackers = Config.values.trackers;
		Config.values.trackers = {
			SP: {name: "Seedpool", network: "irc.seedpool.org"},
			ATH: {name: "Aither", network: "irc.aither.cc"},
		};

		try {
			const {client, emitted} = createTestClient();
			const saveSpy = sinon.spy();
			client.save = saveSpy as unknown as Client["save"];
			const handMade = client.networkFromConfig({
				name: "Aither",
				host: "bouncer.example",
				port: 6697,
				nick: "alice",
				username: "alice/aither",
				password: "alice/aither:secret",
			});
			client.networks.push(handMade);

			const bouncer = new Bouncer({
				uuid: "b-trackers",
				host: "bouncer.example",
				port: 6697,
				username: "alice",
				password: "secret",
			});
			client.bouncers.push(bouncer);
			sinon.stub(client, "connectToNetwork").callsFake((args) => {
				const net = client.networkFromConfig(args);
				net.getLobby().id = client.idChan++;
				client.networks.push(net);
			});
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			bouncer.connect(client, () => irc as unknown as IRCClient);
			irc.emit("registered");
			irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
				id: "1",
				type: BOUNCER_NETWORKS_CAP,
				commands: [
					{
						command: "BOUNCER",
						params: ["NETWORK", "1", "name=Seedpool;host=IRC.Seedpool.org"],
					},
					{
						command: "BOUNCER",
						params: ["NETWORK", "2", "name=aither;host=irc.aither.cc"],
					},
				],
			});

			const seedpool = client.networks.find((n) => n.bouncerNetId === "1")!;
			const trackerIds = (n: Network) => n.getTrackerInfo().trackers?.map((t) => t.id);

			// A new child and an adopted hand-made one both know their upstream
			expect(seedpool.bouncerUpstreamHost).to.equal("irc.seedpool.org");
			expect(trackerIds(seedpool)).to.deep.equal(["SP"]);
			expect(handMade.bouncerNetId).to.equal("2");
			expect(handMade.bouncerUpstreamHost).to.equal("irc.aither.cc");
			expect(trackerIds(handMade)).to.deep.equal(["ATH"]);
			expect(seedpool.export().bouncerUpstreamHost).to.equal("irc.seedpool.org");

			// The user's own trackers stay keyed on the bouncer
			const key = seedpool.getTrackerInfo().trackerKey;

			// A live update moving the network refreshes the client and saves
			const trackerEvents = () =>
				emitted.filter(
					(e) =>
						e.event === "network:trackers" &&
						(e.data as {network: string}).network === seedpool.uuid
				);
			const beforeMove = trackerEvents().length;
			saveSpy.resetHistory();
			irc.emit("unknown command", {
				command: "BOUNCER",
				params: ["NETWORK", "1", "host=irc.aither.cc"],
			});
			expect(seedpool.bouncerUpstreamHost).to.equal("irc.aither.cc");
			expect(trackerIds(seedpool)).to.deep.equal(["ATH"]);
			expect(seedpool.getTrackerInfo().trackerKey).to.equal(key);
			expect(trackerEvents()).to.have.lengthOf(beforeMove + 1);
			expect(saveSpy.called).to.equal(true);

			// Updates that leave the host alone send nothing
			irc.emit("unknown command", {
				command: "BOUNCER",
				params: ["NETWORK", "1", "state=connected"],
			});
			irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
				id: "2",
				type: BOUNCER_NETWORKS_CAP,
				commands: [
					{
						command: "BOUNCER",
						params: ["NETWORK", "1", "name=Seedpool;host=irc.aither.cc"],
					},
					{
						command: "BOUNCER",
						params: ["NETWORK", "2", "name=aither;host=irc.aither.cc"],
					},
				],
			});
			expect(trackerEvents()).to.have.lengthOf(beforeMove + 1);

			// A reconnect listing a new host updates the existing child too
			irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
				id: "3",
				type: BOUNCER_NETWORKS_CAP,
				commands: [
					{
						command: "BOUNCER",
						params: ["NETWORK", "1", "name=Seedpool;host=irc.seedpool.org"],
					},
					{
						command: "BOUNCER",
						params: ["NETWORK", "2", "name=aither;host=irc.aither.cc"],
					},
				],
			});
			expect(trackerIds(seedpool)).to.deep.equal(["SP"]);
			expect(trackerEvents()).to.have.lengthOf(beforeMove + 2);

			bouncer.destroy();
		} finally {
			Config.values.trackers = savedTrackers;
		}
	});

	it("keeps retrying, slowly, after the bouncer rejects the login", function () {
		const clock = useFakeTimers();
		const {client} = createTestClient();
		const bouncer = new Bouncer({
			uuid: "b-auth",
			host: "soju.example",
			username: "alice",
			password: "wrong",
		});
		client.bouncers.push(bouncer);
		const ircs: ReturnType<typeof createFakeControlIrc>["irc"][] = [];

		const factory = () => {
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			ircs.push(irc);
			return irc as unknown as IRCClient;
		};

		bouncer.connect(client, factory);
		const connectSpy = sinon.stub(bouncer, "connect").callsFake(() => {});

		ircs[0].emit("sasl failed", {message: "Invalid credentials"});
		ircs[0].emit("socket close");
		expect(bouncer.status).to.equal("error");
		expect(bouncer.error).to.include("Invalid credentials");

		clock.tick(59_000);
		expect(connectSpy.called).to.equal(false);
		clock.tick(5_000);
		expect(connectSpy.calledOnce).to.equal(true);

		bouncer.destroy();
		clock.restore();
	});

	describe("editing a network on the bouncer", function () {
		function setup() {
			const {client, emitted} = createTestClient();
			const bouncer = new Bouncer({
				uuid: "b-edit",
				name: "My Soju",
				host: "soju.example",
				username: "alice",
				password: "pw",
			});
			client.bouncers.push(bouncer);
			sinon.stub(client, "connectToNetwork").callsFake((args) => {
				const net = client.networkFromConfig(args);
				net.getLobby().id = client.idChan++;
				client.networks.push(net);
			});

			const {irc, raw} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			bouncer.connect(client, () => irc as unknown as IRCClient);
			irc.emit("registered");
			irc.connected = true;
			irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
				id: "1",
				type: BOUNCER_NETWORKS_CAP,
				commands: [
					{
						command: "BOUNCER",
						params: [
							"NETWORK",
							"7",
							"name=Libera;host=irc.libera.chat;port=6697;tls=1;nickname=alice;username=al;realname=Alice",
						],
					},
					{command: "BOUNCER", params: ["NETWORK", "8", "name=OFTC;host=irc.oftc.net"]},
				],
			});
			raw.length = 0;
			emitted.length = 0;

			return {client, emitted, bouncer, irc, raw};
		}

		function errors(emitted: Array<{event: string; data: unknown}>) {
			return emitted
				.filter((e) => e.event === "bouncer:error")
				.map((e) => e.data as {uuid?: string; netId?: string; message: string});
		}

		it("lists each network's current details for the form, without the password", function () {
			const {client, bouncer} = setup();
			const libera = bouncer
				.getFilteredClone(client)
				.discoveredNetworks.find((n) => n.netId === "7");

			expect(libera).to.deep.include({
				name: "Libera",
				host: "irc.libera.chat",
				port: 6697,
				tls: true,
				nick: "alice",
				username: "al",
				realname: "Alice",
			});
			expect(libera).to.not.have.property("pass");
			bouncer.destroy();
		});

		it("sends only the changed attributes and keeps the network's uuid and place", function () {
			const {client, emitted, bouncer, irc, raw} = setup();
			const uuidsBefore = client.networks.map((n) => n.uuid);

			expect(
				bouncer.changeUpstreamNetwork(client, {
					netId: "7",
					name: "Libera Chat",
					host: "irc.libera.chat",
					port: "6697",
					tls: true,
					nick: "alice2",
					username: "",
					realname: "Alice",
					password: "hunter2",
				})
			).to.equal(null);
			expect(raw).to.deep.equal([
				[
					"BOUNCER",
					"CHANGENETWORK",
					"7",
					"name=Libera\\sChat;nickname=alice2;username;pass=hunter2",
				],
			]);

			// soju sends the whole network, leaving out what was cleared, then confirms
			irc.emit("unknown command", {
				command: "BOUNCER",
				params: [
					"NETWORK",
					"7",
					"name=Libera\\sChat;host=irc.libera.chat;port=6697;tls=1;nickname=alice2;realname=Alice",
				],
			});
			irc.emit("unknown command", {command: "BOUNCER", params: ["CHANGENETWORK", "7"]});

			expect(client.networks.map((n) => n.uuid)).to.deep.equal(uuidsBefore);
			expect(client.networks[0].name).to.equal("Libera Chat");
			expect(
				emitted.some(
					(e) =>
						e.event === "bouncer:network-changed" &&
						(e.data as {netId: string}).netId === "7"
				)
			).to.equal(true);

			const libera = bouncer
				.getFilteredClone(client)
				.discoveredNetworks.find((n) => n.netId === "7");
			expect(libera?.nick).to.equal("alice2");
			expect(libera?.username).to.equal(undefined);
			expect(errors(emitted)).to.deep.equal([]);
			bouncer.destroy();
		});

		it("says so when the connection drops before the answer", function () {
			const {client, emitted, bouncer} = setup();

			expect(bouncer.changeUpstreamNetwork(client, {netId: "7", nick: "alice2"})).to.equal(
				null
			);
			const {irc: next} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			bouncer.connect(client, () => next as unknown as IRCClient);

			expect(errors(emitted)).to.have.length(1);
			expect(errors(emitted)[0]).to.include({uuid: bouncer.uuid, netId: "7"});
			bouncer.destroy();
		});

		it("confirms at once when nothing changed", function () {
			const {client, emitted, bouncer, raw} = setup();

			expect(bouncer.changeUpstreamNetwork(client, {netId: "8", name: "OFTC"})).to.equal(
				null
			);
			expect(raw).to.deep.equal([]);
			expect(emitted.map((e) => e.event)).to.include("bouncer:network-changed");
			bouncer.destroy();
		});

		it("rejects bad input before sending anything", function () {
			const {client, bouncer, raw} = setup();

			expect(bouncer.changeUpstreamNetwork(client, {netId: "7", name: " "})).to.equal(
				"You must specify a network name."
			);
			expect(bouncer.changeUpstreamNetwork(client, {netId: "7", port: "70000"})).to.equal(
				"Port must be between 1 and 65535."
			);
			expect(bouncer.changeUpstreamNetwork(client, {netId: "99", name: "x"})).to.equal(
				"Network not found on bouncer."
			);
			expect(raw).to.deep.equal([]);
			bouncer.destroy();
		});

		it("shows FAIL BOUNCER replies readably, for the network they belong to", function () {
			const {client, emitted, bouncer, irc} = setup();

			bouncer.changeUpstreamNetwork(client, {netId: "7", realname: "A"});
			bouncer.changeUpstreamNetwork(client, {netId: "8", port: "6698"});
			bouncer.changeUpstreamNetwork(client, {netId: "8", name: "Other"});

			irc.emit("standard reply", {
				type: "FAIL",
				command: "BOUNCER",
				code: "INVALID_ATTRIBUTE",
				context: ["CHANGENETWORK", "7", "realname"],
				description: "Invalid attribute value",
			});
			irc.emit("standard reply", {
				type: "FAIL",
				command: "BOUNCER",
				code: "UNKNOWN_ERROR",
				context: ["CHANGENETWORK"],
				description: "Failed to update network: failed to parse upstream server URL",
			});

			expect(errors(emitted)).to.deep.equal([
				{uuid: "b-edit", netId: "7", message: "My Soju rejected the real name."},
				{
					uuid: "b-edit",
					netId: "8",
					message: "My Soju: Failed to parse upstream server URL",
				},
			]);

			emitted.length = 0;
			irc.emit("standard reply", {
				type: "FAIL",
				command: "BOUNCER",
				code: "UNKNOWN_ERROR",
				context: ["CHANGENETWORK"],
				description: "Failed to update network: a network with the name already exists",
			});
			expect(errors(emitted)).to.deep.equal([
				{
					uuid: "b-edit",
					netId: "8",
					message: "My Soju: A network with the name already exists",
				},
			]);
			bouncer.destroy();
		});

		it("matches a FAIL reply to its network after an earlier change timed out", function () {
			const clock = useFakeTimers();

			try {
				const {client, emitted, bouncer, irc} = setup();

				bouncer.changeUpstreamNetwork(client, {netId: "7", realname: "A"});
				clock.tick(60 * 1000);
				emitted.length = 0;
				bouncer.changeUpstreamNetwork(client, {netId: "8", name: "Other"});

				// 7's reply, too late
				irc.emit("standard reply", {
					type: "FAIL",
					command: "BOUNCER",
					code: "INVALID_ATTRIBUTE",
					context: ["CHANGENETWORK", "7", "realname"],
					description: "Invalid attribute value",
				});
				expect(errors(emitted)).to.deep.equal([]);

				irc.emit("unknown command", {command: "BOUNCER", params: ["CHANGENETWORK", "8"]});
				expect(emitted.map((e) => e.event)).to.include("bouncer:network-changed");
				bouncer.destroy();
			} finally {
				clock.restore();
			}
		});

		it("names the setting a FAIL reply is about", function () {
			const say = (code: string, context: string[]) =>
				describeChangeNetworkFailure("Soju", code, context, "ignored");

			expect(say("UNKNOWN_ATTRIBUTE", ["CHANGENETWORK", "foo"])).to.equal(
				"Soju can't change the foo setting."
			);
			expect(say("READ_ONLY_ATTRIBUTE", ["CHANGENETWORK", "3", "nickname"])).to.equal(
				"Soju can't change the nick."
			);
			expect(say("INVALID_NETID", ["CHANGENETWORK", "3"])).to.equal(
				"Soju no longer has this network."
			);
			expect(describeChangeNetworkFailure("Soju", "UNKNOWN_ERROR", [], "")).to.equal(
				"Soju couldn't change the network."
			);
		});

		it("says so when the bouncer never answers", function () {
			const clock = useFakeTimers();

			try {
				const {client, emitted, bouncer} = setup();
				bouncer.changeUpstreamNetwork(client, {netId: "7", realname: "A"});
				clock.tick(21_000);
				expect(errors(emitted)).to.deep.equal([
					{uuid: "b-edit", netId: "7", message: "My Soju didn't answer. Try again."},
				]);
				bouncer.destroy();
			} finally {
				clock.restore();
			}
		});

		it("refuses while the bouncer is not connected", function () {
			const {client, bouncer, irc} = setup();
			irc.connected = false;

			expect(bouncer.changeUpstreamNetwork(client, {netId: "7", name: "x"})).to.equal(
				"Bouncer is not connected."
			);
			bouncer.destroy();
		});
	});

	describe("connection test", function () {
		const probe = () =>
			new Bouncer({host: "soju.example", port: 6697, username: "alice", password: "pw"});
		const statuses = (result: BouncerTestResult) =>
			result.steps.map((step) => `${step.id}:${step.status}`);

		it("reports each step as it goes, then the networks, and hangs up", async function () {
			const {irc, raw} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			const progress: string[][] = [];
			const result = probe().test(
				() => irc as unknown as IRCClient,
				15000,
				(p) => progress.push(statuses(p))
			);

			irc.emit("socket connected");
			irc.emit("registered");
			expect(raw).to.deep.include(["BOUNCER", "LISTNETWORKS"]);
			irc.emit(`batch end ${BOUNCER_NETWORKS_CAP}`, {
				commands: [
					{command: "BOUNCER", params: ["NETWORK", "2", "name=oftc;host=irc.oftc.net"]},
					{
						command: "BOUNCER",
						params: [
							"NETWORK",
							"1",
							"name=Libera;host=irc.libera.chat;state=connected",
						],
					},
					{command: "BOUNCER", params: ["NETWORK", "3", "*"]},
				],
			});

			const final = await result;
			expect(progress[0]).to.deep.equal([
				"connect:running",
				"signin:pending",
				"networks:pending",
			]);
			expect(progress[1]).to.deep.equal(["connect:ok", "signin:running", "networks:pending"]);
			expect(final.done).to.equal(true);
			expect(final.ok).to.equal(true);
			expect(final.message).to.equal("Signed in. 2 networks.");
			expect(statuses(final)).to.deep.equal(["connect:ok", "signin:ok", "networks:ok"]);
			expect(final.steps.map((s) => s.detail)).to.deep.equal([
				"Connected with TLS",
				"alice with SASL",
				"2 networks",
			]);
			expect(final.networks).to.deep.equal([
				{name: "Libera", host: "irc.libera.chat", state: "connected"},
				{name: "oftc", host: "irc.oftc.net", state: undefined},
			]);
			expect(irc.isEnded()).to.equal(true);
		});

		it("marks the step that failed and skips the rest", async function () {
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			const result = probe().test(() => irc as unknown as IRCClient);

			irc.emit("socket connected");
			irc.emit("sasl failed", {reason: "fail", message: "Invalid credentials"});
			irc.emit("socket close");

			const final = await result;
			expect(final.ok).to.equal(false);
			expect(final.message).to.equal("SASL sign-in failed: Invalid credentials");
			expect(statuses(final)).to.deep.equal([
				"connect:ok",
				"signin:fail",
				"networks:skipped",
			]);
			expect(final.steps[1].detail).to.equal("Invalid credentials (SASL)");
		});

		it("reports a server without bouncer-networks, even when the nick is taken", async function () {
			const {irc, raw} = createFakeControlIrc([]);
			const result = probe().test(() => irc as unknown as IRCClient);

			irc.emit("socket connected");
			irc.emit("nick in use", {nick: "alice"});
			expect(raw[0][0]).to.equal("NICK");
			expect(raw[0][1]).to.match(/^alice_\d+$/);
			irc.emit("registered");

			const final = await result;
			expect(final.ok).to.equal(false);
			expect(final.message).to.include(BOUNCER_NETWORKS_CAP);
			expect(statuses(final)).to.deep.equal(["connect:ok", "signin:ok", "networks:fail"]);
		});

		it("explains why the connection failed", async function () {
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			const result = probe().test(() => irc as unknown as IRCClient);

			irc.emit(
				"socket close",
				Object.assign(new Error("connect ECONNREFUSED"), {code: "ECONNREFUSED"})
			);

			const final = await result;
			expect(final.message).to.equal("soju.example:6697 refused the connection.");
			expect(statuses(final)).to.deep.equal([
				"connect:fail",
				"signin:skipped",
				"networks:skipped",
			]);
		});

		it("gives up when the bouncer never answers", async function () {
			const clock = useFakeTimers();
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			const result = probe().test(() => irc as unknown as IRCClient, 1000);

			clock.tick(1000);
			const final = await result;
			expect(final.message).to.equal("No answer from soju.example:6697 within 1 s.");
			expect(irc.isEnded()).to.equal(true);
			clock.restore();
		});

		it("uses the saved password when editing leaves it blank", async function () {
			const {client} = createTestClient();
			client.bouncers.push(
				new Bouncer({
					uuid: "b1",
					host: "soju.example",
					username: "alice",
					password: "saved",
				})
			);
			const passwords: string[] = [];
			sinon.stub(Bouncer.prototype, "test").callsFake(function (this: Bouncer) {
				passwords.push(this.password);
				return Promise.resolve({done: true, ok: true, message: "", steps: []});
			});

			await client.testBouncer({uuid: "b1", host: "soju.example", username: "alice"});
			await client.testBouncer({host: "soju.example", username: "alice", password: "new"});
			const missing = await client.testBouncer({host: "soju.example", username: "alice"});

			expect(passwords).to.deep.equal(["saved", "new"]);
			expect(missing).to.deep.equal({
				done: true,
				ok: false,
				message: "You must specify a bouncer password.",
				steps: [],
			});
		});

		it("never sends the saved password to a different address", async function () {
			const {client} = createTestClient();
			client.bouncers.push(
				new Bouncer({
					uuid: "b1",
					host: "soju.example",
					port: 6697,
					tls: true,
					username: "alice",
					password: "saved",
				})
			);
			const passwords: string[] = [];
			sinon.stub(Bouncer.prototype, "test").callsFake(function (this: Bouncer) {
				passwords.push(this.password);
				return Promise.resolve({done: true, ok: true, message: "", steps: []});
			});
			const base = {uuid: "b1", username: "alice"};

			const results = [
				await client.testBouncer({...base, host: "evil.example", port: 6697, tls: true}),
				await client.testBouncer({...base, host: "soju.example", port: 6667, tls: true}),
				await client.testBouncer({...base, host: "soju.example", port: 6697, tls: false}),
				await client.testBouncer({
					...base,
					host: "soju.example",
					port: 6697,
					tls: true,
					rejectUnauthorized: false,
				}),
			];

			for (const result of results) {
				expect(result.ok).to.equal(false);
				expect(result.message).to.equal("Enter the password again for the new address.");
			}

			expect(passwords).to.deep.equal([]);

			await client.testBouncer({...base, host: "SOJU.example", port: 6697, tls: true});
			await client.testBouncer({
				...base,
				host: "evil.example",
				port: 6697,
				tls: true,
				password: "typed",
			});
			expect(passwords).to.deep.equal(["saved", "typed"]);
		});

		it("cancels a running test when another one starts", async function () {
			const {client} = createTestClient();
			const signals: AbortSignal[] = [];
			sinon
				.stub(Bouncer.prototype, "test")
				.callsFake((_factory, _timeout, _progress, signal?: AbortSignal) => {
					signals.push(signal as AbortSignal);
					return new Promise((resolve) => {
						signal?.addEventListener("abort", () =>
							resolve({done: true, ok: false, message: "Test cancelled.", steps: []})
						);
					});
				});
			const form = {host: "soju.example", username: "alice", password: "pw"};

			const first = client.testBouncer(form);
			void client.testBouncer(form);
			await Promise.resolve();

			expect(signals).to.have.length(2);
			expect((await first).message).to.equal("Test cancelled.");
			expect(signals[0].aborted).to.equal(true);
			expect(signals[1].aborted).to.equal(false);
		});

		it("drops the socket at once when the test ends before sign-in", async function () {
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			const result = probe().test(() => irc as unknown as IRCClient);

			irc.emit("socket connected");
			irc.emit("irc error", {error: "password_mismatch"});
			await result;

			expect(irc.isDisposed()).to.equal(true);
			expect(irc.listenerCount("socket close")).to.equal(0);
		});

		it("drops the socket shortly after QUIT once signed in", async function () {
			const clock = useFakeTimers();
			const {irc, raw} = createFakeControlIrc([]);
			const result = probe().test(() => irc as unknown as IRCClient);

			irc.emit("socket connected");
			irc.emit("registered");
			await result;

			expect(raw).to.deep.include(["QUIT"]);
			expect(irc.isDisposed()).to.equal(false);
			clock.tick(TEST_QUIT_GRACE_MS);
			expect(irc.isDisposed()).to.equal(true);
			expect(irc.listenerCount("registered")).to.equal(0);
			clock.restore();
		});

		it("stops when cancelled", async function () {
			const {irc} = createFakeControlIrc([BOUNCER_NETWORKS_CAP]);
			const controller = new AbortController();
			const result = probe().test(
				() => irc as unknown as IRCClient,
				15000,
				undefined,
				controller.signal
			);

			irc.emit("socket connected");
			controller.abort();

			const final = await result;
			expect(final.message).to.equal("Test cancelled.");
			expect(irc.isDisposed()).to.equal(true);
		});
		it("closes a real socket to a host that never answers", async function () {
			const server = nodeNet.createServer({allowHalfOpen: true}, (s) => s.resume());
			await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
			const {port} = server.address() as nodeNet.AddressInfo;
			const sockets: nodeNet.Socket[] = [];
			const connect = nodeNet.connect.bind(nodeNet);
			sinon
				.stub(nodeNet, "connect")
				.callsFake((...args: Parameters<typeof nodeNet.connect>) => {
					const socket = connect(...args);
					sockets.push(socket);
					return socket;
				});

			try {
				const final = await new Bouncer({
					host: "127.0.0.1",
					port,
					tls: false,
					username: "alice",
					password: "pw",
				}).test(undefined, 300);

				expect(final.message).to.include("No answer");
				expect(sockets).to.have.length(1);
				expect(sockets[0].destroyed).to.equal(true);
			} finally {
				server.close();
			}
		});
	});

	describe("editing the bouncer's address", function () {
		const setup = () => {
			const {client} = createTestClient();
			const bouncer = new Bouncer({
				uuid: "b1",
				host: "soju.example",
				port: 6697,
				tls: true,
				username: "alice",
				password: "saved",
			});
			client.bouncers.push(bouncer);
			sinon.stub(Bouncer.prototype, "connect");
			return {client, bouncer};
		};

		it("asks for the password again when the address changes", function () {
			const {client, bouncer} = setup();

			expect(client.editBouncer({uuid: "b1", host: "evil.example"})).to.equal(
				"Enter the password again for the new address."
			);
			expect(client.editBouncer({uuid: "b1", tls: false})).to.equal(
				"Enter the password again for the new address."
			);
			expect(bouncer.host).to.equal("soju.example");
			expect(bouncer.tls).to.equal(true);

			expect(
				client.editBouncer({uuid: "b1", host: "other.example", password: "typed"})
			).to.equal(null);
			expect(bouncer.host).to.equal("other.example");
			expect(bouncer.password).to.equal("typed");
		});

		it("keeps the saved password when the address stays", function () {
			const {client, bouncer} = setup();

			expect(
				client.editBouncer({uuid: "b1", host: "Soju.Example", port: 6697, name: "Home"})
			).to.equal(null);
			expect(bouncer.name).to.equal("Home");
			expect(bouncer.password).to.equal("saved");
		});
	});
});

import {expect} from "vitest";
import Network, {NetworkConfig} from "../server/models/network.js";
import {ChanType} from "../shared/types/chan.js";
import ClientManager from "../server/clientManager.js";
import Client from "../server/client.js";
import Chan from "../server/models/chan.js";
import Msg from "../server/models/msg.js";
import log from "../server/log.js";
import Config from "../server/config.js";

import fs from "fs";
import os from "node:os";
import path from "node:path";
import sinon from "sinon";

describe("Client", function () {
	const commonNetworkConfig: NetworkConfig = {
		uuid: "67363f03-d903-498b-8e52-031ebb912791",
		awayMessage: "",
		name: "Super Nice Network",
		nick: "thelounge0001",
		host: "example.org",
		port: 6667,
		tls: false,
		userDisconnected: false,
		rejectUnauthorized: true,
		password: "",
		username: "thelounge",
		realname: "thelounge26",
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
	};
	let logWarnStub: sinon.SinonStub<string[], void>;

	beforeAll(function () {
		logWarnStub = sinon.stub(log, "warn");
	});

	afterAll(function () {
		logWarnStub.restore();
	});

	it("skips repeated saves and persists a revert to the original settings", function () {
		const manager = new ClientManager();
		const client = new Client(manager, "save-test", {
			log: false,
			password: "foo",
			sessions: {},
			clientSettings: {},
			networks: [],
		});
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-save-"));
		const userPath = path.join(directory, "user.json");
		const getUserPath = sinon.stub(Config, "getUserConfigPath").returns(userPath);

		try {
			expect(manager.saveUser(client)).to.equal(true);
			const initial = fs.readFileSync(userPath, "utf8");
			client.config.clientSettings.theme = "morning";
			expect(manager.saveUser(client)).to.equal(true);
			const callback = sinon.spy();
			manager.saveUser(client, callback);
			sinon.assert.calledOnceWithExactly(callback);
			expect(manager.saveUser(client)).to.equal(undefined);

			delete client.config.clientSettings.theme;
			expect(manager.saveUser(client)).to.equal(true);
			expect(fs.readFileSync(userPath, "utf8")).to.equal(initial);

			// An external password reset also changes what is on disk.
			manager.clients.push(client);
			client.config.password = "external password";
			fs.writeFileSync(userPath, manager.getDataToSave(client).newUser);
			client.config.password = "foo";
			manager.loadUser(client.name);
			expect(client.config.password).to.equal("external password");
			client.config.password = "foo";
			expect(manager.saveUser(client)).to.equal(true);
			expect(fs.readFileSync(userPath, "utf8")).to.equal(initial);
		} finally {
			getUserPath.restore();
			fs.rmSync(directory, {recursive: true, force: true});
		}
	});

	it("should parse channel configuration", function () {
		const manager = new ClientManager();
		const networkConfig: NetworkConfig = {
			...commonNetworkConfig,
			channels: [{name: "AAAA!", type: "query"}, {name: "#thelounge"}, {name: "&foobar"}],
		};
		const client = new Client(manager, "test", {
			log: false,
			password: "foo",
			sessions: {},
			clientSettings: {},
			networks: [networkConfig],
		});

		// The client would normally do it as part of client.connect();
		// but this avoids the need to mock the irc-framework connection
		const network = client.networkFromConfig(networkConfig);

		sinon.assert.notCalled(logWarnStub);

		expect(network.channels[0].name).to.equal("Super Nice Network");
		expect(network.channels[0].type).to.equal(ChanType.LOBBY);
		expect(network.channels[1].name).to.equal("AAAA!");
		expect(network.channels[1].type).to.equal(ChanType.QUERY);
		expect(network.channels[2].name).to.equal("#thelounge");
		expect(network.channels[2].type).to.equal(ChanType.CHANNEL);
		expect(network.channels[3].name).to.equal("&foobar");
		expect(network.channels[3].type).to.equal(ChanType.CHANNEL);
	});

	it("drops channel names, keys and lists of the wrong type", function () {
		const client = new Client(new ClientManager(), "test", {
			log: false,
			password: "foo",
			sessions: {},
			clientSettings: {},
			networks: [],
		});
		const network = client.networkFromConfig({
			...commonNetworkConfig,
			channels: [{name: 5}, {name: ["#a"]}, {name: "#ok", key: 7}],
			commands: ["/msg a b", 5],
			ignoreList: [null, {nick: 1}, {nick: "a", ident: "*", hostname: "*", when: 1}],
		} as unknown as NetworkConfig);
		logWarnStub.resetHistory();

		expect(network.channels.slice(1).map(({name, key}) => [name, key])).to.deep.equal([
			["#ok", ""],
		]);
		expect(network.commands).to.deep.equal(["/msg a b"]);
		expect(network.ignoreList.map((entry) => entry.nick)).to.deep.equal(["a"]);
	});

	it("should ignore invalid channel types", function () {
		const manager = new ClientManager();
		const networkConfig: NetworkConfig = {
			...commonNetworkConfig,
			channels: [
				{name: "AAAA!", type: "query"},
				{name: "#thelounge", type: "wrongtype"},
				{name: "&foobar"},
			],
		};
		const client = new Client(manager, "test", {
			log: false,
			password: "foo",
			sessions: {},
			clientSettings: {},
			networks: [networkConfig],
		});

		// The client would normally do it as part of client.connect();
		// but this avoids the need to mock the irc-framework connection
		const network = client.networkFromConfig(networkConfig);

		sinon.assert.calledOnce(logWarnStub);

		expect(network.channels[0].name).to.equal("Super Nice Network");
		expect(network.channels[0].type).to.equal(ChanType.LOBBY);
		expect(network.channels[1].name).to.equal("AAAA!");
		expect(network.channels[1].type).to.equal(ChanType.QUERY);
		expect(network.channels[2].name).to.equal("&foobar");
		expect(network.channels[2].type).to.equal(ChanType.CHANNEL);
	});

	it("persists a history clear and uses it for ZNC playback after loading the user again", async function () {
		const manager = new ClientManager();
		const saveUser = sinon.stub(manager, "saveUser");
		const client = new Client(manager, "test", {
			log: false,
			password: "foo",
			sessions: {},
			clientSettings: {},
			networks: [],
		});
		const network = client.networkFromConfig(commonNetworkConfig);
		const channel = new Chan({name: "#History"});
		const timestamp = sinon.stub(Date, "now").returns(1700000000500);
		sinon.stub(client, "find").returns({network, chan: channel});
		sinon.stub(client, "emit");

		const wasPublic = Config.values.public;
		Config.values.public = false;

		try {
			client.clearHistory({target: channel.id});
			sinon.assert.calledOnce(saveUser);
			const saved = JSON.parse(manager.getDataToSave(client).newUser);
			const reloaded = new Client(manager, "test", saved);
			const restoredNetwork = reloaded.networkFromConfig(commonNetworkConfig);
			const raw = sinon.stub();
			restoredNetwork.irc = {
				connected: true,
				network: {cap: {isEnabled: () => true}},
				raw,
			} as unknown as typeof restoredNetwork.irc;

			await new Chan({name: "#history"}).requestPlayback(
				reloaded,
				restoredNetwork,
				1700000010000
			);

			sinon.assert.calledOnceWithExactly(
				raw,
				"ZNC",
				"*playback",
				"PLAY",
				"#history",
				"1700000000"
			);
		} finally {
			Config.values.public = wasPublic;
			timestamp.restore();
		}
	});

	describe("renamed settings", function () {
		let wasPublic: boolean;

		beforeEach(function () {
			// Users are only saved outside public mode
			wasPublic = Config.values.public;
			Config.values.public = false;
		});

		afterEach(function () {
			Config.values.public = wasPublic;
		});

		it("should move settings saved under their old names and write the user file", function () {
			const manager = new ClientManager();
			const writeFile = sinon.stub(fs, "writeFileSync");
			const rename = sinon.stub(fs, "renameSync");
			const client = new Client(manager, "test", {
				log: false,
				password: "foo",
				sessions: {},
				clientSettings: {jumptoEabled: false, filterdmsEnabled: false, coloredNicks: false},
				networks: [],
			});

			expect(client.config.clientSettings).to.deep.equal({
				jumpToEnabled: false,
				filterDmsEnabled: false,
				coloredNicks: false,
				searchEnabled: false,
			});

			// What happens when the user is loaded at startup: the networks are
			// set up and the hash of the loaded data is taken
			client.connect();
			client.save.flush();

			try {
				sinon.assert.calledOnce(writeFile);
				sinon.assert.calledOnce(rename);
				const written = JSON.parse(writeFile.firstCall.args[1] as string);
				expect(written.clientSettings).to.include({
					jumpToEnabled: false,
					filterDmsEnabled: false,
				});
				expect(written.clientSettings).to.not.have.property("jumptoEabled");
				expect(written.clientSettings).to.not.have.property("filterdmsEnabled");
			} finally {
				writeFile.restore();
				rename.restore();
			}
		});

		it("should not save the user when no setting was renamed", function () {
			const manager = new ClientManager();
			const saveUser = sinon.stub(manager, "saveUser");
			const client = new Client(manager, "test", {
				log: false,
				password: "foo",
				sessions: {},
				clientSettings: {jumpToEnabled: false},
				networks: [],
			});

			client.connect();
			client.save.flush();
			sinon.assert.notCalled(saveUser);
		});
	});
});

describe("Client#getReplyParent", function () {
	const parentMsg = (text: string) =>
		new Msg({id: 7, time: new Date(1800000000000), text, from: {nick: "bob"} as Msg["from"]});

	const fakeClient = (inMemory: Msg | undefined, stored: Msg | null) => {
		const chan = {name: "#chan", findByMsgid: () => inMemory};
		const lookup = sinon.stub().resolves(stored);

		return {
			lookup,
			self: {
				find: (id: number) => (id === 1 ? {network: {uuid: "net"}, chan} : undefined),
				messageProvider: {isEnabled: true, getMessageByMsgid: lookup},
			} as unknown as Client,
		};
	};

	it("takes the parent from memory first", async function () {
		const {self, lookup} = fakeClient(parentMsg("\x02bold\x02 question"), null);

		expect(
			await Client.prototype.getReplyParent.call(self, {target: 1, msgid: "p"})
		).to.deep.equal({id: 7, time: 1800000000000, nick: "bob", text: "bold question"});
		expect(lookup.called).to.equal(false);
	});

	it("looks in storage when memory doesn't have it", async function () {
		const {self, lookup} = fakeClient(undefined, parentMsg("old question"));

		const parent = await Client.prototype.getReplyParent.call(self, {target: 1, msgid: "p"});
		expect(parent?.text).to.equal("old question");
		expect(lookup.args[0]).to.deep.equal(["net", "#chan", "p"]);
	});

	it("answers null for unknown parents and channels", async function () {
		const {self} = fakeClient(undefined, null);

		expect(await Client.prototype.getReplyParent.call(self, {target: 1, msgid: "p"})).to.equal(
			null
		);
		expect(await Client.prototype.getReplyParent.call(self, {target: 2, msgid: "p"})).to.equal(
			null
		);
	});
});

describe("Client#input", function () {
	// Sends what each line would, without a network
	const sendLines = (text: string, multiline = false) => {
		const sent: string[] = [];
		const fake = {
			find: () => ({network: {irc: {network: {cap: {isEnabled: () => multiline}}}}}),
			inputLine: (data: {text: string}) => sent.push(data.text),
		};
		Client.prototype.input.call(fake as unknown as Client, {target: 1, text});
		return sent;
	};

	it("keeps formatting on across the lines of a paste", function () {
		expect(sendLines("\x11one\n  two\nthree\x11")).toEqual([
			"\x11one\x0f",
			"\x11  two\x0f",
			"\x11three\x11",
		]);
	});

	it("leaves commands among the lines as typed", function () {
		expect(sendLines("\x02hi\n/me waves")).toEqual(["\x02hi\x0f", "/me waves"]);
	});

	it("leaves a command's lines alone", function () {
		expect(sendLines("/say \x11a\nb")).toEqual(["/say \x11a", "b"]);
	});

	it("hands a multiline message on whole", function () {
		expect(sendLines("\x11a\nb\x11", true)).toEqual(["\x11a\nb\x11"]);
	});

	it("takes the escape off a //line that formatting was put in front of", function () {
		expect(sendLines("\x11one\n//two")).toEqual(["\x11one\x0f", "\x11/two"]);
		expect(sendLines("one\n//two")).toEqual(["one", "//two"]);
	});
});

describe("Client sessions", function () {
	const session = {lastUse: 0, ip: "127.0.0.1", agent: "test"};

	function fakeSocket() {
		const events: string[] = [];

		return {
			events,
			emit: (event: string) => events.push(event),
			disconnect: () => events.push("disconnect"),
		};
	}

	function setup(name = "test") {
		const manager = new ClientManager();
		const client = new Client(manager, name, {
			log: false,
			password: "old-hash",
			sessions: {keep: {...session}, drop: {...session}},
			clientSettings: {},
			networks: [],
		});
		const sockets = {keepSocket: fakeSocket(), dropSocket: fakeSocket()};

		client.attachedClients = {
			keepSocket: {token: "keep", openChannel: 0},
			dropSocket: {token: "drop", openChannel: 0},
		};
		manager.sockets = {
			of: () => ({sockets: new Map(Object.entries(sockets))}),
		} as any;
		manager.clients.push(client);

		return {manager, client, sockets};
	}

	it("signs out attached clients whose session was removed", function () {
		const {client, sockets} = setup();

		client.replaceSessions({keep: {...session}});

		expect(Object.keys(client.config.sessions)).to.deep.equal(["keep"]);
		expect(sockets.keepSocket.events).to.be.empty;
		expect(sockets.dropSocket.events).to.deep.equal(["sign-out", "disconnect"]);
	});

	it("drops every session when the password is reset on disk", function () {
		const name = "reset-test-user";
		const {manager, client, sockets} = setup(name);
		const userPath = Config.getUserConfigPath(name);

		fs.mkdirSync(Config.getUsersPath(), {recursive: true});
		fs.writeFileSync(
			userPath,
			JSON.stringify({...client.config, password: "new-hash", sessions: {}})
		);

		try {
			manager.loadUser(name);
		} finally {
			fs.rmSync(userPath);
		}

		expect(client.config.password).to.equal("new-hash");
		expect(client.config.sessions).to.deep.equal({});
		expect(sockets.keepSocket.events).to.deep.equal(["sign-out", "disconnect"]);
		expect(sockets.dropSocket.events).to.deep.equal(["sign-out", "disconnect"]);
	});
});

describe("Client push subscriptions", function () {
	const keys = {p256dh: "p256dh", auth: "auth"};

	function createClient() {
		return new Client(new ClientManager(), "test", {
			log: false,
			password: "foo",
			sessions: {token: {pushSubscription: undefined}},
			clientSettings: {},
			networks: [],
		} as any);
	}

	it("stores a subscription with a public https endpoint", function () {
		const client = createClient();
		const session: any = {};
		const subscription = {endpoint: "https://push.example.com/abc", keys};

		expect(client.registerPushSubscription(session, subscription, true)).to.deep.equal(
			subscription
		);
		expect(session.pushSubscription).to.deep.equal(subscription);
	});

	it("rejects endpoints that are not public https", function () {
		const client = createClient();

		for (const endpoint of [
			"http://push.example.com/abc",
			"https://localhost/abc",
			"https://127.0.0.1/abc",
			"https://[::1]/abc",
		]) {
			const session: any = {pushSubscription: {endpoint: "https://old.example.com", keys}};

			expect(client.registerPushSubscription(session, {endpoint, keys}, true), endpoint).to.be
				.undefined;
			expect(session.pushSubscription, endpoint).to.be.undefined;
		}
	});

	it("ignores unregister for an unknown session token", function () {
		const client = createClient();

		expect(() => client.unregisterPushSubscription("nope")).to.not.throw();
		expect(() => client.unregisterPushSubscription(undefined as any)).to.not.throw();
	});
});

describe("Client channels and user lists", function () {
	function setup() {
		const client = new Client(new ClientManager(), "lists-test", {
			log: false,
			password: "foo",
			sessions: {},
			clientSettings: {},
			networks: [],
		});
		const network = new Network({
			host: "example.org",
			channels: [1, 2, 3].map((n) => client.createChannel({name: `#c${n}`})),
		});
		client.networks.push(network);
		sinon.stub(client, "save");

		return {client, network, emit: sinon.stub(client, "emit")};
	}

	it("sends a user list only to the browser that asked", function () {
		const {client, network, emit} = setup();
		const socket = {emit: sinon.stub()};

		client.names(socket, {target: network.channels[1].id});

		expect(socket.emit.calledOnce).to.equal(true);
		expect(socket.emit.firstCall.args).to.deep.equal([
			"names",
			{id: network.channels[1].id, users: []},
		]);
		expect(emit.called).to.equal(false);
	});

	it("puts a channel missing from the submitted order last", function () {
		const {client, network} = setup();
		const [lobby, one, two, three] = network.channels;

		client.sortChannels(network.uuid, [lobby.id, three.id, two.id]);

		expect(network.channels).to.deep.equal([lobby, three, two, one]);
	});

	it("forgets the mentions of a removed network", function () {
		const {client, network} = setup();
		sinon.stub(network, "quit");
		const mention = (chanId: number) => ({chanId}) as (typeof client.mentions)[number];
		client.mentions = [mention(network.channels[1].id), mention(99999)];

		client.removeNetwork(network);

		expect(client.mentions.map((m) => m.chanId)).to.deep.equal([99999]);
	});
});

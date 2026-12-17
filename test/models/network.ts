import {expect, assert} from "vitest";
import sinon from "sinon";
import Chan from "../../server/models/chan.js";
import {ChanType} from "../../shared/types/chan.js";
import Msg from "../../server/models/msg.js";
import User from "../../server/models/user.js";
import Network, {NetworkWithIrcFramework} from "../../server/models/network.js";
import Config from "../../server/config.js";
import STSPolicies from "../../server/plugins/sts";
import ClientCertificate from "../../server/plugins/clientCertificate.js";
import Client from "../../server/client.js";
import {MessageStorage} from "../../server/plugins/messageStorage/types.js";

// Minimal interface for test client that satisfies Network.validate() requirements
interface TestClient {
	idMsg?: number;
	emit?: (name: string, data?: unknown) => void;
	save?: () => void;
	messageStorage?: MessageStorage[];
}

describe("Network", function () {
	let stsPoliciesRefreshStub: sinon.SinonStub<unknown[], void>;

	beforeAll(function () {
		stsPoliciesRefreshStub = sinon.stub(STSPolicies, "refresh");
	});

	afterAll(function () {
		stsPoliciesRefreshStub.restore();
	});

	describe("Network(attr)", function () {
		it("should generate uuid (v4) for each network", function () {
			const network1 = new Network();
			const network2 = new Network();

			expect(network1.uuid).to.have.lengthOf(36);
			expect(network2.uuid).to.have.lengthOf(36);
			expect(network1.uuid).to.not.equal(network2.uuid);
		});

		it("should keep the lobby at the top", function () {
			const network = new Network({
				name: "Super Nice Network",
				channels: [
					new Chan({name: "AAAA!", type: ChanType.QUERY}),
					new Chan({name: "#thelounge"}),
					new Chan({name: "&foobar"}),
				],
			});
			network.channels.push(new Chan({name: "#swag"}));

			expect(network.channels[0].name).to.equal("Super Nice Network");
			expect(network.channels[0].type).to.equal(ChanType.LOBBY);
		});

		it("should maintain channel reference", function () {
			const chan = new Chan({
				name: "#506-bug-fix",
				messages: [
					new Msg({
						text: "message in constructor",
					}),
				],
			});

			const network = new Network({
				name: "networkName",
				channels: [chan],
			});

			chan.messages.push(
				new Msg({
					text: "message in original instance",
				})
			);

			network.channels[1].messages.push(
				new Msg({
					text: "message after network creation",
				})
			);

			expect(network.channels[1].messages).to.have.lengthOf(3);
			expect(network.channels[1].messages[0].text).to.equal("message in constructor");
			expect(network.channels[1].messages[1].text).to.equal("message in original instance");
			expect(network.channels[1].messages[2].text).to.equal("message after network creation");
		});
	});

	describe("#export()", function () {
		it("should produce an valid object", function () {
			const network = new Network({
				uuid: "hello world",
				awayMessage: "I am away",
				name: "networkName",
				sasl: "plain",
				saslAccount: "testaccount",
				saslPassword: "testpassword",
				channels: [
					new Chan({name: "#thelounge", key: "", muted: false}),
					new Chan({name: "&foobar", key: "", muted: false}),
					new Chan({name: "#secret", key: "foo", muted: false}),
					new Chan({name: "&secure", key: "bar", muted: true}),
					new Chan({name: "Channel List", type: ChanType.SPECIAL}),
					new Chan({name: "PrivateChat", type: ChanType.QUERY, muted: true}),
					new Chan({name: "Recent", type: ChanType.QUERY, lastActivity: 1234}),
				],
			});
			network.setNick("chillin`");

			expect(network.export()).to.deep.equal({
				uuid: "hello world",
				awayMessage: "I am away",
				name: "networkName",
				host: "",
				port: 6667,
				tls: false,
				userDisconnected: false,
				rejectUnauthorized: false,
				password: "",
				username: "",
				realname: "",
				leaveMessage: "",
				highlights: "",
				highlightExceptions: "",
				ignoreGlobalHighlights: false,
				highlightIgnoreNicks: "",
				previewBlockChannels: "",
				previewBlockDomains: "",
				previewBlockNicks: "",
				sasl: "plain",
				saslAccount: "testaccount",
				saslPassword: "testpassword",
				commands: [],
				nick: "chillin`",
				proxyEnabled: false,
				proxyHost: "",
				proxyPort: 1080,
				proxyPassword: "",
				proxyUsername: "",
				channels: [
					{name: "#thelounge", key: "", muted: false},
					{name: "&foobar", key: "", muted: false},
					{name: "#secret", key: "foo", muted: false},
					{name: "&secure", key: "bar", muted: true},
					{name: "PrivateChat", type: "query", muted: true, pinned: false},
					{
						name: "Recent",
						type: "query",
						muted: false,
						pinned: false,
						lastActivity: 1234,
					},
				],
				ignoreList: [],
			});
		});
	});

	describe("#edit()", function () {
		it("keeps the old settings when the edit fails validation", function () {
			const network = new Network({
				name: "Libera",
				host: "irc.libera.chat",
				nick: "alice",
				highlights: "foo",
			}) as NetworkWithIrcFramework;
			network.validate({} as Client);
			network.createIrcFramework({} as Client);

			const client = {emit: sinon.stub(), save: sinon.stub()} as unknown as Client;
			network.edit(client, {
				name: "Changed",
				host: "",
				nick: "bob",
				highlights: "bar",
			});

			expect(network.name).to.equal("Libera");
			expect(network.getLobby().name).to.equal("Libera");
			expect(network.host).to.equal("irc.libera.chat");
			expect(network.nick).to.equal("alice");
			expect(network.highlightRegex?.test("hi alice")).to.equal(true);
			expect(network.highlightRegex?.test("hi bob")).to.equal(false);
			expect(network.irc.options.nick).to.equal("alice");
			expect(network.highlights).to.equal("foo");
			expect(network.customHighlightRegex?.test("bar")).to.not.equal(true);
		});
	});

	describe("#validate()", function () {
		it("should set correct defaults", function () {
			Config.values.defaults.nick = "";

			const network = new Network({
				host: "localhost",
			});

			expect(network.validate({} as Client)).to.equal(true);
			expect(network.nick).to.equal("thelounge");
			expect(network.username).to.equal("thelounge");
			expect(network.realname).to.equal("thelounge");
			expect(network.port).to.equal(6667);

			const network2 = new Network({
				host: "localhost",
				nick: "@Invalid Nick?",
			});
			expect(network2.validate({} as Client)).to.equal(true);
			expect(network2.username).to.equal("InvalidNick");
		});

		it("should treat fields that are not strings as empty", function () {
			const network = new Network({
				host: "localhost",
				name: 5,
				realname: {},
				password: ["x"],
				leaveMessage: null,
			} as unknown as Partial<Network>);

			expect(network.validate({} as Client)).to.equal(true);
			expect(network.name).to.be.a("string");
			expect(network.realname).to.equal(network.nick);
			expect(network.password).to.equal("");
			expect(network.leaveMessage).to.equal("");
		});

		it("should compile the network's custom highlights", function () {
			const network = new Network({
				host: "localhost",
				highlights: "deploy,  on call ,",
				highlightExceptions: 42,
			} as unknown as Partial<Network>);

			expect(network.customHighlightRegex).to.equal(null);
			expect(network.validate({} as Client)).to.equal(true);
			expect(network.highlightExceptions).to.equal("");
			expect(network.customHighlightExceptionRegex).to.equal(null);
			expect("time to deploy!").to.match(network.customHighlightRegex!);
			expect("who is on call?").to.match(network.customHighlightRegex!);
			expect("redeploy").to.not.match(network.customHighlightRegex!);
		});

		it("should compile the network's ignored nicks", function () {
			const network = new Network({
				host: "localhost",
				highlightIgnoreNicks: "MouseBot,\r\nspam*",
			});

			expect(network.validate({} as Client)).to.equal(true);
			expect(network.highlightIgnoreNicks).to.equal("MouseBot,  spam*");
			expect(network.highlightIgnoreMatcher!("mousebot")).to.equal(true);
			expect(network.highlightIgnoreMatcher!("spammer")).to.equal(true);
			expect(network.highlightIgnoreMatcher!("mouse")).to.equal(false);

			network.highlightIgnoreNicks = 42 as unknown as string;
			expect(network.validate({} as Client)).to.equal(true);
			expect(network.highlightIgnoreNicks).to.equal("");
			expect(network.highlightIgnoreMatcher).to.equal(null);
		});

		it("should enforce lockNetwork", function () {
			Config.values.lockNetwork = true;

			// Make sure we lock in private mode
			Config.values.public = false;

			const network = new Network({
				host: "",
				port: 1337,
				tls: false,
				rejectUnauthorized: false,
			});
			expect(network.validate({} as Client)).to.equal(true);
			expect(network.host).to.equal("irc.example.com");
			expect(network.port).to.equal(6697);
			expect(network.tls).to.equal(true);
			expect(network.rejectUnauthorized).to.equal(true);

			// Make sure we lock in public mode (also resets public=true for other tests)
			Config.values.public = true;

			const network2 = new Network({
				host: "some.fake.tld",
			});
			expect(network2.validate({} as Client)).to.equal(true);
			expect(network2.host).to.equal("irc.example.com");

			Config.values.lockNetwork = false;
		});

		it("should allow a locked-network host that differs from the default only by case", function () {
			// Regression test for #4733. Hostnames are case-insensitive; defaults.host
			// is normalized to lowercase at config load (server/config.ts) and
			// Network.validate() lowercases incoming hosts, so a persisted network whose
			// stored host differs from the default only by case must still validate.
			Config.values.lockNetwork = true;
			Config.values.public = false;

			// Config.values.defaults.host is "irc.example.com" (normalized at load).
			const network = new Network({
				host: "irc.Example.com", // persisted with different casing
			});

			// Before the fix this returned false and pushed "...is not allowed."
			expect(network.validate({} as any)).to.equal(true);
			expect(network.host).to.equal("irc.example.com");

			// restore globals for the other tests in this file
			Config.values.lockNetwork = false;
			Config.values.public = true;
		});

		it("realname should be set to nick only if realname is empty", function () {
			const network = new Network({
				host: "localhost",
				nick: "dummy",
			});

			expect(network.validate({} as Client)).to.equal(true);
			expect(network.nick).to.equal("dummy");
			expect(network.realname).to.equal("dummy");

			const network2 = new Network({
				host: "localhost",
				nick: "dummy",
				realname: "notdummy",
			});

			expect(network2.validate({} as Client)).to.equal(true);
			expect(network2.nick).to.equal("dummy");
			expect(network2.realname).to.equal("notdummy");
		});

		it("should apply STS policies iff they match", function () {
			const client: TestClient = {idMsg: 1, emit() {}};
			STSPolicies.update("irc.example.com", 7000, 3600);
			assert.isNotNull(STSPolicies.get("irc.example.com"));

			let network = new Network({
				host: "irc.example.com",
				port: 1337,
				tls: false,
			});

			expect(network.validate(client as Client)).to.equal(true);
			expect(network.port).to.equal(7000);
			expect(network.tls).to.equal(true);

			network = new Network({
				host: "irc2.example.com",
				port: 1337,
				tls: false,
			});

			expect(network.validate(client as Client)).to.equal(true);
			expect(network.port).to.equal(1337);
			expect(network.tls).to.equal(false);

			STSPolicies.update("irc.example.com", 7000, 0); // Cleanup
			expect(STSPolicies.get("irc.example.com")).to.equal(null);
		});

		it("should not remove client certs if TLS is disabled", function () {
			Config.values.public = false;

			const client: TestClient = {idMsg: 1, emit() {}, messageStorage: []};

			const network = new Network({host: "irc.example.com", sasl: "external"});
			(network as NetworkWithIrcFramework).createIrcFramework(client as Client);
			assert.isNotNull(network.irc);

			const client_cert = network.irc?.options?.client_certificate;
			assert.isNotNull(client_cert);
			expect(ClientCertificate.get(network.uuid)).to.deep.equal(client_cert);

			expect(network.validate(client as Client)).to.equal(true);

			expect(ClientCertificate.get(network.uuid)).to.deep.equal(client_cert); // Should be unchanged

			ClientCertificate.remove(network.uuid);
			Config.values.public = true;
		});

		it("should not remove client certs if there is a STS policy", function () {
			Config.values.public = false;

			const client: TestClient = {idMsg: 1, emit() {}, messageStorage: []};
			STSPolicies.update("irc.example.com", 7000, 3600);
			assert.isNotNull(STSPolicies.get("irc.example.com"));

			const network = new Network({host: "irc.example.com", sasl: "external"});
			(network as NetworkWithIrcFramework).createIrcFramework(client as Client);
			assert.isNotNull(network.irc);

			const client_cert = network.irc?.options?.client_certificate;
			assert.isNotNull(client_cert);
			expect(ClientCertificate.get(network.uuid)).to.deep.equal(client_cert);

			expect(network.validate(client as Client)).to.equal(true);

			expect(ClientCertificate.get(network.uuid)).to.deep.equal(client_cert); // Should be unchanged

			ClientCertificate.remove(network.uuid);
			Config.values.public = true;

			STSPolicies.update("irc.example.com", 7000, 0); // Cleanup
			expect(STSPolicies.get("irc.example.com")).to.equal(null);
		});
	});

	describe("#createIrcFramework(client)", function () {
		it("should generate and use a client certificate when using SASL external", function () {
			Config.values.public = false;

			const client: TestClient = {idMsg: 1, emit() {}};
			STSPolicies.update("irc.example.com", 7000, 3600);
			assert.isNotNull(STSPolicies.get("irc.example.com"));

			let network = new Network({host: "irc.example.com"}) as NetworkWithIrcFramework;
			network.createIrcFramework(client as Client);
			assert.isNotNull(network.irc);
			expect(network.irc?.options?.client_certificate).to.equal(null);

			network = new Network({
				host: "irc.example.com",
				sasl: "external",
			}) as NetworkWithIrcFramework;
			network.createIrcFramework(client as Client);
			assert.isNotNull(network.irc);
			assert.isNotNull(network.irc?.options?.client_certificate);

			ClientCertificate.remove(network.uuid);
			Config.values.public = true;

			STSPolicies.update("irc.example.com", 7000, 0); // Cleanup
			expect(STSPolicies.get("irc.example.com")).to.equal(null);
		});
	});

	describe("connection setup options", function () {
		it("maps SCRAM-SHA-256 and keeps it through validation", function () {
			const client: TestClient = {idMsg: 1, emit() {}};
			const network = new Network({
				host: "irc.example.com",
				sasl: "scram-sha-256",
				saslAccount: "alice",
				saslPassword: "secret",
			}) as NetworkWithIrcFramework;

			expect(network.validate(client as Client)).to.equal(true);
			expect(network.sasl).to.equal("scram-sha-256");

			network.createIrcFramework(client as Client);
			expect(network.irc.options.sasl_mechanism).to.equal("SCRAM-SHA-256");
			expect(network.irc.options.account).to.deep.equal({
				account: "alice",
				password: "secret",
			});
		});

		it("reads the Experimental switches on each connection", function () {
			const settings: Record<string, unknown> = {};
			const client = {
				idMsg: 1,
				emit() {},
				config: {clientSettings: settings},
				awayMessage: "away from keyboard",
				attachedClients: {},
			};
			const network = new Network({host: "irc.example.com"}) as NetworkWithIrcFramework;
			network.createIrcFramework(client as unknown as Client);

			expect(network.irc.options.enable_pre_away).to.equal(false);
			expect(network.irc.options.enable_extended_isupport).to.equal(false);

			settings.experimentalPreAway = true;
			settings.experimentalExtendedIsupport = true;
			network.irc.emit("connecting");
			expect(network.irc.options.enable_pre_away).to.equal(true);
			expect(network.irc.options.enable_extended_isupport).to.equal(true);

			// The away reason follows the attached browsers at connect time
			const awayMessage = network.irc.options.away_message as () => string;
			expect(awayMessage()).to.equal("away from keyboard");
			(client.attachedClients as Record<string, unknown>).socket = {};
			expect(awayMessage()).to.equal("");
			network.awayMessage = "on holiday";
			expect(awayMessage()).to.equal("on holiday");
		});
	});

	describe("#edit(client, args)", function () {
		it("should enforce correct types", function () {
			let saveCalled = false;
			let nameEmitCalled = false;

			const network = new Network() as NetworkWithIrcFramework;
			const editClient = {
				emit(name: string, data: {uuid: string; name: string}) {
					if (name === "network:name") {
						nameEmitCalled = true;
						expect(data.uuid).to.equal(network.uuid);
						expect(data.name).to.equal("Lounge Test Network");
					}
				},
				save() {
					saveCalled = true;
				},
			} as Client;
			network.edit(editClient, {
				nick: "newNick",
				host: "new.tld",
				name: "Lounge Test Network",
				port: "1337",
				tls: undefined,
				rejectUnauthorized: undefined,
				username: 1234,
				password: 4567,
				realname: 8901,
				sasl: "something",
				saslAccount: 1337,
				saslPassword: 1337,
				commands: "/command 1 2 3\r\n/ping HELLO\r\r\r\r/whois test\r\n\r\n",
				highlights: "deploy, oncall",
				highlightExceptions: 1234,
				ignoreGlobalHighlights: "true",
				highlightIgnoreNicks: "mousebot",
				previewBlockChannels: "#offtopic\r\n#bots*",
				previewBlockDomains: 42,
				previewBlockNicks: "spam*",
				ip: "newIp",
				hostname: "newHostname",
				uuid: "newuuid",
				// Numbers on purpose: a browser can send any type, edit() must cope
			} as unknown as Parameters<Network["edit"]>[1]);

			expect(saveCalled).to.equal(true);
			expect(nameEmitCalled).to.equal(true);
			expect(network.uuid).to.not.equal("newuuid");

			// Verify that ip and hostname properties are not set on the network object
			expect("ip" in network).to.equal(false);
			expect("hostname" in network).to.equal(false);

			expect(network.name).to.equal("Lounge Test Network");
			expect(network.channels[0].name).to.equal("Lounge Test Network");

			expect(network.nick).to.equal("newNick");
			expect(network.host).to.equal("new.tld");
			expect(network.port).to.equal(1337);
			expect(network.tls).to.equal(false);
			expect(network.rejectUnauthorized).to.equal(false);
			expect(network.username).to.equal("1234");
			expect(network.password).to.equal("4567");
			expect(network.realname).to.equal("8901");
			expect(network.sasl).to.equal("");
			expect(network.saslAccount).to.equal("1337");
			expect(network.saslPassword).to.equal("1337");
			expect(network.commands).to.deep.equal([
				"/command 1 2 3",
				"/ping HELLO",
				"/whois test",
			]);
			expect(network.highlights).to.equal("deploy, oncall");
			expect(network.highlightExceptions).to.equal("1234");
			expect(network.ignoreGlobalHighlights).to.equal(true);
			expect(network.highlightIgnoreNicks).to.equal("mousebot");
			expect(network.highlightIgnoreMatcher!("MouseBot")).to.equal(true);
			expect(network.previewBlockChannels).to.equal("#offtopic  #bots*");
			expect(network.previewBlockDomains).to.equal("42");
			expect(network.previewBlockNicks).to.equal("spam*");
			expect("oncall: hi").to.match(network.customHighlightRegex!);
			expect("1234 go").to.match(network.customHighlightExceptionRegex!);
		});
	});

	describe("#getFilteredClone(lastActiveChannel, lastMessage)", function () {
		it("should filter channels", function () {
			const chan = new Chan();
			chan.setUser(new User({nick: "test"}));

			const network = new Network({
				channels: [chan],
			});

			assert.isEmpty(network.channels[0].users);
		});

		it("should keep necessary properties", function () {
			const network = new Network();
			const clone = network.getFilteredClone();

			expect(clone)
				.to.be.an("object")
				.that.has.all.keys(
					"channels",
					"trackerKey",
					"status",
					"nick",
					"name",
					"serverOptions",
					"uuid",
					"trackers",
					"previewBlockChannels",
					"previewBlockDomains",
					"previewBlockNicks"
				);

			expect(clone.status).to.be.an("object").that.has.all.keys("connected", "secure");
		});
	});

	describe("#getTrackerInfo()", function () {
		it("tells networks on one bouncer apart by the network the login picks", function () {
			const login = (username: string, password = "pw") =>
				new Network({host: "znc.example.net", port: 6697, username, password});

			const seedpool = login("alice@lounge/Seedpool").getTrackerInfo().trackerKey;
			const aither = login("alice@lounge/Aither").getTrackerInfo().trackerKey;

			expect(seedpool).to.not.equal(aither);
			expect(login("alice@other/seedpool").getTrackerInfo().trackerKey).to.equal(seedpool);
			expect(login("alice", "alice/Aither:pw").getTrackerInfo().trackerKey).to.equal(aither);
			expect(login("alice").getTrackerInfo().trackerKey).to.equal(
				new Network({host: "znc.example.net"}).getTrackerInfo().trackerKey
			);
		});

		it("finds trackers by the server name a bouncer passes on", function () {
			const saved = Config.values.trackers;
			Config.values.trackers = {SP: {name: "Seedpool", network: "irc.seedpool.org"}};

			try {
				const network = new Network({
					host: "znc.example.net",
					username: "alice@lounge/Seedpool",
				});
				expect(network.getTrackerInfo().trackers).to.equal(undefined);

				// What irc-framework keeps from the source of the welcome
				Object.assign(network, {irc: {network: {server: "irc.seedpool.org"}}});
				expect(network.getTrackerInfo().trackers).to.deep.equal([
					{id: "SP", name: "Seedpool"},
				]);
			} finally {
				Config.values.trackers = saved;
			}
		});
	});

	describe("#getTrackerInfo() behind soju", function () {
		let saved: typeof Config.values.trackers;

		beforeEach(function () {
			saved = Config.values.trackers;
			Config.values.trackers = {SP: {name: "Seedpool", network: "irc.seedpool.org"}};
		});

		afterEach(function () {
			Config.values.trackers = saved;
		});

		const sojuChild = (attr: Partial<Network> = {}) => {
			const network = new Network({
				host: "bouncer.example",
				username: "alice@thelounge",
				bouncerUuid: "b-1",
				bouncerNetId: "4",
				...attr,
			});
			// soju names itself in the welcome
			Object.assign(network, {irc: {network: {server: "bouncer.example"}}});
			return network;
		};

		it("finds trackers by the upstream host the bouncer lists", function () {
			const before = sojuChild();
			expect(before.getTrackerInfo().trackers).to.equal(undefined);

			const after = sojuChild({bouncerUpstreamHost: "irc.seedpool.org"});
			expect(after.getTrackerInfo().trackers).to.deep.equal([{id: "SP", name: "Seedpool"}]);

			// Trackers the user added stay tied to the same key
			expect(after.getTrackerInfo().trackerKey).to.equal(before.getTrackerInfo().trackerKey);
		});

		it("ignores the upstream host once the network isn't bouncer-managed", function () {
			const network = sojuChild({bouncerUpstreamHost: "irc.seedpool.org"});
			network.bouncerUuid = undefined;
			expect(network.getTrackerInfo().trackers).to.equal(undefined);
		});

		it("saves the upstream host, so trackers match before the bouncer lists networks", function () {
			const exported = sojuChild({bouncerUpstreamHost: "irc.seedpool.org"}).export();
			expect(exported.bouncerUpstreamHost).to.equal("irc.seedpool.org");
			expect(new Network({host: "irc.example"}).export()).to.not.have.property(
				"bouncerUpstreamHost"
			);
		});
	});

	describe("#addChannel(newChan)", function () {
		it("should add channel", function () {
			const chan = new Chan({name: "#thelounge"});

			const network = new Network({
				channels: [chan],
			});
			// Lobby and initial channel
			expect(network.channels.length).to.equal(2);

			const newChan = new Chan({name: "#foo"});
			network.addChannel(newChan);

			expect(network.channels.length).to.equal(3);
		});

		it("should add channel alphabetically", function () {
			const chan1 = new Chan({name: "#abc"});
			const chan2 = new Chan({name: "#thelounge"});
			const chan3 = new Chan({name: "#zero"});

			const network = new Network({
				channels: [chan1, chan2, chan3],
				name: "foo",
			});

			const newChan = new Chan({name: "#foo"});
			network.addChannel(newChan);

			expect(network.channels[0].name).to.equal("foo");
			expect(network.channels[1]).to.equal(chan1);
			expect(network.channels[2]).to.equal(newChan);
			expect(network.channels[3]).to.equal(chan2);
			expect(network.channels[4]).to.equal(chan3);
		});

		it("should sort case-insensitively", function () {
			const chan1 = new Chan({name: "#abc"});
			const chan2 = new Chan({name: "#THELOUNGE"});

			const network = new Network({
				channels: [chan1, chan2],
			});

			const newChan = new Chan({name: "#foo"});
			network.addChannel(newChan);

			expect(network.channels[1]).to.equal(chan1);
			expect(network.channels[2]).to.equal(newChan);
			expect(network.channels[3]).to.equal(chan2);
		});

		it("should sort users separately from channels", function () {
			const chan1 = new Chan({name: "#abc"});
			const chan2 = new Chan({name: "#THELOUNGE"});

			const network = new Network({
				channels: [chan1, chan2],
			});

			const newUser = new Chan({name: "mcinkay", type: ChanType.QUERY});
			network.addChannel(newUser);

			expect(network.channels[1]).to.equal(chan1);
			expect(network.channels[2]).to.equal(chan2);
			expect(network.channels[3]).to.equal(newUser);
		});

		it("should sort users alphabetically", function () {
			const chan1 = new Chan({name: "#abc"});
			const chan2 = new Chan({name: "#THELOUNGE"});
			const user1 = new Chan({name: "astorije", type: ChanType.QUERY});
			const user2 = new Chan({name: "xpaw", type: ChanType.QUERY});

			const network = new Network({
				channels: [chan1, chan2, user1, user2],
			});

			const newUser = new Chan({name: "mcinkay", type: ChanType.QUERY});
			network.addChannel(newUser);

			expect(network.channels[1]).to.equal(chan1);
			expect(network.channels[2]).to.equal(chan2);
			expect(network.channels[3]).to.equal(user1);
			expect(network.channels[4]).to.equal(newUser);
			expect(network.channels[5]).to.equal(user2);
		});

		it("should not sort special channels", function () {
			const chan1 = new Chan({name: "#abc"});
			const chan2 = new Chan({name: "#THELOUNGE"});
			const user1 = new Chan({name: "astorije", type: ChanType.QUERY});
			const user2 = new Chan({name: "xpaw", type: ChanType.QUERY});

			const network = new Network({
				channels: [chan1, chan2, user1, user2],
			});

			const newBanlist = new Chan({name: "Banlist for #THELOUNGE", type: ChanType.SPECIAL});
			network.addChannel(newBanlist);

			expect(network.channels[1]).to.equal(chan1);
			expect(network.channels[2]).to.equal(chan2);
			expect(network.channels[3]).to.equal(user1);
			expect(network.channels[4]).to.equal(user2);
			expect(network.channels[5]).to.equal(newBanlist);
		});

		it("should not compare against special channels", function () {
			const chan1 = new Chan({name: "#abc"});
			const chan2 = new Chan({name: "#THELOUNGE"});
			const user1 = new Chan({name: "astorije", type: ChanType.QUERY});

			const network = new Network({
				channels: [chan1, chan2, user1],
			});

			const newBanlist = new Chan({name: "Banlist for #THELOUNGE", type: ChanType.SPECIAL});
			network.addChannel(newBanlist);
			const newUser = new Chan({name: "mcinkay", type: ChanType.QUERY});
			network.addChannel(newUser);

			expect(network.channels[1]).to.equal(chan1);
			expect(network.channels[2]).to.equal(chan2);
			expect(network.channels[3]).to.equal(user1);
			expect(network.channels[4]).to.equal(newUser);
			expect(network.channels[5]).to.equal(newBanlist);
		});

		it("should insert before first special channel", function () {
			const banlist = new Chan({name: "Banlist for #THELOUNGE", type: ChanType.SPECIAL});
			const chan1 = new Chan({name: "#thelounge"});
			const user1 = new Chan({name: "astorije", type: ChanType.QUERY});

			const network = new Network({
				channels: [banlist, chan1, user1],
			});

			const newChan = new Chan({name: "#foo"});
			network.addChannel(newChan);

			expect(network.channels[1]).to.equal(newChan);
			expect(network.channels[2]).to.equal(banlist);
			expect(network.channels[3]).to.equal(chan1);
			expect(network.channels[4]).to.equal(user1);
		});

		it("should never add something in front of the lobby", function () {
			const network = new Network({
				name: "foo",
				channels: [],
			});

			const newUser = new Chan({name: "astorije"});
			network.addChannel(newUser);

			expect(network.channels[1]).to.equal(newUser);
		});

		it("should call monitor for query channels when connected", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: addMonitorSpy,
				removeMonitor: sinon.spy(),
				connected: true,
			} as any;
			network.serverOptions.MONITOR = 100;

			const newQuery = new Chan({name: "someuser", type: ChanType.QUERY});
			network.addChannel(newQuery);

			expect(addMonitorSpy.calledOnce).to.be.true;
			expect(network.monitorList).to.include("someuser");
		});

		it("should not call monitor for regular channels", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: addMonitorSpy,
				removeMonitor: sinon.spy(),
				connected: true,
			} as any;
			network.serverOptions.MONITOR = 100;

			const newChan = new Chan({name: "#channel"});
			network.addChannel(newChan);

			expect(addMonitorSpy.called).to.be.false;
		});

		it("should not call monitor when disconnected", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: addMonitorSpy,
				removeMonitor: sinon.spy(),
				connected: false,
			} as any;

			const newQuery = new Chan({name: "someuser", type: ChanType.QUERY});
			network.addChannel(newQuery);

			expect(addMonitorSpy.called).to.be.false;
		});
	});

	describe("#monitor(target)", function () {
		it("should add target to monitorList and call addMonitor", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: sinon.spy()} as any;
			network.serverOptions.MONITOR = 100;

			network.monitor("TestUser");

			expect(addMonitorSpy.calledOnce).to.be.true;
			expect(network.monitorList).to.deep.equal(["testuser"]);
		});

		it("should not monitor duplicate nicks (case-insensitive)", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: sinon.spy()} as any;
			network.serverOptions.MONITOR = 100;

			network.monitor("TestUser");
			network.monitor("testuser");
			network.monitor("TESTUSER");

			expect(addMonitorSpy.calledOnce).to.be.true;
			expect(network.monitorList).to.deep.equal(["testuser"]);
		});

		it("should queue targets when monitor list is full", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: sinon.spy()} as any;
			network.serverOptions.MONITOR = 2;

			network.monitor("user1");
			network.monitor("user2");
			network.monitor("user3");

			expect(addMonitorSpy.calledTwice).to.be.true;
			expect(network.monitorList).to.deep.equal(["user1", "user2"]);
			expect(network.toBeMonitored).to.deep.equal(["user3"]);
		});

		it("should not send monitor when server does not advertise MONITOR support", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: sinon.spy()} as any;

			network.monitor("user1");

			expect(addMonitorSpy.called).to.be.false;
			expect(network.monitorList).to.be.empty;
		});

		it("should send monitor when server advertises MONITOR with no limit (0)", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: sinon.spy()} as any;
			network.serverOptions.MONITOR = 0;

			network.monitor("user1");
			network.monitor("user2");

			expect(addMonitorSpy.calledTwice).to.be.true;
			expect(network.monitorList).to.deep.equal(["user1", "user2"]);
		});
	});

	describe("#removeMonitor(target)", function () {
		it("should remove target and call removeMonitor on irc", function () {
			const removeMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: sinon.spy(),
				removeMonitor: removeMonitorSpy,
			} as any;
			network.serverOptions.MONITOR = 100;

			network.monitor("user1");
			network.removeMonitor("user1");

			expect(removeMonitorSpy.calledOnce).to.be.true;
			expect(network.monitorList).to.be.empty;
		});

		it("should drain pending queue when a monitored target is removed", function () {
			const addMonitorSpy = sinon.spy();
			const removeMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: addMonitorSpy,
				removeMonitor: removeMonitorSpy,
			} as any;
			network.serverOptions.MONITOR = 2;

			network.monitor("user1");
			network.monitor("user2");
			network.monitor("user3"); // queued

			expect(network.toBeMonitored).to.deep.equal(["user3"]);

			network.removeMonitor("user1");

			expect(network.monitorList).to.deep.equal(["user2", "user3"]);
			expect(network.toBeMonitored).to.be.empty;
			// addMonitor: user1, user2, then user3 promoted
			expect(addMonitorSpy.calledThrice).to.be.true;
		});

		it("should not call irc.removeMonitor for targets only in the pending queue", function () {
			const removeMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: sinon.spy(),
				removeMonitor: removeMonitorSpy,
			} as any;
			network.serverOptions.MONITOR = 1;

			network.monitor("user1");
			network.monitor("user2"); // queued

			network.removeMonitor("user2");

			expect(removeMonitorSpy.called).to.be.false;
			expect(network.toBeMonitored).to.be.empty;
			expect(network.monitorList).to.deep.equal(["user1"]);
		});

		it("should handle case-insensitive removal", function () {
			const removeMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {
				addMonitor: sinon.spy(),
				removeMonitor: removeMonitorSpy,
			} as any;
			network.serverOptions.MONITOR = 100;

			network.monitor("TestUser");
			network.removeMonitor("TESTUSER");

			expect(removeMonitorSpy.calledOnce).to.be.true;
			expect(network.monitorList).to.be.empty;
		});
	});

	describe("#renameMonitor(oldTarget, newTarget)", function () {
		it("should keep the slot when a monitored nick changes name", function () {
			const addMonitorSpy = sinon.spy();
			const removeMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: removeMonitorSpy} as any;
			network.serverOptions.MONITOR = 2;

			network.monitor("alice");
			network.monitor("bob");
			network.monitor("carol");

			expect(network.toBeMonitored).to.deep.equal(["carol"]);

			network.renameMonitor("alice", "alice2");

			// carol must not steal the slot the rename is passing along
			expect(network.monitorList).to.deep.equal(["alice2", "bob"]);
			expect(network.toBeMonitored).to.deep.equal(["carol"]);
			expect(removeMonitorSpy.calledWith("alice")).to.be.true;
			expect(addMonitorSpy.calledWith("alice2")).to.be.true;
		});

		it("should monitor the new nick when the old one was only queued", function () {
			const addMonitorSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {addMonitor: addMonitorSpy, removeMonitor: sinon.spy()} as any;
			network.serverOptions.MONITOR = 1;

			network.monitor("alice");
			network.monitor("bob");

			network.renameMonitor("bob", "bob2");

			expect(network.monitorList).to.deep.equal(["alice"]);
			expect(network.toBeMonitored).to.deep.equal(["bob2"]);
		});
	});

	describe("#monitorBatch(targets)", function () {
		it("should send a single raw MONITOR command for multiple targets", function () {
			const rawSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {raw: rawSpy} as any;
			network.serverOptions.MONITOR = 0;

			network.monitorBatch(["user1", "user2", "user3"]);

			expect(rawSpy.calledOnce).to.be.true;
			expect(rawSpy.firstCall.args).to.deep.equal(["MONITOR", "+", "user1,user2,user3"]);
			expect(network.monitorList).to.deep.equal(["user1", "user2", "user3"]);
		});

		it("should skip duplicates and already-monitored targets", function () {
			const rawSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {raw: rawSpy} as any;
			network.serverOptions.MONITOR = 0;
			network.monitorList = ["existing"];

			network.monitorBatch(["Existing", "new1", "NEW1", "new2"]);

			expect(rawSpy.calledOnce).to.be.true;
			expect(rawSpy.firstCall.args).to.deep.equal(["MONITOR", "+", "new1,new2"]);
			expect(network.monitorList).to.deep.equal(["existing", "new1", "new2"]);
		});

		it("should queue targets exceeding MONITOR limit", function () {
			const rawSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {raw: rawSpy} as any;
			network.serverOptions.MONITOR = 2;

			network.monitorBatch(["user1", "user2", "user3", "user4"]);

			expect(rawSpy.calledOnce).to.be.true;
			expect(rawSpy.firstCall.args).to.deep.equal(["MONITOR", "+", "user1,user2"]);
			expect(network.monitorList).to.deep.equal(["user1", "user2"]);
			expect(network.toBeMonitored).to.deep.equal(["user3", "user4"]);
		});

		it("should not send anything for empty targets", function () {
			const rawSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {raw: rawSpy} as any;
			network.serverOptions.MONITOR = 0;

			network.monitorBatch([]);

			expect(rawSpy.called).to.be.false;
		});

		it("should not send anything when all targets are duplicates", function () {
			const rawSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {raw: rawSpy} as any;
			network.serverOptions.MONITOR = 0;
			network.monitorList = ["user1", "user2"];

			network.monitorBatch(["User1", "USER2"]);

			expect(rawSpy.called).to.be.false;
		});

		it("should not send anything when server does not advertise MONITOR support", function () {
			const rawSpy = sinon.spy();
			const network = new Network({name: "test"});
			network.irc = {raw: rawSpy} as any;

			network.monitorBatch(["user1", "user2"]);

			expect(rawSpy.called).to.be.false;
			expect(network.monitorList).to.be.empty;
		});
	});
});

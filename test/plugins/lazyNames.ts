import {EventEmitter} from "events";
import {expect} from "chai";
import type Client from "../../server/client.js";
import Chan from "../../server/models/chan.js";
import Network from "../../server/models/network.js";
import join from "../../server/plugins/irc-events/join.js";
import kick from "../../server/plugins/irc-events/kick.js";
import names from "../../server/plugins/irc-events/names.js";
import {ensureNames} from "../../server/plugins/lazyNames.js";
import {ChanState} from "../../shared/types/chan.js";

function setup(caps = ["no-implicit-names"]) {
	const raw: string[][] = [];
	const who: string[] = [];
	const irc = Object.assign(new EventEmitter(), {
		user: {nick: "me"},
		connection: {registered: true},
		network: {cap: {isEnabled: (name: string) => caps.includes(name)}},
		raw: (...args: string[]) => raw.push(args),
		who: (target: string) => who.push(target),
	});

	const network = new Network({host: "example.com"});
	network.irc = irc as never;

	const client = {
		idMsg: 1,
		attachedClients: {} as Record<string, {openChannel: number}>,
		messageStorage: [],
		mentions: [],
		emit() {},
		save() {},
		usersChanged() {},
		createChannel: (attr: Partial<Chan>) => new Chan(attr),
		massEventAggregator: {processMessage: () => false},
		ensureNames(net: Network, chan: Chan) {
			ensureNames(net, chan, (c) => irc.who(c.name));
		},
	};

	for (const handler of [join, kick, names]) {
		handler.call(
			client as unknown as Client,
			irc as unknown as Parameters<typeof handler>[0],
			network as Parameters<typeof handler>[1]
		);
	}

	const joinSelf = (channel: string) =>
		irc.emit("join", {nick: "me", ident: "m", hostname: "h", channel});
	const namesSent = () => raw.filter((r) => r[0] === "NAMES");

	return {irc, network, client, raw, who, joinSelf, namesSent};
}

describe("no-implicit-names", function () {
	it("asks for the user list of a channel once, when it is opened", function () {
		const {network, client, who, joinSelf, namesSent} = setup();

		joinSelf("#big");
		const chan = network.getChannel("#big")!;

		// Joining asks for nothing: no NAMES and no WHO
		expect(chan.state).to.equal(ChanState.JOINED);
		expect(namesSent()).to.deep.equal([]);
		expect(who).to.deep.equal([]);

		client.ensureNames(network, chan);
		client.ensureNames(network, chan);

		expect(namesSent()).to.deep.equal([["NAMES", "#big"]]);
		expect(who).to.deep.equal(["#big"]);
	});

	it("asks on join for a channel open in a browser", function () {
		const {network, client, joinSelf, namesSent} = setup();

		joinSelf("#big");
		const chan = network.getChannel("#big")!;
		client.attachedClients.socket = {openChannel: chan.id};

		// Joined again after a part
		chan.state = ChanState.PARTED;
		joinSelf("#big");

		expect(namesSent()).to.deep.equal([["NAMES", "#big"]]);
	});

	it("asks again after a kick or a reconnect", function () {
		const {irc, network, client, joinSelf, namesSent} = setup();

		joinSelf("#big");
		const chan = network.getChannel("#big")!;
		client.ensureNames(network, chan);

		irc.emit("kick", {channel: "#big", nick: "op", kicked: "me", message: ""});
		joinSelf("#big");
		client.ensureNames(network, chan);

		irc.emit("socket close");
		client.ensureNames(network, chan);

		expect(namesSent()).to.have.length(3);
	});

	it("does nothing when the server sends user lists on join", function () {
		const {network, client, who, joinSelf, namesSent} = setup([]);

		joinSelf("#big");
		client.ensureNames(network, network.getChannel("#big")!);

		expect(namesSent()).to.deep.equal([]);
		expect(who).to.deep.equal(["#big"]);
	});
});

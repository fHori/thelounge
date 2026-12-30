import {EventEmitter} from "events";
import {expect} from "chai";
import type Client from "../../../server/client.js";
import Chan from "../../../server/models/chan.js";
import Network from "../../../server/models/network.js";
import names from "../../../server/plugins/irc-events/names.js";
import {ChanState} from "../../../shared/types/chan.js";

function setup() {
	const raw: string[][] = [];
	const who: string[] = [];
	const irc = Object.assign(new EventEmitter(), {
		user: {nick: "Me"},
		raw: (...args: string[]) => raw.push(args),
		who: (name: string) => who.push(name),
	});
	const chan = new Chan({name: "#test", state: ChanState.PARTED});
	const network = new Network({host: "example.com", channels: [chan]});
	network.irc = irc as unknown as Network["irc"];
	const client = {emit() {}, usersChanged() {}};
	names.call(
		client as unknown as Client,
		irc as unknown as Parameters<typeof names>[0],
		network as Parameters<typeof names>[1]
	);
	const list = (...nicks: string[]) =>
		irc.emit("userlist", {channel: "#test", users: nicks.map((nick) => ({nick, modes: []}))});
	return {chan, raw, who, list};
}

describe("user list of a channel we weren't told we joined", function () {
	it("means we are in it when it has us", function () {
		const {chan, raw, who, list} = setup();
		list("bob", "me");
		list("bob", "me");
		expect(chan.state).to.equal(ChanState.JOINED);
		expect(raw).to.deep.equal([["MODE", "#test"]]);
		expect(who).to.deep.equal(["#test"]);
	});

	it("doesn't when it is only other people", function () {
		const {chan, raw, list} = setup();
		list("bob");
		expect(chan.state).to.equal(ChanState.PARTED);
		expect(raw).to.deep.equal([]);
	});
});

import {EventEmitter} from "events";
import {expect} from "chai";
import sinon from "sinon";
import type Client from "../../../server/client.js";
import Chan from "../../../server/models/chan.js";
import Network from "../../../server/models/network.js";
import nick from "../../../server/plugins/irc-events/nick.js";
import {ChanType} from "../../../shared/types/chan.js";

function setup(...names: string[]) {
	const irc = Object.assign(new EventEmitter(), {user: {nick: "me"}});
	const channels = names.map((name) => new Chan({name, type: ChanType.QUERY}));
	const network = new Network({host: "example.com", channels: [...channels]});
	sinon.stub(network, "renameMonitor");
	const client = {
		idMsg: 1,
		attachedClients: {},
		messageStorage: [],
		emit: sinon.stub(),
		save: sinon.stub(),
	};

	nick.call(
		client as unknown as Client,
		irc as unknown as Parameters<typeof nick>[0],
		network as Parameters<typeof nick>[1]
	);

	return {irc, channels};
}

describe("nick event", function () {
	it("renames the conversation with that user", function () {
		const {irc, channels} = setup("bob_");

		irc.emit("nick", {nick: "bob_", new_nick: "bob"});

		expect(channels[0].name).to.equal("bob");
	});

	it("adds the line once renamed, so it is stored under the new nick", function () {
		const {irc, channels} = setup("bob_");
		const names: string[] = [];
		sinon.stub(channels[0], "pushMessage").callsFake(() => names.push(channels[0].name));

		irc.emit("nick", {nick: "bob_", new_nick: "bob"});

		expect(names).to.deep.equal(["bob"]);
	});

	it("follows a change of case", function () {
		const {irc, channels} = setup("bob");

		irc.emit("nick", {nick: "bob", new_nick: "Bob"});

		expect(channels[0].name).to.equal("Bob");
	});

	it("does not make a second conversation with the same name", function () {
		const {irc, channels} = setup("bob", "bob_");

		irc.emit("nick", {nick: "bob_", new_nick: "bob"});

		expect(channels.map((c) => c.name)).to.deep.equal(["bob", "bob_"]);
	});
});

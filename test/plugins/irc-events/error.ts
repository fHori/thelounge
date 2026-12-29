import {EventEmitter} from "events";
import {expect} from "chai";
import sinon from "sinon";
import type Client from "../../../server/client.js";
import Network from "../../../server/models/network.js";
import error from "../../../server/plugins/irc-events/error.js";

function setup(registered: boolean) {
	const irc = Object.assign(new EventEmitter(), {
		user: {nick: "me"},
		connection: {registered},
		network: {options: {}},
		changeNick: sinon.stub(),
	});
	const network = new Network({host: "example.com"});
	Object.assign(network, {irc});
	// What editing the network does before the server answers
	network.setNick("taken");
	const client = {
		idMsg: 1,
		attachedClients: {},
		messageStorage: [],
		emit: sinon.stub(),
		save: sinon.stub(),
	};

	error.call(
		client as unknown as Client,
		irc as unknown as Parameters<typeof error>[0],
		network as Parameters<typeof error>[1]
	);

	return {irc, network, client};
}

describe("refused nick", function () {
	for (const event of ["nick in use", "nick invalid"]) {
		it(`goes back to the current nick on "${event}"`, function () {
			const {irc, network, client} = setup(true);

			irc.emit(event, {nick: "taken"});

			expect(network.nick).to.equal("me");
			expect(network.highlightRegex?.test("me: ping")).to.equal(true);
			expect(client.save.calledOnce).to.equal(true);
		});

		it(`keeps the wanted nick on "${event}" while still connecting`, function () {
			const {irc, network} = setup(false);

			irc.emit(event, {nick: "taken"});

			expect(network.nick).to.equal("taken");
		});
	}
});

import {expect} from "chai";
import sinon from "sinon";
import Network, {NetworkWithIrcFramework} from "../../../server/models/network.js";
import Chan from "../../../server/models/chan.js";
import Client from "../../../server/client.js";
import mute from "../../../server/plugins/inputs/mute.js";

describe("/mute", function () {
	it("does not list a channel as missing when its case differs", function () {
		const network = new Network({
			name: "net",
			host: "irc.example.com",
		}) as NetworkWithIrcFramework;
		const lobby = network.getLobby();
		network.channels.push(new Chan({name: "#foo"}));

		const pushMessage = sinon.stub(lobby, "pushMessage");
		const client = {emit: sinon.stub(), save: sinon.stub()} as unknown as Client;

		mute.input.call(client, network, lobby, "mute", ["#Foo", "#nope"]);

		const text: string = pushMessage.firstCall.args[1].text;
		expect(text).to.include("#nope");
		expect(text).to.not.include("#Foo");
	});

	it("matches channels with the server's casemapping", function () {
		const network = new Network({
			name: "net",
			host: "irc.example.com",
		}) as NetworkWithIrcFramework;
		network.createIrcFramework({} as Client);
		const lobby = network.getLobby();
		const chan = new Chan({name: "#{foo}"});
		network.channels.push(chan);

		const pushMessage = sinon.stub(lobby, "pushMessage");
		const client = {emit: sinon.stub(), save: sinon.stub()} as unknown as Client;

		mute.input.call(client, network, lobby, "mute", ["#[FOO]"]);

		expect(pushMessage.called).to.equal(false);
		expect(chan.muted).to.equal(true);
	});

	it("mutes the whole network from its lobby", function () {
		const network = new Network({
			name: "net",
			host: "irc.example.com",
			channels: [new Chan({name: "#a"}), new Chan({name: "#b"})],
		}) as NetworkWithIrcFramework;
		const client = {emit: sinon.stub(), save: sinon.stub()} as unknown as Client;

		mute.input.call(client, network, network.getLobby(), "mute", []);
		expect(network.channels.map((c) => c.muted)).to.deep.equal([true, true, true]);

		mute.input.call(client, network, network.getLobby(), "unmute", []);
		expect(network.channels.map((c) => c.muted)).to.deep.equal([false, false, false]);
	});
});

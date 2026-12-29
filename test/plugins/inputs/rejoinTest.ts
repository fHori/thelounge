import {expect} from "chai";
import sinon from "sinon";
import Network, {NetworkWithIrcFramework} from "../../../server/models/network.js";
import Chan from "../../../server/models/chan.js";
import Client from "../../../server/client.js";
import rejoin from "../../../server/plugins/inputs/rejoin.js";

describe("/rejoin", function () {
	it("joins again with the channel key", function () {
		const chan = new Chan({name: "#secret", key: "hunter2"});
		const network = new Network({
			host: "irc.example.com",
			channels: [chan],
		}) as NetworkWithIrcFramework;
		const irc = {part: sinon.stub(), join: sinon.stub()};
		Object.assign(network, {irc});

		rejoin.input.call({} as Client, network, chan, "rejoin", []);

		expect(irc.part.calledOnce).to.equal(true);
		expect(irc.join.calledOnceWithExactly("#secret", "hunter2")).to.equal(true);
	});
});

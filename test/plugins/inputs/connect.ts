import {expect} from "vitest";
import sinon from "sinon";
import Client from "../../../server/client.js";
import Network, {NetworkWithIrcFramework} from "../../../server/models/network.js";
import connect from "../../../server/plugins/inputs/connect.js";

describe("/connect", function () {
	it("checks the certificate of the server it connects to", function () {
		const connectToNetwork = sinon.stub();
		const network = new Network({host: "irc.example.com"}) as NetworkWithIrcFramework;

		connect.input.call(
			{connectToNetwork} as unknown as Client,
			network,
			network.getLobby(),
			"connect",
			["irc.test", "+6697"]
		);

		expect(connectToNetwork.firstCall.args[0]).to.deep.equal({
			host: "irc.test",
			port: "6697",
			tls: true,
			rejectUnauthorized: true,
		});
	});
});

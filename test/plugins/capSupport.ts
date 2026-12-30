import {expect} from "chai";
import {EventEmitter} from "events";
import NetworkInfo from "irc-framework/src/networkinfo.js";
import util from "../util";
import connection, {
	refreshAvailableCaps,
	refreshCapSupport,
} from "../../server/plugins/irc-events/connection";
import tagmsg from "../../server/plugins/irc-events/tagmsg";
import {ChanType} from "../../shared/types/chan";

// A server that sends its welcome and ISUPPORT before it acknowledges the
// capabilities asked for, rather than waiting for CAP END
describe("Capability support", function () {
	let irc: any;
	let network: ReturnType<typeof util.createNetwork>;
	let client: any;
	let options: any[];

	beforeEach(function () {
		client = util.createClient();
		options = [];
		client.on("network:options", (data: any) => options.push({...data.serverOptions}));

		irc = Object.assign(new EventEmitter(), {
			network: new NetworkInfo(),
			user: {nick: "test-user"},
		});
		network = util.createNetwork();
		network.userDisconnected = true;
		network.channels[0].type = ChanType.CHANNEL;

		connection.call(client, irc, network as any);
		tagmsg.call(client, irc, network as any);
	});

	function ack(...caps: string[]) {
		irc.network.cap.enabled.push(...caps);
		irc.emit("cap ack", {command: "ACK", capabilities: {}});
	}

	it("finds reply and typing support acknowledged after ISUPPORT", function () {
		irc.emit("server options", {options: {}, cap: []});
		expect(network.serverOptions.supportsTyping).to.be.false;
		expect(network.serverOptions.supportsReply).to.be.false;

		ack("message-tags", "away-notify");

		expect(network.serverOptions.supportsTyping).to.be.true;
		expect(network.serverOptions.supportsReply).to.be.true;
		expect(network.serverOptions.supportsAwayNotify).to.be.true;
		expect(options.at(-1)).to.include({supportsTyping: true, supportsReply: true});
	});

	it("doesn't tell the browser when nothing changed", function () {
		ack("message-tags");
		const sent = options.length;
		ack("server-time");
		expect(options.length).to.equal(sent);
	});

	it("drops support when the server withdraws message-tags", function () {
		ack("message-tags");
		irc.network.cap.enabled = [];
		irc.emit("cap del", {command: "DEL", capabilities: {}});

		expect(network.serverOptions.supportsTyping).to.be.false;
		expect(options.at(-1)).to.include({supportsTyping: false});
	});

	it("respects CLIENTTAGDENY", function () {
		irc.network.cap.enabled.push("message-tags");
		irc.network.options.CLIENTTAGDENY = ["*", "-typing"];

		refreshCapSupport(irc, network);

		expect(network.serverOptions.supportsTyping).to.be.true;
		expect(network.serverOptions.supportsReply).to.be.false;
	});

	it("shows typing once someone's typing arrives, whatever was advertised", function () {
		irc.emit("tagmsg", {
			nick: "other-user",
			ident: "ident",
			hostname: "example.com",
			target: "#test-channel",
			tags: {"+typing": "active"},
		});

		expect(network.serverOptions.supportsTyping).to.be.true;
		expect(options.at(-1)).to.include({supportsTyping: true});

		ack("server-time");
		expect(network.serverOptions.supportsTyping).to.be.true;

		irc.emit("cap del", {command: "DEL", capabilities: {}});
		expect(network.serverOptions.supportsTyping).to.be.false;
	});

	it("keeps typing seen arriving when an unrelated capability is withdrawn", function () {
		ack("message-tags", "away-notify");
		irc.network.options.CLIENTTAGDENY = ["typing"];
		refreshCapSupport(irc, network);
		expect(network.serverOptions.supportsTyping).to.be.false;

		irc.emit("tagmsg", {
			nick: "other-user",
			ident: "ident",
			hostname: "example.com",
			target: "#test-channel",
			tags: {"+typing": "active"},
		});
		expect(network.serverOptions.supportsTyping).to.be.true;

		irc.network.cap.enabled = ["message-tags"];
		irc.emit("cap del", {command: "DEL", capabilities: {}});
		expect(network.serverOptions.supportsTyping).to.be.true;
	});

	it("forgets typing and reply support when the connection closes", function () {
		ack("message-tags");
		expect(network.serverOptions.supportsTyping).to.be.true;

		irc.emit("socket close");

		expect(network.serverOptions.supportsTyping).to.be.false;
		expect(network.serverOptions.supportsReply).to.be.false;
		expect(network.typingObserved).to.be.false;
	});

	it("leaves out metadata a bouncer offers for a server without it", function () {
		const connected = {serverOptions: {availableCaps: [] as string[]}};
		const offer = (value: string) =>
			refreshAvailableCaps(
				{
					network: {
						cap: {
							available: new Map([
								["batch", ""],
								["draft/metadata-2", value],
							]),
						},
					},
				},
				connected
			);

		offer("before-connect,max-keys=0,max-value-bytes=1");
		expect(connected.serverOptions.availableCaps).to.deep.equal(["batch"]);
		expect(offer("before-connect,max-keys=20")).to.equal(true);
		expect(connected.serverOptions.availableCaps).to.include("draft/metadata-2");
	});
});

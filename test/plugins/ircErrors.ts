import {expect} from "vitest";
import sinon from "sinon";
import IrcFramework from "irc-framework";
import log from "../../server/log.js";
import Config from "../../server/config.js";
import Network from "../../server/models/network.js";
import STSPolicies from "../../server/plugins/sts.js";
import capHandler from "../../server/plugins/irc-events/cap.js";
import {containIrcErrors} from "../../server/plugins/ircErrors.js";
import util from "../util.js";

type Connection = {addReadBuffer(line: string): void; connect(options?: unknown): void};
type Args<T> = T extends (...args: infer A) => unknown ? A : never;

describe("Errors on an IRC connection", function () {
	let errorStub: sinon.SinonStub;

	beforeEach(function () {
		errorStub = sinon.stub(log, "error");
	});

	afterEach(function () {
		errorStub.restore();
	});

	function connectionOf(irc: unknown) {
		return (irc as {connection: Connection}).connection;
	}

	it("skips lines that can't be handled and carries on", function () {
		const irc = new IrcFramework.Client({});
		containIrcErrors(irc, "test");
		const seen: string[] = [];
		irc.on("privmsg", (data) => seen.push(data.message));

		for (const line of ["PRIVMSG", "NOTICE", "BATCH", ":srv 353"]) {
			expect(() => connectionOf(irc).addReadBuffer(line)).to.not.throw();
		}

		expect(errorStub.callCount).to.equal(4);
		connectionOf(irc).addReadBuffer(":x!x@h PRIVMSG bob :still here");
		expect(seen).to.deep.equal(["still here"]);
	});

	it("contains errors from our own handlers and limits what is logged", function () {
		const irc = new IrcFramework.Client({});
		containIrcErrors(irc, "test");
		irc.on("join", () => {
			throw new Error("handler");
		});

		for (let i = 0; i < 50; i++) {
			connectionOf(irc).addReadBuffer(":x!x@h JOIN #a");
		}

		expect(errorStub.callCount).to.equal(6);
	});

	it("reports a connection Node refuses to make", function () {
		const irc = new IrcFramework.Client({});
		const onConnectError = sinon.spy();
		containIrcErrors(irc, "test", onConnectError);

		irc.connect({host: "127.0.0.1", port: 99999, nick: "a"});
		expect(onConnectError.calledOnce).to.equal(true);
	});
});

describe("Network connection settings", function () {
	const client = () => util.createClient() as unknown as Args<Network["validate"]>[0];

	it("refuses ports that don't exist", function () {
		for (const port of [99999, -1, 1.5]) {
			expect(new Network({host: "a.test", port}).validate(client())).to.equal(false);
		}

		const proxy = {proxyEnabled: true, proxyHost: "b.test", proxyPort: 99999};
		expect(new Network({host: "a.test", port: 6667, ...proxy}).validate(client())).to.equal(
			false
		);
		expect(new Network({host: "a.test", port: 6667}).validate(client())).to.equal(true);
	});

	it("sends no WEBIRC password through a proxy", function () {
		const previous = Config.values.webirc;
		Config.values.webirc = {"irc.test": "secret"};
		const webClient = {config: {browser: {ip: "192.0.2.1", hostname: "h"}}} as Args<
			Network["createWebIrc"]
		>[0];

		try {
			const network = new Network({host: "irc.test"});
			expect(network.createWebIrc(webClient)?.password).to.equal("secret");
			network.proxyEnabled = true;
			expect(network.createWebIrc(webClient)).to.equal(null);
		} finally {
			Config.values.webirc = previous;
		}
	});
});

describe("Strict transport security policies", function () {
	function receive(sts: string, socket: object, attributes = {}) {
		const handlers: Record<string, (data: unknown) => void> = {};
		const irc = {
			on: (event: string, handler: (data: unknown) => void) => (handlers[event] = handler),
			connection: {transport: {socket}, end: sinon.spy()},
			connect: sinon.spy(),
			options: {},
		};
		const network = new Network({host: "sts.test", port: 6697, ...attributes});
		const args = [irc, network] as unknown as Args<typeof capHandler>;
		capHandler.apply(Object.assign(util.createClient(), {save() {}}) as never, args);
		handlers["cap ls"]({capabilities: {sts}});
		return {irc, network};
	}

	afterEach(function () {
		STSPolicies.update("sts.test", 0, 0);
		STSPolicies.refresh.cancel();
	});

	it("takes them only from a verified, direct connection", function () {
		const secure = {encrypted: true, authorized: true};

		receive("duration=100", {encrypted: true, authorized: false});
		expect(STSPolicies.get("sts.test")).to.equal(null);
		receive("duration=100", secure, {proxyEnabled: true});
		expect(STSPolicies.get("sts.test")).to.equal(null);
		receive("duration=100", secure);
		expect(STSPolicies.get("sts.test")?.port).to.equal(6697);
	});

	it("ignores an upgrade to a port that doesn't exist", function () {
		const bad = receive("port=99999", {encrypted: false}, {port: 6667});
		expect(bad.irc.connect.called).to.equal(false);
		expect(bad.network.port).to.equal(6667);
		expect(receive("port=6697", {}).irc.connect.calledOnce).to.equal(true);
	});
});

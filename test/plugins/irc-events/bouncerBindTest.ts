import {EventEmitter} from "events";
import {expect} from "vitest";
import IrcFramework from "irc-framework";
import Client from "../../../server/client.js";
import Config from "../../../server/config.js";
import Network, {type NetworkWithIrcFramework} from "../../../server/models/network.js";
import bouncerPlugin, {installBouncerBindHook} from "../../../server/plugins/irc-events/bouncer.js";
import {BOUNCER_NETWORKS_CAP} from "../../../server/plugins/bouncerAttrs.js";

function createMockTransport() {
	const written: string[] = [];

	class MockTransport extends EventEmitter {
		setEncoding() {
			return true;
		}
		isConnected() {
			return true;
		}
		connect() {
			this.emit("open");
		}
		writeLine(line: string, cb?: () => void) {
			written.push(line);
			cb?.();
			return true;
		}
		close() {
			this.emit("close");
		}
		disposeSocket() {}
	}

	return {MockTransport, written};
}

describe("bouncer pre-CAP END binding", function () {
	it("sends BOUNCER BIND <netid> right before CAP END for SASL with integer netid", function () {
		const {MockTransport, written} = createMockTransport();
		const irc = new IrcFramework.Client({
			transport: MockTransport,
			auto_reconnect: false,
		});
		irc.requestCap([BOUNCER_NETWORKS_CAP]);

		let netId = "1";
		installBouncerBindHook(irc, () => netId);

		irc.connect({
			transport: MockTransport,
			auto_reconnect: false,
			host: "bouncer.example",
			port: 6697,
			nick: "alice",
			username: "alice",
			gecos: "alice",
			account: {account: "alice@thelounge", password: "secret"},
		});

		const transport = irc.connection.transport as EventEmitter;
		transport.emit("line", `:bouncer CAP * LS :${BOUNCER_NETWORKS_CAP} sasl=PLAIN batch`);
		transport.emit("line", `:bouncer CAP * ACK :${BOUNCER_NETWORKS_CAP} sasl batch`);
		transport.emit("line", "AUTHENTICATE +");
		transport.emit("line", ":bouncer 903 * :SASL authentication successful");

		const bindIndex = written.indexOf("BOUNCER BIND 1");
		const capEndIndex = written.indexOf("CAP END");
		expect(bindIndex).to.be.greaterThan(-1);
		expect(capEndIndex).to.equal(bindIndex + 1);

		// Reconnecting resets bindSent and picks up string netid
		netId = "libera";
		written.length = 0;
		irc.connect({
			transport: MockTransport,
			auto_reconnect: false,
			host: "bouncer.example",
			port: 6697,
			nick: "alice",
			username: "alice",
			gecos: "alice",
			account: {account: "alice@thelounge", password: "secret"},
		});
		const transport2 = irc.connection.transport as EventEmitter;
		transport2.emit("line", `:bouncer CAP * LS :${BOUNCER_NETWORKS_CAP} sasl=PLAIN batch`);
		transport2.emit("line", `:bouncer CAP * ACK :${BOUNCER_NETWORKS_CAP} sasl batch`);
		transport2.emit("line", "AUTHENTICATE +");
		transport2.emit("line", ":bouncer 903 * :SASL authentication successful");

		const bind2 = written.indexOf("BOUNCER BIND libera");
		const capEnd2 = written.indexOf("CAP END");
		expect(bind2).to.be.greaterThan(-1);
		expect(capEnd2).to.equal(bind2 + 1);
	});

	it("sends BOUNCER BIND <netid> right before CAP END for PASS auth", function () {
		const {MockTransport, written} = createMockTransport();
		const irc = new IrcFramework.Client({
			transport: MockTransport,
			auto_reconnect: false,
		});
		irc.requestCap([BOUNCER_NETWORKS_CAP]);

		installBouncerBindHook(irc, () => "42");

		irc.connect({
			transport: MockTransport,
			auto_reconnect: false,
			host: "bouncer.example",
			port: 6697,
			nick: "alice",
			username: "alice@thelounge",
			password: "alice@thelounge:secret",
			gecos: "alice",
			account: {},
		});

		const transport = irc.connection.transport as EventEmitter;
		transport.emit("line", `:bouncer CAP * LS :${BOUNCER_NETWORKS_CAP} batch`);
		transport.emit("line", `:bouncer CAP * ACK :${BOUNCER_NETWORKS_CAP} batch`);

		const bindIndex = written.indexOf("BOUNCER BIND 42");
		const capEndIndex = written.indexOf("CAP END");
		expect(bindIndex).to.be.greaterThan(-1);
		expect(capEndIndex).to.equal(bindIndex + 1);
	});

	it("does not send BOUNCER BIND when SASL fails or capability is absent", function () {
		const {MockTransport, written} = createMockTransport();
		const irc = new IrcFramework.Client({
			transport: MockTransport,
			auto_reconnect: false,
		});
		irc.requestCap([BOUNCER_NETWORKS_CAP]);
		installBouncerBindHook(irc, () => "1");

		irc.connect({
			transport: MockTransport,
			auto_reconnect: false,
			host: "bouncer.example",
			port: 6697,
			nick: "alice",
			username: "alice",
			gecos: "alice",
			account: {account: "alice@thelounge", password: "bad"},
		});

		const transport = irc.connection.transport as EventEmitter;
		transport.emit("line", `:bouncer CAP * LS :${BOUNCER_NETWORKS_CAP} sasl=PLAIN`);
		transport.emit("line", `:bouncer CAP * ACK :${BOUNCER_NETWORKS_CAP} sasl`);
		transport.emit("line", "AUTHENTICATE +");
		transport.emit("line", ":bouncer 904 * :SASL authentication failed");

		expect(written).to.not.include("BOUNCER BIND 1");
		expect(written).to.include("CAP END");
	});

	it("verifies BOUNCER_NETID ISUPPORT token and warns on mismatch", function () {
		const wasPublic = Config.values.public;
		Config.values.public = false;

		try {
			const irc = Object.assign(new EventEmitter(), {
				network: {cap: {isEnabled: (cap: string) => cap === BOUNCER_NETWORKS_CAP}},
			});
			const network = new Network({
				host: "bouncer.example",
				bouncerUuid: "b-1",
				bouncerNetId: "2",
			});
			const client = {
				idMsg: 1,
				messageStorage: [],
				emit() {},
			} as unknown as Client;

			bouncerPlugin.apply(client, [
				irc as unknown as NetworkWithIrcFramework["irc"],
				network as unknown as NetworkWithIrcFramework,
			]);

			irc.emit("server options", {options: {BOUNCER_NETID: "2"}});
			expect(network.getLobby().messages).to.have.lengthOf(0);

			irc.emit("server options", {options: {BOUNCER_NETID: "99"}});
			expect(network.getLobby().messages).to.have.lengthOf(1);
			expect(network.getLobby().messages[0].text).to.include("unexpected network ID");
		} finally {
			Config.values.public = wasPublic;
		}
	});

	it("auto-detects soju.im/bouncer-networks on non-managed networks unless already configured", function () {
		const wasPublic = Config.values.public;
		Config.values.public = false;

		try {
			const available = new Map<string, string>([[BOUNCER_NETWORKS_CAP, ""]]);
			const irc = Object.assign(new EventEmitter(), {
				network: {cap: {available, isEnabled: () => false}},
			});
			const network = new Network({
				name: "SojuTest",
				host: "soju.local",
				port: 6668,
			});
			const emitted: Array<{event: string; data: unknown}> = [];
			const bouncers: Array<{host: string; port: number}> = [];
			const client = {
				idMsg: 1,
				messageStorage: [],
				bouncers,
				emit(event: string, data: unknown) {
					emitted.push({event, data});
				},
			} as unknown as Client;

			bouncerPlugin.apply(client, [
				irc as unknown as NetworkWithIrcFramework["irc"],
				network as unknown as NetworkWithIrcFramework,
			]);

			irc.emit("registered");
			expect(network.bouncerDetected).to.equal(true);
			expect(emitted).to.deep.equal([
				{event: "network:bouncer-detected", data: {network: network.uuid, detected: true}},
			]);

			// Clears on socket close
			irc.emit("socket close");
			expect(network.bouncerDetected).to.equal(false);

			// Suppressed when matching bouncer already exists
			bouncers.push({host: "soju.local", port: 6668});
			irc.emit("registered");
			expect(network.bouncerDetected).to.equal(false);
		} finally {
			Config.values.public = wasPublic;
		}
	});
});

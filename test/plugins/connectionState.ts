import {EventEmitter} from "events";
import net, {type AddressInfo} from "net";
import {expect} from "vitest";
import sinon from "sinon";
import IrcFramework from "irc-framework";
import type Client from "../../server/client.js";
import Network, {type NetworkWithIrcFramework} from "../../server/models/network.js";
import connectionEvents from "../../server/plugins/irc-events/connection.js";
import {useFakeTimers} from "../fixtures/fakeTimers.js";

type TestIrc = EventEmitter & {
	connected: boolean;
	options: Record<string, unknown>;
	connect(): void;
	quit(message: string): void;
	connection: {requested_disconnect: boolean; end(): void};
};

function createIrc(options: Record<string, unknown>) {
	return new (IrcFramework as unknown as {Client: new (options: unknown) => TestIrc}).Client({
		nick: "tester",
		...options,
	});
}

const once = (emitter: EventEmitter, event: string) =>
	new Promise<unknown>((resolve) => emitter.once(event, resolve));

async function listen(onSocket: (socket: net.Socket) => void) {
	const sockets: net.Socket[] = [];
	const server = net.createServer((socket) => {
		sockets.push(socket);
		socket.on("error", () => {});
		onSocket(socket);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

	return {
		port: (server.address() as AddressInfo).port,
		close() {
			sockets.forEach((socket) => socket.destroy());
			server.close();
		},
	};
}

describe("IRC connection state", function () {
	it("reports the close of a connection replaced by connect()", async function () {
		const server = await listen(() => {});
		const irc = createIrc({host: "127.0.0.1", port: server.port, auto_reconnect: false});
		const closed = sinon.spy();
		irc.on("socket close", closed);

		try {
			irc.connect();
			await once(irc, "socket connected");

			irc.connect();
			expect(closed.callCount).to.equal(1);
			expect(irc.connected).to.equal(false);

			await once(irc, "socket connected");
			expect(irc.connected).to.equal(true);
			expect(closed.callCount).to.equal(1);
		} finally {
			irc.connection.end();
			server.close();
		}
	});

	it("tries again after a SOCKS proxy refuses the connection", async function () {
		const server = await listen((socket) => socket.destroy());
		const irc = createIrc({
			host: "192.0.2.1",
			auto_reconnect: true,
			socks: {host: "127.0.0.1", port: server.port},
		});

		try {
			const closed = once(irc, "socket close");
			const reconnecting = once(irc, "reconnecting");
			irc.connect();

			expect(await closed).to.be.an.instanceOf(Error);
			await reconnecting;
		} finally {
			irc.connection.end();
			server.close();
		}
	});

	it("cancels a SOCKS handshake on disconnect", async function () {
		let answer = () => {};

		let ended: Promise<unknown> = Promise.resolve();
		const greeted = new EventEmitter();
		const server = await listen((socket) => {
			ended = new Promise((resolve) => socket.once("close", resolve));
			socket.once("data", () => {
				answer = () => {
					socket.write(Buffer.from([5, 0]));
					socket.once("data", () =>
						socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
					);
				};

				greeted.emit("greeted");
			});
		});
		const irc = createIrc({
			host: "192.0.2.1",
			auto_reconnect: true,
			socks: {host: "127.0.0.1", port: server.port},
		});
		const connected = sinon.spy();
		const reconnecting = sinon.spy();
		irc.on("socket connected", connected);
		irc.on("reconnecting", reconnecting);

		try {
			const waiting = once(greeted, "greeted");
			irc.connect();
			await waiting;

			const closed = once(irc, "close");
			irc.quit("bye");
			await closed;

			// The proxy answers after all: its connection is dropped
			answer();
			await ended;
			expect(connected.called).to.equal(false);
			expect(reconnecting.called).to.equal(false);
			expect(irc.connected).to.equal(false);
		} finally {
			server.close();
		}
	});

	it("doesn't carry queued commands and joins into the next connection", function () {
		const clock = useFakeTimers();

		try {
			const irc = Object.assign(new EventEmitter(), {
				raw() {},
				options: {},
				user: {},
				network: {
					options: {},
					supportsTag: () => false,
					cap: {enabled: [], available: new Map(), isEnabled: () => false},
				},
			});
			const network = new Network({
				host: "irc.example.com",
				nick: "tester",
				commands: ["/one", "/two", "/three"],
			});
			network.irc = irc as unknown as Network["irc"];
			const sent: string[] = [];
			const client = {
				networks: [network],
				attachedClients: {},
				messageStorage: [],
				idMsg: 1,
				emit() {},
				save() {},
				input: ({text}: {text: string}) => sent.push(text),
			};
			connectionEvents.call(
				client as unknown as Client,
				irc as unknown as NetworkWithIrcFramework["irc"],
				network as NetworkWithIrcFramework
			);

			irc.emit("registered");
			clock.tick(1500);
			irc.emit("socket close");
			clock.tick(5000);
			expect(sent).to.deep.equal(["/one"]);

			irc.emit("registered");
			clock.tick(20000);
			expect(sent).to.deep.equal(["/one", "/one", "/two", "/three"]);
		} finally {
			clock.restore();
		}
	});
});

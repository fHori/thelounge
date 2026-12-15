import {EventEmitter} from "events";
import {expect} from "chai";
import IrcFramework from "irc-framework";
import {installBouncerBindHook} from "../../../server/plugins/irc-events/bouncer.js";
import {BOUNCER_NETWORKS_CAP} from "../../../server/plugins/bouncerAttrs.js";

// Wire order of the steps before CAP END: BOUNCER BIND, ISUPPORT, AWAY.

function connect(options: Record<string, unknown>, setup?: (irc: IrcFramework.Client) => void) {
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

	const irc = new IrcFramework.Client({transport: MockTransport, auto_reconnect: false});
	setup?.(irc);
	irc.connect({
		transport: MockTransport,
		auto_reconnect: false,
		host: "irc.example",
		port: 6667,
		nick: "alice",
		username: "alice",
		gecos: "alice",
		account: {},
		...options,
	});

	const transport = irc.connection.transport as EventEmitter;
	const recv = (line: string) => transport.emit("line", line);

	// From the CAP REQ on: what we said after the server's CAP LS
	const sent = () => written.slice(written.findIndex((l) => l.startsWith("CAP REQ")));

	return {irc, written, recv, sent};
}

const ISUPPORT_BURST = [
	":ergo.test BATCH +1 draft/isupport",
	"@batch=1 :ergo.test 005 * AWAYLEN=10 NICKLEN=32 :are supported by this server",
	"@batch=1 :ergo.test 005 * NETWORK=ZenithNet :are supported by this server",
	":ergo.test BATCH -1",
];

describe("registration before CAP END", function () {
	it("sends AWAY right before CAP END with draft/pre-away", function () {
		const {recv, sent} = connect({enable_pre_away: true, away_message: "gone\r\nfishing"});

		recv(":ergo.test CAP * LS :batch draft/pre-away server-time");
		recv(":ergo.test CAP * ACK :batch draft/pre-away server-time");

		expect(sent()).to.deep.equal([
			"CAP REQ :batch draft/pre-away server-time",
			"AWAY :gone fishing",
			"CAP END",
		]);
	});

	it("asks for nothing and sends no AWAY while the switch is off", function () {
		const {recv, sent} = connect({away_message: "gone"});

		recv(":ergo.test CAP * LS :batch draft/pre-away draft/extended-isupport");
		recv(":ergo.test CAP * ACK :batch");

		expect(sent()).to.deep.equal(["CAP REQ :batch", "CAP END"]);
	});

	it("sends no AWAY when there is no reason (a browser is open)", function () {
		const {irc, recv, sent} = connect({enable_pre_away: true, away_message: () => ""});

		recv(":ergo.test CAP * LS :draft/pre-away");
		recv(":ergo.test CAP * ACK :draft/pre-away");

		expect(sent()).to.deep.equal(["CAP REQ :draft/pre-away", "CAP END"]);
		expect(irc.network.pre_away).to.equal(null);
	});

	it("waits for the ISUPPORT batch, then clamps AWAY to AWAYLEN", function () {
		const {irc, recv, sent} = connect({
			enable_pre_away: true,
			enable_extended_isupport: true,
			away_message: "away for the weekend",
		});
		const options: unknown[] = [];
		irc.on("server options", (event) => options.push(event));

		recv(":ergo.test CAP * LS :batch draft/extended-isupport draft/pre-away");
		recv(":ergo.test CAP * ACK :batch draft/extended-isupport draft/pre-away");

		expect(sent()).to.deep.equal([
			"CAP REQ :batch draft/extended-isupport draft/pre-away",
			"ISUPPORT",
		]);

		ISUPPORT_BURST.forEach(recv);

		// Read before 001, from 005 lines aimed at "*"
		expect(irc.network.options.AWAYLEN).to.equal("10");
		expect((irc.network as unknown as {name: string}).name).to.equal("ZenithNet");
		expect(options).to.have.lengthOf(2);
		expect(sent().slice(2)).to.deep.equal(["AWAY :away for t", "CAP END"]);
		expect(irc.network.pre_away).to.equal("away for t");
	});

	it("ends the ISUPPORT wait on a quiet line without batch", function () {
		vi.useFakeTimers();

		try {
			const {irc, recv, sent} = connect({enable_extended_isupport: true});

			recv(":ergo.test CAP * LS :draft/extended-isupport");
			recv(":ergo.test CAP * ACK :draft/extended-isupport");
			recv(":ergo.test 005 * AWAYLEN=390 :are supported by this server");

			expect(sent()).to.deep.equal(["CAP REQ :draft/extended-isupport", "ISUPPORT"]);
			vi.advanceTimersByTime(600);
			expect(sent()).to.deep.equal([
				"CAP REQ :draft/extended-isupport",
				"ISUPPORT",
				"CAP END",
			]);
			expect(irc.network.options.AWAYLEN).to.equal("390");
		} finally {
			vi.useRealTimers();
		}
	});

	it("gives up on a server that never answers ISUPPORT", function () {
		vi.useFakeTimers();

		try {
			const {recv, sent} = connect({enable_extended_isupport: true});

			recv(":ergo.test CAP * LS :batch draft/extended-isupport");
			recv(":ergo.test CAP * ACK :batch draft/extended-isupport");
			vi.advanceTimersByTime(4900);
			expect(sent()).to.not.include("CAP END");
			vi.advanceTimersByTime(200);
			expect(sent().at(-1)).to.equal("CAP END");
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not send CAP END on a new connection for a step of the old one", function () {
		vi.useFakeTimers();

		try {
			const first = connect({enable_extended_isupport: true});
			first.recv(":ergo.test CAP * LS :batch draft/extended-isupport");
			first.recv(":ergo.test CAP * ACK :batch draft/extended-isupport");

			// The socket drops and a new connection starts before the reply
			(first.irc.connection as unknown as EventEmitter).emit("connecting");
			vi.advanceTimersByTime(6000);
			expect(first.written).to.not.include("CAP END");
		} finally {
			vi.useRealTimers();
		}
	});

	it("orders SASL, BOUNCER BIND, ISUPPORT, AWAY, CAP END on a bound bouncer connection", function () {
		const {recv, sent} = connect(
			{
				enable_pre_away: true,
				enable_extended_isupport: true,
				away_message: "detached",
				account: {account: "alice", password: "secret"},
			},
			(irc) => {
				irc.requestCap([BOUNCER_NETWORKS_CAP]);
				installBouncerBindHook(irc, () => "3");
			}
		);

		recv(
			`:soju CAP * LS :batch sasl=PLAIN draft/extended-isupport draft/pre-away ${BOUNCER_NETWORKS_CAP}`
		);
		recv(
			`:soju CAP * ACK :batch sasl draft/extended-isupport draft/pre-away ${BOUNCER_NETWORKS_CAP}`
		);
		recv("AUTHENTICATE +");
		recv(":soju 903 alice :SASL authentication successful");
		ISUPPORT_BURST.forEach(recv);

		expect(sent()).to.deep.equal([
			`CAP REQ :batch sasl draft/extended-isupport draft/pre-away ${BOUNCER_NETWORKS_CAP}`,
			"AUTHENTICATE PLAIN",
			"AUTHENTICATE " + Buffer.from("alice\0alice\0secret").toString("base64"),
			"BOUNCER BIND 3",
			"ISUPPORT",
			"AWAY :detached",
			"CAP END",
		]);
	});

	it("sends one CAP END when the server answers SASL more than once", function () {
		const {written, recv} = connect({
			enable_pre_away: true,
			away_message: "x",
			account: {account: "alice", password: "secret"},
		});

		recv(":ergo.test CAP * LS :sasl=PLAIN draft/pre-away");
		recv(":ergo.test CAP * ACK :sasl draft/pre-away");
		recv("AUTHENTICATE +");
		recv(":ergo.test 904 alice :SASL authentication failed");
		recv(":ergo.test 906 alice :SASL authentication aborted");

		expect(written.filter((l) => l === "CAP END")).to.have.lengthOf(1);
		expect(written.filter((l) => l.startsWith("AWAY"))).to.have.lengthOf(1);
	});
});

describe("CAP NEW", function () {
	it("requests only wanted caps, and nothing when none are", function () {
		const {written, recv} = connect({});

		recv(":ergo.test CAP * LS :batch");
		recv(":ergo.test CAP * ACK :batch");
		recv(":ergo.test 001 alice :Welcome");

		written.length = 0;
		recv(":ergo.test CAP * NEW :draft/event-playback");
		expect(written).to.deep.equal([]);

		recv(":ergo.test CAP * NEW :draft/event-playback away-notify");
		expect(written).to.deep.equal(["CAP REQ :away-notify"]);
	});
});

import {expect} from "chai";
import IrcFramework from "irc-framework";
import {EventEmitter} from "events";
import {detectServerSoftware, versionFromMyInfo} from "../../server/plugins/serverSoftware.js";
import {preferChathistory} from "../../server/plugins/chathistory.js";

const caps = (list: string) => new Map(list.split(" ").map((c) => [c.split("=")[0], ""]));

// CAP LS as each one sent it (trimmed), 2026-12-15
const ERGO =
	"account-tag batch draft/chathistory draft/event-playback ergo.chat/nope server-time znc.in/playback znc.in/self-message";
const SOJU = "batch draft/chathistory soju.im/bouncer-networks soju.im/read server-time";
const ZNC = "batch server-time znc.in/batch znc.in/self-message znc.in/server-time-iso";
const ZNC_IRCV3 = `${ZNC} draft/chathistory soju.im/bouncer-networks znc.in/playback`;

describe("server software", function () {
	it("names Ergo from its 004 version", function () {
		expect(detectServerSoftware(caps(ERGO), "ergo-2.19.1-63c743a70644f0f1")).to.deep.equal({
			bouncer: null,
			server: "ergo-2.19.1-63c743a70644f0f1",
		});
	});

	it("names Ergo from its caps alone", function () {
		expect(detectServerSoftware(caps(ERGO))).to.deep.equal({bouncer: null, server: "ergo"});
	});

	it("names soju, which hides the server behind it", function () {
		expect(detectServerSoftware(caps(SOJU), "soju")).to.deep.equal({
			bouncer: "soju",
			server: null,
		});
		// Its 004 is enough without the soju.im caps
		expect(detectServerSoftware(caps("batch"), "soju").bouncer).to.equal("soju");
	});

	it("names ZNC and the server behind it", function () {
		expect(detectServerSoftware(caps(ZNC), "solanum-1.0")).to.deep.equal({
			bouncer: "znc",
			server: "solanum-1.0",
		});
	});

	it("names ZNC with the znc-ircv3 modules as ZNC, not soju", function () {
		expect(detectServerSoftware(caps(ZNC_IRCV3)).bouncer).to.equal("znc");
	});
});

function capRequests(lsLines: string[]) {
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

	// As Network does: options in the constructor, connect() without any
	const irc = new IrcFramework.Client({
		transport: MockTransport,
		auto_reconnect: false,
		cap_request_filter: preferChathistory,
		host: "irc.example",
		port: 6697,
		nick: "alice",
		username: "alice",
		gecos: "alice",
	} as ConstructorParameters<typeof IrcFramework.Client>[0]);
	irc.requestCap(["znc.in/playback", "draft/chathistory", "chathistory"]);
	irc.connect();

	const transport = irc.connection.transport as EventEmitter;
	lsLines.forEach((line) => transport.emit("line", line));

	return written
		.find((line) => line.startsWith("CAP REQ"))
		?.slice("CAP REQ :".length)
		.split(" ");
}

describe("capability request filter", function () {
	it("asks Ergo for chathistory and not znc.in/playback", function () {
		const requested = capRequests([
			":ergo.test CAP * LS * :account-tag batch draft/chathistory",
			`:ergo.test CAP * LS :${ERGO}`,
		]);

		expect(requested).to.include("draft/chathistory");
		expect(requested).not.to.include("znc.in/playback");
	});

	it("asks stock ZNC for znc.in/playback", function () {
		const requested = capRequests([`:irc.znc.in CAP unknown-nick LS :${ZNC} znc.in/playback`]);

		expect(requested).to.include("znc.in/playback");
		expect(requested).not.to.include("draft/chathistory");
	});

	it("finds the version in a 004", function () {
		const version = "example-irc-1.0.0";
		expect(versionFromMyInfo(["me", "irc.example.com", version, "iosw", "bkl"])).to.equal(
			version
		);
		// All in one parameter
		expect(versionFromMyInfo(["me", `irc.example.com ${version} iosw bkl`])).to.equal(version);
		expect(versionFromMyInfo(["me", "irc.example.com"])).to.equal(undefined);
		expect(versionFromMyInfo(["me"])).to.equal(undefined);
	});
});

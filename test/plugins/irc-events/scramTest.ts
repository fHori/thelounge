import {EventEmitter} from "events";
import crypto from "node:crypto";
import {createRequire} from "node:module";
import {expect} from "chai";
import IrcFramework from "irc-framework";

const require = createRequire(import.meta.url);
const ScramSha256 = require("irc-framework/src/sasl/scram") as new (
	username: string,
	password: string,
	nonce?: string
) => {
	start(): string;
	respond(serverFirst: string): string;
	verify(serverFinal: string): boolean;
};

// RFC 7677, section 3
const RFC = {
	user: "user",
	password: "pencil",
	clientNonce: "rOprNGfwEbeRWgbNEkqO",
	clientFirst: "n,,n=user,r=rOprNGfwEbeRWgbNEkqO",
	serverFirst:
		"r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096",
	clientFinal:
		"c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=",
	serverFinal: "v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=",
};

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64").toString("utf8");

// The server half, written separately from the client code under test
function scramServer(password: string, salt: Buffer, iterations: number) {
	const salted = crypto.pbkdf2Sync(password, salt, iterations, 32, "sha256");
	const hmac = (key: Buffer, data: string) =>
		crypto.createHmac("sha256", key).update(data).digest();
	const clientKey = hmac(salted, "Client Key");
	const storedKey = crypto.createHash("sha256").update(clientKey).digest();
	const serverKey = hmac(salted, "Server Key");
	let authMessage = "";

	return {
		first(clientFirst: string) {
			const bare = clientFirst.slice(3);
			const nonce = /r=([^,]*)/.exec(bare)![1] + "srv";
			const serverFirst = `r=${nonce},s=${salt.toString("base64")},i=${iterations}`;
			authMessage = bare + "," + serverFirst;
			return serverFirst;
		},
		final(clientFinal: string) {
			const withoutProof = clientFinal.replace(/,p=.*$/, "");
			authMessage += "," + withoutProof;
			const proof = Buffer.from(/p=(.*)$/.exec(clientFinal)![1], "base64");
			const signature = hmac(storedKey, authMessage);
			const recovered = Buffer.from(proof.map((b, i) => b ^ signature[i]));
			const ok = crypto.createHash("sha256").update(recovered).digest().equals(storedKey);
			return {ok, serverFinal: "v=" + hmac(serverKey, authMessage).toString("base64")};
		},
	};
}

function connect(account: string, password: string) {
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
	irc.connect({
		transport: MockTransport,
		auto_reconnect: false,
		host: "irc.example",
		port: 6667,
		nick: "alice",
		username: "alice",
		gecos: "alice",
		sasl_mechanism: "SCRAM-SHA-256",
		account: {account, password},
	});

	const transport = irc.connection.transport as EventEmitter;
	const recv = (line: string) => transport.emit("line", line);

	// Joins what we sent in AUTHENTICATE lines since `from`
	const authPayload = (from: number) => {
		const lines = written.slice(from).filter((l) => l.startsWith("AUTHENTICATE "));
		return unb64(
			lines
				.map((l) => l.slice("AUTHENTICATE ".length))
				.filter((l) => l !== "+")
				.join("")
		);
	};

	recv(":ergo.test CAP * LS :sasl=PLAIN,EXTERNAL,SCRAM-SHA-256");
	recv(":ergo.test CAP * ACK :sasl");

	return {irc, written, recv, authPayload};
}

describe("SASL SCRAM-SHA-256", function () {
	it("matches the RFC 7677 test vector", function () {
		const scram = new ScramSha256(RFC.user, RFC.password, RFC.clientNonce);

		expect(scram.start()).to.equal(RFC.clientFirst);
		expect(scram.respond(RFC.serverFirst)).to.equal(RFC.clientFinal);
		expect(scram.verify(RFC.serverFinal)).to.equal(true);
		expect(scram.verify("v=" + Buffer.alloc(32).toString("base64"))).to.equal(false);
		expect(scram.verify("e=other-error")).to.equal(false);
	});

	it("escapes , and = in the user name", function () {
		expect(new ScramSha256("a,b=c", "x", "n").start()).to.equal("n,,n=a=2Cb=3Dc,r=n");
	});

	it("refuses a server nonce that does not extend ours", function () {
		const scram = new ScramSha256("u", "p", "abc");
		scram.start();
		expect(() => scram.respond("r=xyz,s=AAAA,i=4096")).to.throw();
		expect(() => scram.respond("r=abc,s=AAAA,i=4096")).to.throw();
	});

	it("signs in against a server and checks its signature", function () {
		const {written, recv, authPayload} = connect("alice", "hunter2");
		const server = scramServer("hunter2", crypto.randomBytes(16), 4096);

		expect(written.at(-1)).to.equal("AUTHENTICATE SCRAM-SHA-256");
		recv("AUTHENTICATE +");

		let mark = written.length - 1;
		const clientFirst = authPayload(mark);
		expect(clientFirst).to.match(/^n,,n=alice,r=[A-Za-z0-9+/]+$/);

		mark = written.length;
		recv("AUTHENTICATE " + b64(server.first(clientFirst)));
		const {ok, serverFinal} = server.final(authPayload(mark));
		expect(ok).to.equal(true);

		recv("AUTHENTICATE " + b64(serverFinal));
		expect(written.at(-1)).to.equal("AUTHENTICATE +");

		recv(":ergo.test 900 alice alice!a@h alice :You are now logged in as alice");
		recv(":ergo.test 903 alice :SASL authentication successful");
		expect(written.at(-1)).to.equal("CAP END");
	});

	it("aborts with AUTHENTICATE * on a wrong server signature", function () {
		const {irc, written, recv, authPayload} = connect("alice", "hunter2");
		// A server that does not know the password
		const server = scramServer("other", crypto.randomBytes(16), 4096);
		const failures: string[] = [];
		irc.on("sasl failed", (event: {reason: string}) => failures.push(event.reason));

		recv("AUTHENTICATE +");
		const clientFirst = authPayload(written.length - 1);
		recv("AUTHENTICATE " + b64(server.first(clientFirst)));
		recv("AUTHENTICATE " + b64(server.final(authPayload(written.length - 1)).serverFinal));

		expect(written.at(-1)).to.equal("AUTHENTICATE *");
		expect(failures).to.deep.equal(["server_signature_mismatch"]);

		recv(":ergo.test 906 alice :SASL authentication aborted");
		expect(written.at(-1)).to.equal("CAP END");
	});

	it("fails a success reply that skipped the server signature", function () {
		const {irc, recv} = connect("alice", "hunter2");
		const failures: string[] = [];
		irc.on("sasl failed", (event: {reason: string}) => failures.push(event.reason));

		recv("AUTHENTICATE +");
		recv(":ergo.test 903 alice :SASL authentication successful");
		expect(failures).to.deep.equal(["server_signature_missing"]);
	});

	it("sends and reads payloads in 400-byte AUTHENTICATE lines", function () {
		// client-first is "n,,n=<user>,r=<24-char nonce>": 300 bytes encodes to 400
		const user = "u".repeat(300 - "n,,n=,r=".length - 24);
		const {written, recv} = connect(user, "pw");

		recv("AUTHENTICATE +");
		const lines = written.slice(written.indexOf("AUTHENTICATE SCRAM-SHA-256") + 1);
		expect(lines.map((l) => l.length - "AUTHENTICATE ".length)).to.deep.equal([400, 1]);
		expect(lines[1]).to.equal("AUTHENTICATE +");

		// The server's reply split the same way is joined before reading
		const longUser = "v".repeat(600);
		const {written: w2, recv: recv2, authPayload} = connect(longUser, "pw");
		recv2("AUTHENTICATE +");
		const first = authPayload(w2.indexOf("AUTHENTICATE SCRAM-SHA-256") + 1);
		const sentLines = w2.filter((l) => l.startsWith("AUTHENTICATE ") && l.length > 30);
		expect(sentLines[0].length - "AUTHENTICATE ".length).to.equal(400);

		const server = scramServer("pw", Buffer.alloc(300, 7), 4096);
		const serverFirst = b64(server.first(first));
		expect(serverFirst.length).to.be.greaterThan(400);
		const mark = w2.length;
		recv2("AUTHENTICATE " + serverFirst.slice(0, 400));
		expect(w2.length).to.equal(mark);
		recv2("AUTHENTICATE " + serverFirst.slice(400));
		expect(server.final(authPayload(mark)).ok).to.equal(true);
	});
});

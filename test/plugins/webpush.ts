import crypto from "node:crypto";
import http from "node:http";
import {expect} from "vitest";
import sinon from "sinon";
import log from "../../server/log.js";
import WebPush, {isAllowedPushEndpoint} from "../../server/plugins/webpush.js";
import {exemptAddresses} from "../../server/plugins/publicAddress.js";

describe("isAllowedPushEndpoint", function () {
	it("accepts https endpoints on public hosts", function () {
		for (const endpoint of [
			"https://updates.push.services.mozilla.com/wpush/v2/abc",
			"https://fcm.googleapis.com/fcm/send/abc",
			"https://93.184.216.34/push",
			"https://[2606:4700:4700::1111]/push",
			"https://172.15.0.1/push",
			"https://172.32.0.1/push",
			"https://100.128.0.1/push",
		]) {
			expect(isAllowedPushEndpoint(endpoint), endpoint).to.be.true;
		}
	});

	it("rejects anything that is not https", function () {
		for (const endpoint of [
			"http://updates.push.services.mozilla.com/wpush/v2/abc",
			"ftp://example.com/push",
			"not a url",
			"",
		]) {
			expect(isAllowedPushEndpoint(endpoint), endpoint).to.be.false;
		}
	});

	it("rejects local and private hosts", function () {
		for (const endpoint of [
			"https://localhost/push",
			"https://push.localhost/push",
			"https://127.0.0.1/push",
			"https://10.1.2.3/push",
			"https://169.254.169.254/latest/meta-data/",
			"https://192.168.1.1/push",
			"https://[::1]/push",
			"https://[fd00::1]/push",
			"https://[::ffff:10.0.0.1]/push",
			"https://[64:ff9b::10.0.0.1]/push",
		]) {
			expect(isAllowedPushEndpoint(endpoint), endpoint).to.be.false;
		}
	});
});

describe("WebPush.pushSingle", function () {
	let server: http.Server;
	let port: number;
	let requests: string[];
	let logStubs: sinon.SinonStub[];

	beforeAll(function () {
		logStubs = [sinon.stub(log, "warn"), sinon.stub(log, "error"), sinon.stub(log, "info")];

		return new Promise<void>((resolve) => {
			server = http.createServer((req, res) => {
				requests.push(req.url || "");
				// Every push connects anew, so each one goes through the address check
				res.setHeader("Connection", "close");

				if (req.url === "/redirect") {
					res.writeHead(302, {Location: "/target"});
				} else if (req.url === "/gone") {
					res.writeHead(410);
				} else if (req.url === "/busy") {
					res.writeHead(429);
				}

				res.end();
			});
			server.listen(0, "127.0.0.1", () => {
				port = (server.address() as any).port;
				resolve();
			});
		});
	});

	beforeEach(function () {
		requests = [];
	});

	afterEach(function () {
		exemptAddresses.clear();
	});

	afterAll(function () {
		logStubs.forEach((stub) => stub.restore());

		return new Promise<void>((resolve) => {
			server.close(() => resolve());
		});
	});

	function subscriptionFor(path: string) {
		const {publicKey} = crypto.generateKeyPairSync("ec", {namedCurve: "prime256v1"});
		const jwk = publicKey.export({format: "jwk"});
		const point = Buffer.concat([
			Buffer.from([4]),
			Buffer.from(jwk.x!, "base64url"),
			Buffer.from(jwk.y!, "base64url"),
		]);

		return {
			endpoint: `http://127.0.0.1:${port}${path}`,
			keys: {
				p256dh: point.toString("base64url"),
				auth: crypto.randomBytes(16).toString("base64url"),
			},
		};
	}

	async function push(path: string) {
		const webPush = new WebPush();
		const subscription = subscriptionFor(path);
		const unregistered: string[] = [];
		const client = {
			name: "test",
			config: {sessions: {token: {pushSubscription: subscription}}},
			unregisterPushSubscription: (token: string) => unregistered.push(token),
		};

		(webPush as any).vapidDetails = {
			subject: "https://example.com",
			...(await (await import("web-push-neo")).generateVAPIDKeys()),
		};

		await webPush.pushSingle(client as any, subscription, {
			type: "notification",
			timestamp: 0,
			title: "",
			body: "",
		});

		return unregistered;
	}

	it("delivers to the endpoint", async function () {
		exemptAddresses.add("127.0.0.1");
		const unregistered = await push("/ok");

		expect(requests).to.deep.equal(["/ok"]);
		expect(unregistered).to.be.empty;
	});

	it("does not follow redirects and drops the subscription", async function () {
		exemptAddresses.add("127.0.0.1");
		const unregistered = await push("/redirect");

		expect(requests).to.deep.equal(["/redirect"]);
		expect(unregistered).to.deep.equal(["token"]);
	});

	it("drops a subscription the push service says is gone", async function () {
		exemptAddresses.add("127.0.0.1");
		const unregistered = await push("/gone");

		expect(unregistered).to.deep.equal(["token"]);
	});

	it("keeps the subscription when the push service is rate limiting", async function () {
		exemptAddresses.add("127.0.0.1");
		const unregistered = await push("/busy");

		expect(requests).to.deep.equal(["/busy"]);
		expect(unregistered).to.be.empty;
	});

	it("does not connect to a private address", async function () {
		const unregistered = await push("/ok");

		expect(requests).to.be.empty;
		expect(unregistered).to.be.empty;
	});
});

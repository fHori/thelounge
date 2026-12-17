import fs from "fs";
import _ from "lodash";
import sinon from "sinon";
import {expect, vi} from "vitest";
import io from "socket.io-client";
import type {AddressInfo} from "net";
import log from "../server/log.js";
import Config from "../server/config.js";
import changelog from "../server/plugins/changelog.js";
import {passwordHashSync} from "../server/password.js";

// Account changes a signed-in session makes, on a private server of its own
describe("Account security", function () {
	const name = "account-security-test";
	const password = "correct horse";
	const passkey = (id: string) => ({id, publicKey: "AA", counter: 0, name: id, created: 1});

	let saved: Pick<typeof Config.values, "public" | "port" | "passkeys" | "loginThrottle">;
	let serverInstance: import("../server/server.js").ServerInstance;
	let socket: ReturnType<typeof io>;
	const stubs: sinon.SinonStub[] = [];

	// The next reply to an event, after sending it
	const ask = <T>(event: string, data?: unknown) =>
		new Promise<T>((resolve) => {
			socket.once(event, resolve);
			socket.emit(event, data);
		});

	const storedPasskeys = () =>
		(
			JSON.parse(fs.readFileSync(Config.getUserConfigPath(name), "utf-8")) as {
				passkeys: {id: string}[];
			}
		).passkeys.map((p) => p.id);

	beforeAll(async function () {
		saved = _.cloneDeep(_.pick(Config.values, ["public", "port", "passkeys", "loginThrottle"]));
		Config.values.public = false;
		Config.values.port = 0;
		Config.values.passkeys = {...Config.values.passkeys, enable: true, require: false};
		// Two free failures, so the third attempt in a row waits
		Config.values.loginThrottle = {enable: true, ipAttempts: 2, userAttempts: 2, maxDelay: 60};

		fs.mkdirSync(Config.getUsersPath(), {recursive: true});
		fs.writeFileSync(
			Config.getUserConfigPath(name),
			JSON.stringify({
				log: false,
				password: passwordHashSync(password),
				sessions: {},
				clientSettings: {},
				networks: [],
				passkeys: [passkey("first"), passkey("second")],
			})
		);

		stubs.push(sinon.stub(log, "info"), sinon.stub(log, "warn"));
		stubs.push(sinon.stub(changelog, "checkForUpdates"));
		serverInstance = await (await import("../server/server.js")).default({dev: false});

		const {address, port} = serverInstance.httpServer.address() as AddressInfo;
		socket = io(`http://${address}:${port}/`, {
			path: "/socket.io/",
			reconnection: false,
			transports: ["websocket"],
		});

		await new Promise<void>((resolve, reject) => {
			socket.once("auth:start", () => socket.emit("auth:perform", {user: name, password}));
			socket.once("auth:success", () => resolve());
			socket.once("auth:failed", () => reject(new Error("sign-in failed")));
		});
	});

	afterAll(async function () {
		socket?.close();

		if (serverInstance) {
			await new Promise<void>((resolve, reject) =>
				serverInstance.stop((err) => (err ? reject(err) : resolve()))
			);
		}

		await vi.dynamicImportSettled();
		stubs.forEach((stub) => stub.restore());
		fs.rmSync(Config.getUserConfigPath(name), {force: true});
		Object.assign(Config.values, saved);
	});

	describe("removing a passkey", function () {
		it("asks for the password", async function () {
			const reply = await ask<{error?: string}>("passkey:remove", {id: "first"});

			expect(reply.error).to.equal("password_incorrect");
			expect(storedPasskeys()).to.deep.equal(["first", "second"]);
		});

		it("refuses a wrong password", async function () {
			const reply = await ask<{error?: string}>("passkey:remove", {
				id: "first",
				password: "wrong",
			});

			expect(reply.error).to.equal("password_incorrect");
			expect(storedPasskeys()).to.deep.equal(["first", "second"]);
		});

		it("removes it with the password", async function () {
			const list = new Promise<{passkeys: {id: string}[]}>((resolve) =>
				socket.once("passkey:list", resolve)
			);
			const reply = await ask<{removed?: boolean}>("passkey:remove", {
				id: "first",
				password,
			});

			expect(reply.removed).to.equal(true);
			expect((await list).passkeys.map((p) => p.id)).to.deep.equal(["second"]);
		});

		it("answers when the passkey is already gone", async function () {
			const reply = await ask<{removed?: boolean}>("passkey:remove", {id: "first"});

			expect(reply.removed).to.equal(true);
			expect(storedPasskeys()).to.deep.equal(["second"]);
		});
	});

	describe("changing the password", function () {
		it("counts wrong current passwords against the sign-in throttle", async function () {
			const change = () =>
				ask<{success: boolean; error?: string; retryAfter?: number}>("change-password", {
					old_password: "wrong",
					new_password: "new password",
					verify_password: "new password",
				});

			expect((await change()).error).to.equal("password_incorrect");

			// Two free failures in all: the wrong password above for a passkey
			// counted too
			let reply = await change();

			for (let i = 0; i < 2 && reply.error !== "throttled"; i++) {
				reply = await change();
			}

			expect(reply.error).to.equal("throttled");
			expect(reply.retryAfter).to.be.greaterThan(0);
		});
	});
});

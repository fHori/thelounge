import fs from "fs";
import os from "os";
import path from "path";
import {AddressInfo} from "net";
import {Server, request} from "http";
import {vi} from "vitest";
import {expect} from "chai";
import sinon from "sinon";
import type {Socket} from "socket.io";
import util from "../util.js";
import Config from "../../server/config.js";
import Uploader from "../../server/plugins/uploader.js";
import {useFakeTimers} from "../fixtures/fakeTimers.js";

describe("Uploader", function () {
	// Keep a reference to the real fetch, as the global one gets stubbed
	// to intercept requests to the external upload providers
	const realFetch = globalThis.fetch;

	let server: Server;
	let baseURL: string;
	let fetchStub: sinon.SinonStub;
	let uploadPathExisted: boolean;
	let originalBackendSelection: boolean;
	let originalPublic: boolean;

	// Simulates the authenticated socket and requests a one-time upload token
	const getUploadToken = () => {
		const handlers: Record<string, (...args: unknown[]) => void> = {};
		let token = "";

		const socket = {
			on(event: string, handler: (...args: unknown[]) => void) {
				handlers[event] = handler;
			},
			emit(event: string, value: string) {
				if (event === "upload:auth") {
					token = value;
				}
			},
		} as unknown as Socket;

		new Uploader(socket);
		handlers["upload:auth"]();

		return token;
	};

	const upload = (
		service: string,
		token: string,
		fields: Record<string, string> = {},
		ttl?: string
	) => {
		const formData = new FormData();

		for (const [key, value] of Object.entries(fields)) {
			formData.append(key, value);
		}

		formData.append("file", new File(["hello"], "hello.txt", {type: "text/plain"}));

		return realFetch(
			`${baseURL}/uploads/${service}/${encodeURIComponent(token)}${ttl ? `/${ttl}` : ""}`,
			{method: "POST", body: formData}
		);
	};

	async function localWriterFixture(
		run: (
			writerPath: Promise<string>,
			wrap: (patch: (writer: fs.WriteStream) => void) => void
		) => Promise<void>
	) {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-upload-completion-"));
		const getUploadPath = sinon.stub(Config, "getFileUploadPath").returns(directory);
		const createWriter = fs.createWriteStream.bind(fs);

		let patchWriter: (writer: fs.WriteStream) => void = () => {};

		let writerOpened: (file: string) => void = () => {};

		const writerPath = new Promise<string>((resolve) => {
			writerOpened = resolve;
		});
		const stub = sinon.stub(fs, "createWriteStream").callsFake((...args) => {
			const writer = createWriter(...args);
			writer.once("open", () => writerOpened(String(writer.path)));
			patchWriter(writer);
			return writer;
		});

		try {
			await run(writerPath, (install) => {
				patchWriter = install;
			});
		} finally {
			stub.restore();
			getUploadPath.restore();
			fs.rmSync(directory, {recursive: true, force: true});
		}
	}

	it("does not announce a local upload until its writer finishes", async function () {
		await localWriterFixture(async (file, wrap) => {
			let finish: () => void = () => {};

			let enteredFinal: () => void = () => {};

			const final = new Promise<void>((resolve) => {
				enteredFinal = resolve;
			});
			wrap((writer) => {
				writer._final = (callback) => {
					finish = callback;
					enteredFinal();
				};
			});
			const response = upload("new", getUploadToken());
			await final;

			try {
				const result = await Promise.race([
					response.then(() => "responded"),
					new Promise((resolve) => setTimeout(() => resolve("waiting"), 30)),
				]);
				expect(result).to.equal("waiting");
			} finally {
				finish();
			}

			expect((await response).status).to.equal(200);
			expect(fs.readFileSync(await file, "utf8")).to.equal("hello");
		});
	});

	it("rejects a writer failure and removes the incomplete file", async function () {
		await localWriterFixture(async (file, wrap) => {
			wrap((writer) => {
				writer._final = (callback) => {
					callback(new Error("injected write failure"));
				};
			});
			const response = await upload("new", getUploadToken());
			expect(response.status).to.equal(400);
			const filename = await file;
			await vi.waitFor(() => expect(fs.existsSync(filename)).to.equal(false));
		});
	});

	it("removes an incomplete file when the uploader disconnects", async function () {
		await localWriterFixture(async (file) => {
			const req = request(`${baseURL}/uploads/new/${getUploadToken()}`, {
				method: "POST",
				headers: {"Content-Type": "multipart/form-data; boundary=upload-test"},
			});
			req.on("error", () => {});
			req.write(
				'--upload-test\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\n\r\npartial'
			);
			const filename = await file;
			req.destroy();
			await vi.waitFor(() => expect(fs.existsSync(filename)).to.equal(false));
		});
	});

	beforeAll(async function () {
		uploadPathExisted = fs.existsSync(Config.getFileUploadPath());

		const app = util.createWebserver();
		Uploader.router(app);

		await new Promise<void>((resolve) => {
			server = app.listen(0, "127.0.0.1", () => {
				baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
				resolve();
			});
		});
	});

	afterAll(async function () {
		if (!uploadPathExisted) {
			fs.rmSync(Config.getFileUploadPath(), {recursive: true, force: true});
		}

		await new Promise((resolve) => server.close(resolve));
	});

	beforeEach(function () {
		originalBackendSelection = Config.values.allowFileUploadBackendSelection;
		Config.values.allowFileUploadBackendSelection = true;
		originalPublic = Config.values.public;
		Config.values.public = false;
		fetchStub = sinon.stub(globalThis, "fetch");
	});

	afterEach(function () {
		Config.values.allowFileUploadBackendSelection = originalBackendSelection;
		Config.values.public = originalPublic;
		fetchStub.restore();
	});

	it("should reject an external provider upload without a valid token", async function () {
		const response = await upload("catbox", "not-a-valid-token");

		expect(response.status).to.equal(403);
		expect(await response.json()).to.deep.equal({error: "Invalid upload token"});
		expect(fetchStub.called).to.equal(false);
	});

	it("should reject an external provider upload without any token", async function () {
		const response = await realFetch(`${baseURL}/uploads/catbox`, {
			method: "POST",
			body: new FormData(),
		});

		expect(response.status).to.not.equal(200);
		expect(fetchStub.called).to.equal(false);
	});

	it("should reject an external provider when backend selection is disabled", async function () {
		Config.values.allowFileUploadBackendSelection = false;

		const response = await upload("catbox", getUploadToken());

		expect(response.status).to.equal(403);
		expect(await response.json()).to.deep.equal({
			error: "Upload provider selection is disabled",
		});
		expect(fetchStub.called).to.equal(false);
	});

	it("should reject providers with a user supplied address in public mode", async function () {
		Config.values.public = true;

		const response = await upload("rustypaste", getUploadToken(), {
			uploadURL: "http://127.0.0.1:9/",
		});

		expect(response.status).to.equal(403);
		expect(fetchStub.called).to.equal(false);
	});

	it("should reject a field that was cut off at the size limit", async function () {
		const response = await upload("imagebb", getUploadToken(), {apiKey: "k".repeat(5000)});

		expect(response.status).to.equal(400);
		expect(await response.json()).to.deep.equal({error: "Field too long"});
		expect(fetchStub.called).to.equal(false);
	});

	it("should reject an api key containing the separator", async function () {
		const response = await upload("zipline", getUploadToken(), {
			uploadURL: "http://zipline.example/api/upload",
			apiKey: "abc_|_def",
		});

		expect(response.status).to.equal(400);
		expect(fetchStub.called).to.equal(false);
	});

	it("should still allow local uploads when backend selection is disabled", async function () {
		Config.values.allowFileUploadBackendSelection = false;

		const response = await upload("new", getUploadToken());
		const json = await response.json();

		expect(response.status).to.equal(200);
		expect(json.url).to.match(/^uploads\/[0-9a-f]{16}\/hello\.txt$/);
	});

	it("should upload to an external provider with a valid token, only once", async function () {
		fetchStub.resolves(new Response("https://files.catbox.moe/abc.txt"));

		const token = getUploadToken();
		const response = await upload("catbox", token, {}, "forever");

		expect(response.status).to.equal(200);
		expect(await response.json()).to.deep.equal({url: "https://files.catbox.moe/abc.txt"});
		expect(fetchStub.calledOnce).to.equal(true);

		const reused = await upload("catbox", token, {}, "forever");

		expect(reused.status).to.equal(403);
		expect(fetchStub.calledOnce).to.equal(true);
	});

	it("should read the api key from the form fields", async function () {
		fetchStub.resolves(new Response("https://ptscreens.com/abc.png"));

		const response = await upload("ptscreens", getUploadToken(), {apiKey: "secret"});

		expect(response.status).to.equal(200);
		expect((fetchStub.firstCall.args[1].body as FormData).get("key")).to.equal("secret");
	});

	it("should reject a provider that requires an api key when none is sent", async function () {
		const response = await upload("ptscreens", getUploadToken());

		expect(response.status).to.equal(400);
		expect(await response.json()).to.deep.equal({error: "Missing API Key"});
		expect(fetchStub.called).to.equal(false);
	});

	it("should pass the upload url and api key to self-hosted providers", async function () {
		fetchStub.resolves(new Response("http://192.168.1.10:8000/hello.txt\n"));

		const response = await upload("rustypaste", getUploadToken(), {
			apiKey: "secret",
			uploadURL: "http://192.168.1.10:8000",
		});

		expect(response.status).to.equal(200);
		expect(await response.json()).to.deep.equal({url: "http://192.168.1.10:8000/hello.txt"});

		const [requestURL, init] = fetchStub.firstCall.args;
		expect(requestURL).to.equal("http://192.168.1.10:8000/");
		expect(init.headers.authorization).to.equal("Bearer secret");
	});

	for (const uploadURL of ["", "not a url", "ftp://example.com/", "file:///etc/passwd"]) {
		it(`should reject the invalid upload url "${uploadURL}"`, async function () {
			const response = await upload("rustypaste", getUploadToken(), {uploadURL});

			expect(response.status).to.equal(400);
			expect(await response.json()).to.deep.equal({error: "Invalid Upload URL"});
			expect(fetchStub.called).to.equal(false);
		});
	}

	it("should not reflect the upstream response body of self-hosted providers", async function () {
		fetchStub.resolves(new Response("internal secret page", {status: 500}));

		const response = await upload("rustypaste", getUploadToken(), {
			uploadURL: "http://127.0.0.1:1234/",
		});
		const json = await response.json();

		expect(response.status).to.equal(400);
		expect(json.error).to.equal("Upload to rustypaste failed");
	});

	it("should truncate error messages from public providers", async function () {
		fetchStub.resolves(new Response(`${"x".repeat(500)}\nsecond line`, {status: 500}));

		const response = await upload("catbox", getUploadToken());
		const json = await response.json();

		expect(response.status).to.equal(400);
		expect(json.error).to.equal(`${"x".repeat(100)}...`);
	});

	it("should not pass HTML error pages from public providers through", async function () {
		fetchStub.resolves(
			new Response('<!DOCTYPE HTML><HTML><META NAME="ROBOTS">', {status: 403})
		);

		const response = await upload("catbox", getUploadToken());
		const json = await response.json();

		expect(response.status).to.equal(400);
		expect(json.error).to.match(/^Catbox rejected the upload \(HTTP 403\)/);
	});
});

describe("Uploader.getFileType", function () {
	let dir: string;

	beforeEach(function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-filetype-"));
	});

	afterEach(function () {
		fs.rmSync(dir, {recursive: true, force: true});
	});

	const write = (name: string, data: string | Uint8Array) => {
		const file = path.join(dir, name);
		fs.writeFileSync(file, data);
		return file;
	};

	it("detects a short text file as text", async function () {
		expect(await Uploader.getFileType(write("a.txt", "hello"))).to.equal("text/plain");
	});

	it("detects a file type from its header", async function () {
		const gif = new TextEncoder().encode("GIF89a\x01\x00\x01\x00");
		expect(await Uploader.getFileType(write("a.gif", gif))).to.equal("image/gif");
	});

	it("treats invalid UTF-8 as binary", async function () {
		const data = Uint8Array.from([0xff, 0xfe, 0xfd, 0x00, 0xc3]);
		expect(await Uploader.getFileType(write("a.bin", data))).to.equal(
			"application/octet-stream"
		);
	});

	it("returns null for a missing file", async function () {
		expect(await Uploader.getFileType(path.join(dir, "missing"))).to.equal(null);
	});

	it("removes expired uploads and retains live uploads and their shard", async function () {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-expiry-"));
		const getPath = sinon.stub(Config, "getFileUploadPath").returns(directory);
		const shard = path.join(directory, "aa");
		fs.mkdirSync(shard);

		try {
			for (const [name, expiry] of [
				["expired", 1],
				["live", Date.now() + 60_000],
			] as const) {
				fs.writeFileSync(path.join(shard, name), "upload");
				fs.writeFileSync(path.join(shard, name + ".expires"), String(expiry));
			}

			await Uploader.pruneExpiredUploads();
			expect(fs.readdirSync(shard).sort()).to.deep.equal(["live", "live.expires"]);
		} finally {
			getPath.restore();
			fs.rmSync(directory, {recursive: true, force: true});
		}
	});

	it("does not overlap expiry sweeps or schedule a new sweep after stop", async function () {
		const clock = useFakeTimers();

		let finish: () => void = () => {};

		const duringSweep = new Promise<void>((resolve) => {
			finish = resolve;
		});
		const prune = sinon.stub(Uploader, "pruneExpiredUploads").returns(duringSweep);
		const stop = Uploader.startExpiryCleanup();

		try {
			await clock.tickAsync(3 * 60 * 60 * 1000);
			sinon.assert.calledOnce(prune);
			stop();
			finish();
			await clock.tickAsync(3 * 60 * 60 * 1000);
			sinon.assert.calledOnce(prune);
		} finally {
			stop();
			finish();
			prune.restore();
			clock.restore();
		}
	});
});

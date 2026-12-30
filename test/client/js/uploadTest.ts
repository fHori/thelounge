// @vitest-environment jsdom
import {expect, vi} from "vitest";

const socketMock = vi.hoisted(() => ({
	on: vi.fn(),
	once: vi.fn(),
	off: vi.fn(),
	emit: vi.fn(),
}));

vi.mock("../../../client/js/socket", () => ({
	default: socketMock,
}));

import {store} from "../../../client/js/store.js";
import {Uploader} from "../../../client/js/upload";

describe("Uploader", function () {
	beforeEach(function () {
		store.state.isConnected = true;
		store.state.serverConfiguration = {fileUploadMaxFileSize: 10} as never;
	});

	it("keeps the file being uploaded when another file is refused", function () {
		const uploader = new Uploader();
		const gif = new File(["12345"], "a.gif");
		const sent = vi.fn();

		uploader.onUploaded.set(gif, sent);
		uploader.addToBatch(gif);
		uploader.upload = {stage: "sending", file: gif, keepAlive: setInterval(() => {}, 1e6)};

		uploader.triggerUpload([new File(["too large for the limit"], "big.png")]);

		expect(uploader.upload).to.have.property("file", gif);
		expect(uploader.batchFilesDone).to.equal(0);

		uploader.finishUpload({url: "https://example.com/a.gif"});

		expect(sent).toHaveBeenCalledWith("https://example.com/a.gif");
	});

	it("tracks progress through empty files", function () {
		const uploader = new Uploader();
		const first = new File([], "a.txt");
		uploader.onUploaded.set(first, vi.fn());

		uploader.addToBatch(first);
		uploader.addToBatch(new File([], "b.txt"));
		uploader.fileQueue = [new File([], "b.txt")];

		uploader.handleResponse({url: "https://example.com/a.txt"}, first);

		expect(uploader.progressValue).to.equal(50);
	});

	it("only redraws the user's own images, not ones from the GIF picker", function () {
		store.state.settings.uploadCanvas = true;
		const uploader = new Uploader();
		const redraw = vi.spyOn(uploader, "renderImage").mockImplementation(() => {});
		const upload = vi.spyOn(uploader, "performUpload").mockImplementation(() => {});
		const picked = new File(["1"], "picked.webp", {type: "image/webp"});
		const own = new File(["1"], "own.webp", {type: "image/webp"});

		uploader.onUploaded.set(picked, vi.fn());
		uploader.fileQueue = [picked, own];

		uploader.startNext();
		uploader.uploadNextFileInQueue("token");
		expect(redraw).not.toHaveBeenCalled();
		expect(upload).toHaveBeenCalledWith("token", picked);

		uploader.finishUpload({url: "https://example.com/picked.webp"});
		uploader.uploadNextFileInQueue("token");
		expect(redraw.mock.calls[0][0]).to.equal(own);
		expect(upload).toHaveBeenCalledTimes(1);
	});

	describe("one upload at a time", function () {
		class FakeXhr {
			static DONE = 4;
			static sent: FakeXhr[] = [];
			readyState = 1;
			responseText = "";
			upload = {addEventListener() {}};
			onreadystatechange = () => {};
			abort = vi.fn();
			open() {}
			send() {
				FakeXhr.sent.push(this);
			}
			answer(url: string) {
				this.readyState = FakeXhr.DONE;
				this.responseText = JSON.stringify({url});
				this.onreadystatechange();
			}
		}

		const png = (name: string) => new File(["1"], name, {type: "image/png"});
		const tokensAsked = () =>
			socketMock.emit.mock.calls.filter(([event]) => event === "upload:auth").length;
		const fire = (event: string, ...args: unknown[]) =>
			socketMock.on.mock.calls
				.filter(([name]) => name === event)
				.forEach(([, handler]) => (handler as (...a: unknown[]) => void)(...args));

		let redrawn: ((file: File | null) => void)[];
		let links: string[];
		let uploader: Uploader;

		beforeEach(function () {
			socketMock.on.mockClear();
			socketMock.emit.mockClear();
			vi.stubGlobal("XMLHttpRequest", FakeXhr);
			FakeXhr.sent = [];
			redrawn = [];
			links = [];
			store.state.settings.uploadCanvas = true;
			uploader = new Uploader();
			uploader.init();
			vi.spyOn(uploader, "renderImage").mockImplementation((_, done) => {
				redrawn.push(done);
			});
			vi.spyOn(uploader, "insertUploadUrl").mockImplementation((url) => {
				links.push(url);
			});
		});

		afterEach(function () {
			uploader.abort();
			vi.unstubAllGlobals();
		});

		it("leaves a file added while another is redrawn for later", function () {
			uploader.triggerUpload([png("a.png")]);
			fire("upload:auth", "one");
			uploader.triggerUpload([png("b.png")]);
			expect(tokensAsked()).to.equal(1);

			redrawn[0](png("a.png"));
			FakeXhr.sent[0].answer("/a");
			expect(tokensAsked()).to.equal(2);

			fire("upload:auth", "two");
			redrawn[1](png("b.png"));
			FakeXhr.sent[1].answer("/b");
			expect(links).to.deep.equal(["/a", "/b"]);
			expect(uploader.upload).to.equal(null);
		});

		it("asks again when the connection drops before the token", async function () {
			uploader.triggerUpload([png("a.png")]);
			fire("disconnect");
			store.commit("isConnected", false);
			await Promise.resolve();
			expect(tokensAsked()).to.equal(1);

			store.commit("isConnected", true);
			await vi.waitFor(() => expect(tokensAsked()).to.equal(2));

			fire("upload:auth", "two");
			redrawn[0](png("a.png"));
			FakeXhr.sent[0].answer("/a");
			expect(links).to.deep.equal(["/a"]);
		});

		it("doesn't send a file whose upload was aborted while it was redrawn", function () {
			uploader.triggerUpload([png("a.png")]);
			fire("upload:auth", "one");
			uploader.abort();
			redrawn[0](png("a.png"));

			expect(FakeXhr.sent).to.have.length(0);
			expect(uploader.upload).to.equal(null);
		});

		it("doesn't send an image it can't strip, and goes on with the next", function () {
			uploader.triggerUpload([png("a.png"), png("b.png")]);
			fire("upload:auth", "one");
			redrawn[0](null);

			expect(FakeXhr.sent).to.have.length(0);
			expect(store.state.currentUserVisibleError).to.contain("a.png");
			expect(tokensAsked()).to.equal(2);
		});
	});
});

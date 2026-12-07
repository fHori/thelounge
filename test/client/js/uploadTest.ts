// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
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
		uploader.current = gif;
		uploader.xhr = {} as XMLHttpRequest;

		uploader.triggerUpload([new File(["too large for the limit"], "big.png")]);

		expect(uploader.current).to.equal(gif);
		expect(uploader.batchFilesDone).to.equal(0);

		uploader.handleResponse({url: "https://example.com/a.gif"}, true);

		expect(sent).toHaveBeenCalledWith("https://example.com/a.gif");
	});

	it("tracks progress through empty files", function () {
		const uploader = new Uploader();
		const first = new File([], "a.txt");
		uploader.onUploaded.set(first, vi.fn());

		uploader.addToBatch(first);
		uploader.addToBatch(new File([], "b.txt"));
		uploader.fileQueue = [new File([], "b.txt")];
		uploader.current = first;

		uploader.handleResponse({url: "https://example.com/a.txt"}, true);

		expect(uploader.progressValue).to.equal(50);
	});
});

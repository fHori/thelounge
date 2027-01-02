import {expect} from "chai";
import sinon from "sinon";
import socket from "../../../client/js/socket";
import {requestHistoryPreviews} from "../../../client/js/linkPreviewRequest";
import {MessageType} from "../../../shared/types/msg";
import type {ClientChan} from "../../../client/js/types";

let nextChanId = 9000;

const channelOf = (texts: (string | [string, string[]])[]) =>
	({
		id: nextChanId++,
		messages: texts.map((entry, i) => {
			const [text, previewed] = Array.isArray(entry) ? entry : [entry, []];
			return {
				id: i + 1,
				time: new Date(1700000000000 + i * 1000).toISOString(),
				type: MessageType.MESSAGE,
				text,
				previews: previewed.map((link) => ({link, type: "link"})),
			};
		}),
	}) as unknown as ClientChan;

describe("history link previews", function () {
	const testSocket = socket as unknown as {emit: unknown};
	const stubEmit = testSocket.emit;
	let emit: sinon.SinonSpy;

	beforeEach(function () {
		emit = sinon.spy();
		testSocket.emit = emit;
	});

	afterEach(function () {
		testSocket.emit = stubEmit;
	});

	const asked = () => emit.getCalls().map((call) => (call.args[1] as {link: string}).link);

	it("leaves out links in a quote the message starts with", function () {
		const chan = channelOf(['carol: (re: "https://a.example a cat") like https://b.example']);

		requestHistoryPreviews(chan, 5);

		expect(asked()).to.deep.equal(["https://b.example"]);
	});

	it("asks quietly for every link without a preview, newest first", function () {
		const chan = channelOf([
			"https://a.example",
			["https://b.example", ["https://b.example"]],
			"https://c.example and https://d.example",
		]);

		requestHistoryPreviews(chan, 5);

		expect(asked()).to.deep.equal([
			"https://c.example",
			"https://d.example",
			"https://a.example",
		]);
		expect(emit.firstCall.args[0]).to.equal("msg:preview:fetch");
		expect((emit.firstCall.args[1] as {quiet: boolean}).quiet).to.equal(true);
		// A loading preview stands in, hiding the link's arrow
		expect(chan.messages[2].previews?.map((p) => p.type)).to.deep.equal(["loading", "loading"]);
	});

	it("asks for a link once while its message is loaded", function () {
		const chan = channelOf(["https://a.example"]);

		requestHistoryPreviews(chan, 5);
		requestHistoryPreviews(chan, 5);

		expect(asked()).to.deep.equal(["https://a.example"]);
	});

	it("asks again for a message loaded again", function () {
		const first = channelOf(["https://a.example"]);
		requestHistoryPreviews(first, 5);

		// Paged in again after the channel's messages were trimmed: a new object
		const again = channelOf(["https://a.example"]);
		requestHistoryPreviews(again, 5);

		expect(asked()).to.deep.equal(["https://a.example", "https://a.example"]);
	});

	it("keeps to the previews per message and skips links without a schema", function () {
		const chan = channelOf(["https://a.example https://b.example www.c.example"]);

		requestHistoryPreviews(chan, 1);

		expect(asked()).to.deep.equal(["https://a.example"]);
	});

	it("leaves messages that aren't chat alone", function () {
		const chan = channelOf(["https://a.example"]);
		chan.messages[0].type = MessageType.TOPIC;

		requestHistoryPreviews(chan, 5);

		expect(asked()).to.deep.equal([]);
	});
});

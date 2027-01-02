import fs from "fs";
import path from "path";
import {expect} from "vitest";
import util from "../util.js";
import Config from "../../server/config.js";
import link, {
	fetch as fetchLink,
	fetchRequestedPreview,
	offerLink,
	previewFor,
	previewAccept,
	requestLimits,
} from "../../server/plugins/irc-events/link.js";
import Chan from "../../server/models/chan.js";
import Msg from "../../server/models/msg.js";
import {cleanIrcMessage} from "../../shared/irc.js";
import {exemptAddresses} from "../../server/plugins/publicAddress.js";
import {LinkPreview, MessageType} from "../../shared/types/msg.js";

// Requests to YouTube are sent to the test server instead (see "YouTube links")
const youtubeRedirect = vi.hoisted(() => ({
	to: null as ((url: string) => string | null) | null,
	requests: [] as {url: string; maxHeaderSize?: number}[],
	response: null as Response | null,
}));

vi.mock("../../server/plugins/outgoingFetch.js", async (importActual) => {
	const actual = await importActual<typeof import("../../server/plugins/outgoingFetch.js")>();

	return {
		default(...[url, init, options]: Parameters<typeof actual.default>) {
			if (youtubeRedirect.response) {
				return Promise.resolve(youtubeRedirect.response);
			}

			const redirected = youtubeRedirect.to?.(url);

			if (redirected) {
				youtubeRedirect.requests.push({url, maxHeaderSize: options?.maxHeaderSize});
			}

			return actual.default(redirected || url, init, options);
		},
	};
});

// The test server sends this from memory, read once
const testImage = fs.readFileSync(path.resolve("client/public/img/logo-grey-bg-120x120px.png"));

// Text echoed into the test pages is escaped like a real page would be; the
// preview decodes it again when reading the title
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

describe("Link plugin", function () {
	const loremIpsum = `Lorem ipsum dolor sit amet, consectetur adipiscing elit.\
Vivamus at pretium mauris. Aenean eu orci id erat pulvinar\
commodo cursus ac augue. Ut dui quam, tempus ac felis et,\
efficitur auctor nisl. Sed semper sit amet metus eu fringilla.\
Vivamus vitae ligula quis eros rutrum tristique. Suspendisse\
luctus molestie tortor, in finibus nulla rutrum quis. Proin\
congue ut elit eget congue. Nam pretium blandit nibh nec laoreet.\
Suspendisse vehicula turpis urna, sit amet molestie diam dapibus in.\
Vivamus bibendum vulputate tincidunt. Sed vitae ligula felis.`;

	let app;
	let connection: any;
	let port: number;
	let host: string;
	let _makeUrl: (path: string) => string;
	let irc: any;
	let network: any;

	beforeEach(function () {
		return new Promise<void>((resolve) => {
			app = util.createWebserver();
			app.get("/real-test-image.png", function (req, res) {
				res.type("png").send(testImage);
			});
			connection = app.listen(0, "127.0.0.1", () => {
				port = connection.address().port;
				host = connection.address().address;
				resolve();
			});

			_makeUrl = (_path: string): string => `http://${host}:${port}/${_path}`;

			irc = util.createClient();
			network = util.createNetwork();

			Config.values.prefetchStorage = false;
		});
	});

	afterEach(function () {
		Config.values.bind = undefined;

		return new Promise<void>((resolve) => {
			connection.close(() => resolve());
		});
	});

	it("previews only the reply's own links, not those it quotes", function () {
		const quoted = _makeUrl("quoted.jpeg");
		const own = _makeUrl("own");

		const previewed = (text: string, extra = {}) => {
			const message = irc.createMessage({type: MessageType.MESSAGE, text, ...extra});
			link(irc, network.channels[0], message, cleanIrcMessage(text));
			return (message.previews as LinkPreview[]).map((p) => p.link);
		};

		const formatted = `\x02carol\x02: \x0314,99"\x1D${quoted} a cat\x1D"\x03\x0f so cute`;
		const plain = `carol: (re: "${quoted} a cat") so cute`;

		expect(previewed(formatted)).toEqual([]);
		expect(previewed(plain)).toEqual([]);
		expect(previewed(`${formatted} ${own}`)).toEqual([own]);
		expect(previewed(`${plain} ${quoted}`)).toEqual([quoted]);
		expect(previewed(`carol: ${quoted} so cute`)).toEqual([quoted]);
		// Shown whole, with the quote as text
		expect(previewed(plain, {replyTo: "abc"})).toEqual([quoted]);
	});

	it("cancels media bodies after reading the headers", async function () {
		const cancel = vi.fn();
		youtubeRedirect.response = new Response(new ReadableStream({cancel}), {
			headers: {"content-type": "video/mp4", "content-length": "4096"},
		});

		try {
			const url = "https://example.test/stream.mp4";
			const message = irc.createMessage({text: url});
			link(irc, network.channels[0], message, message.text);
			await vi.waitFor(() =>
				expect(message.previews[0]).toMatchObject({type: "video", size: 4096})
			);
			expect(cancel).toHaveBeenCalledOnce();
		} finally {
			youtubeRedirect.response = null;
		}
	});

	it("rejects chunked images whose body exceeds an exact size boundary", async function () {
		const cancel = vi.fn();
		const storage = Config.values.prefetchStorage;
		const limit = Config.values.prefetchMaxImageSize;
		Config.values.prefetchStorage = true;
		Config.values.prefetchMaxImageSize = 1;
		youtubeRedirect.response = new Response(
			new ReadableStream({
				start(controller) {
					controller.enqueue(new Uint8Array(1024));
					controller.enqueue(new Uint8Array(19));
				},
				cancel,
			}),
			{headers: {"content-type": "image/png"}}
		);

		try {
			const url = _makeUrl("oversized.png");
			const message = irc.createMessage({text: url});
			link(irc, network.channels[0], message, message.text);
			await vi.waitFor(() =>
				expect(message.previews[0]).toMatchObject({
					type: "error",
					error: "image-too-big",
					size: 1043,
				})
			);
			expect(cancel).toHaveBeenCalledOnce();
		} finally {
			youtubeRedirect.response = null;
			Config.values.prefetchStorage = storage;
			Config.values.prefetchMaxImageSize = limit;
		}
	});

	it("should be able to fetch basic information about URLs", function () {
		return new Promise<void>((resolve) => {
			const url = _makeUrl("basic");
			const message = irc.createMessage({
				text: url,
			});

			link(irc, network.channels[0], message, message.text);

			expect(message.previews).to.deep.equal([
				{
					body: "",
					head: "",
					link: url,
					thumb: "",
					size: -1,
					type: "loading",
					shown: null,
				},
			]);

			app.get("/basic", function (req, res) {
				res.send(
					"<title>test title</title><meta name='description' content='simple description'>"
				);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.type).to.equal("link");
				expect(data.preview.head).to.equal("test title");
				expect(data.preview.body).to.equal("simple description");
				expect(data.preview.link).to.equal(url);

				expect(message.previews).to.deep.equal([data.preview]);
				resolve();
			});
		});
	});

	// Every 127.0.0.0/8 address is local on Linux, other platforms only have 127.0.0.1
	it.skipIf(process.platform !== "linux")(
		"should make the request from the configured bind address",
		function () {
			return new Promise<void>((resolve) => {
				const url = _makeUrl("bound");
				const message = irc.createMessage({
					text: url,
				});
				let remoteAddress: string | undefined;

				app.get("/bound", function (req, res) {
					remoteAddress = req.socket.remoteAddress;
					res.send("<title>bound</title>");
				});

				Config.values.bind = "127.0.0.2";

				irc.once("msg:preview", function (data) {
					expect(data.preview.head).to.equal("bound");
					expect(remoteAddress).to.equal("127.0.0.2");
					resolve();
				});

				link(irc, network.channels[0], message, message.text);
			});
		}
	);

	it("should be able to display body for text/plain", function () {
		return new Promise<void>((resolve) => {
			const url = _makeUrl("basic-text");
			const message = irc.createMessage({
				text: url,
			});

			link(irc, network.channels[0], message, message.text);

			expect(message.previews).to.deep.equal([
				{
					body: "",
					head: "",
					link: url,
					thumb: "",
					size: -1,
					type: "loading",
					shown: null,
				},
			]);

			app.get("/basic-text", function (req, res) {
				res.type("text").send(loremIpsum);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.type).to.equal("link");
				expect(data.preview.head).to.equal("Untitled page");
				expect(data.preview.body).to.equal(loremIpsum.substring(0, 300));
				expect(data.preview.body).to.have.length(300);
				expect(data.preview.link).to.equal(url);

				expect(message.previews).to.deep.equal([data.preview]);
				resolve();
			});
		});
	});

	it("should drop the preview of a page the parser can't handle", function () {
		return new Promise<void>((resolve) => {
			const url = _makeUrl("deeply-nested");
			const message = irc.createMessage({
				text: url,
			});
			const rejected: unknown[] = [];
			const onRejection = (reason: unknown) => rejected.push(reason);
			process.on("unhandledRejection", onRejection);

			app.get("/deeply-nested", function (req, res) {
				// Overflows the HTML parser's stack
				res.send("<template>".repeat(6000));

				setTimeout(() => {
					process.off("unhandledRejection", onRejection);
					expect(rejected).to.deep.equal([]);
					expect(message.previews).to.deep.equal([]);
					resolve();
				}, 300);
			});

			link(irc, network.channels[0], message, message.text);
		});
	});

	it("should truncate head and body", function () {
		return new Promise<void>((resolve) => {
			const url = _makeUrl("truncate");
			const message = irc.createMessage({
				text: url,
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/truncate", function (req, res) {
				res.send(
					`<title>${loremIpsum}</title><meta name='description' content='${loremIpsum}'>`
				);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.type).to.equal("link");
				expect(data.preview.head).to.equal(loremIpsum.substring(0, 100));
				expect(data.preview.body).to.equal(loremIpsum.substring(0, 300));
				expect(data.preview.link).to.equal(url);

				expect(message.previews).to.deep.equal([data.preview]);
				resolve();
			});
		});
	});

	it("should prefer og:title over title", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("basic-og"),
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/basic-og", function (req, res) {
				res.send("<title>test</title><meta property='og:title' content='opengraph test'>");
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.head).to.equal("opengraph test");
				resolve();
			});
		});
	});

	it("should find only the first matching tag", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("duplicate-tags"),
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/duplicate-tags", function (req, res) {
				res.send(
					"<title>test</title><title>magnifying glass icon</title><meta name='description' content='desc1'><meta name='description' content='desc2'>"
				);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.head).to.equal("test");
				expect(data.preview.body).to.equal("desc1");
				resolve();
			});
		});
	});

	it("should prefer og:description over description", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("description-og"),
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/description-og", function (req, res) {
				res.send(
					"<meta name='description' content='simple description'><meta property='og:description' content='opengraph description'>"
				);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.body).to.equal("opengraph description");
				resolve();
			});
		});
	});

	it("should find og:image with full url", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("thumb"),
			});

			link(irc, network.channels[0], message, message.text);

			const url = _makeUrl("real-test-image.png");
			app.get("/thumb", function (req, res) {
				res.send(`<title>Google</title><meta property='og:image' content='${url}'>`);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.head).to.equal("Google");
				expect(data.preview.thumb).to.equal(url);
				resolve();
			});
		});
	});

	it("should preview images whose content type has parameters", function () {
		return new Promise<void>((resolve) => {
			const url = _makeUrl("with-parameters");
			app.get("/with-parameters", function (req, res) {
				res.set("Content-Type", "image/png; charset=binary").end(testImage);
			});

			const message = irc.createMessage({text: url});
			link(irc, network.channels[0], message, message.text);

			irc.once("msg:preview", function (data) {
				expect(data.preview.type).to.equal("image");
				expect(data.preview.thumb).to.equal(url);
				resolve();
			});
		});
	});

	describe("test disableMediaPreview", function () {
		beforeEach(function () {
			Config.values.disableMediaPreview = true;
		});
		afterEach(function () {
			Config.values.disableMediaPreview = false;
		});
		it("should ignore og:image if disableMediaPreview", function () {
			return new Promise<void>((resolve) => {
				app.get("/nonexistent-test-image.png", function () {
					throw new Error("Should not fetch image");
				});

				const invalid_url = _makeUrl("nonexistent-test-image.png");
				app.get("/thumb", function (req, res) {
					res.send(
						`<title>Google</title><meta property='og:image' content='${invalid_url}>`
					);
				});
				const message = irc.createMessage({
					text: _makeUrl("thumb"),
				});

				link(irc, network.channels[0], message, message.text);

				irc.once("msg:preview", function (data) {
					expect(data.preview.head).to.equal("Google");
					expect(data.preview.type).to.equal("link");
					expect(data.preview.thumb).to.equal("");
					resolve();
				});
			});
		});
		it("should ignore og:video if disableMediaPreview", function () {
			return new Promise<void>((resolve) => {
				app.get("/nonexistent-video.mp4", function () {
					throw new Error("Should not fetch video");
				});

				const invalid_url = _makeUrl("nonexistent-video.mp4");
				app.get("/thumb", function (req, res) {
					res.send(
						`<title>Google</title><meta property='og:video:type' content='video/mp4'><meta property='og:video' content='${invalid_url}'>`
					);
				});
				const message = irc.createMessage({
					text: _makeUrl("thumb"),
				});

				link(irc, network.channels[0], message, message.text);

				irc.once("msg:preview", function (data) {
					expect(data.preview.head).to.equal("Google");
					expect(data.preview.type).to.equal("link");
					resolve();
				});
			});
		});
	});

	it("should find image_src", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("thumb-image-src"),
			});

			link(irc, network.channels[0], message, message.text);

			const url = _makeUrl("real-test-image.png");
			app.get("/thumb-image-src", function (req, res) {
				res.send(`<link rel='image_src' href='${url}'>`);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.thumb).to.equal(url);
				resolve();
			});
		});
	});

	it("should correctly resolve relative protocol", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("thumb-image-src"),
			});

			link(irc, network.channels[0], message, message.text);

			const real_image_url = _makeUrl("real-test-image.png");
			app.get("/thumb-image-src", function (req, res) {
				res.send(`<link rel='image_src' href='${real_image_url}'>`);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.thumb).to.equal(real_image_url);
				resolve();
			});
		});
	});

	it("should resolve url correctly for relative url", function () {
		return new Promise<void>((resolve) => {
			const relative_thumb_url = _makeUrl("relative-thumb");
			const message = irc.createMessage({
				text: relative_thumb_url,
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/relative-thumb", function (req, res) {
				res.send(
					"<title>test relative image</title><meta property='og:image' content='/real-test-image.png'>"
				);
			});
			const real_image_url = _makeUrl("real-test-image.png");

			irc.once("msg:preview", function (data) {
				expect(data.preview.thumb).to.equal(real_image_url);
				expect(data.preview.head).to.equal("test relative image");
				expect(data.preview.link).to.equal(relative_thumb_url);
				resolve();
			});
		});
	});

	it("should send untitled page if there is a thumbnail", function () {
		return new Promise<void>((resolve) => {
			const real_image_url = _makeUrl("real-test-image.png");
			const thumb_no_title_url = _makeUrl("thumb-no-title");
			const message = irc.createMessage({
				text: thumb_no_title_url,
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/thumb-no-title", function (req, res) {
				res.send(`<meta property='og:image' content='${real_image_url}'>`);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.head).to.equal("Untitled page");
				expect(data.preview.thumb).to.equal(real_image_url);
				expect(data.preview.link).to.equal(thumb_no_title_url);
				resolve();
			});
		});
	});

	it("should send untitled page if there is body", function () {
		return new Promise<void>((resolve) => {
			const body_no_title_url = _makeUrl("body-no-title");
			const message = irc.createMessage({
				text: body_no_title_url,
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/body-no-title", function (req, res) {
				res.send("<meta name='description' content='hello world'>");
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.head).to.equal("Untitled page");
				expect(data.preview.body).to.equal("hello world");
				expect(data.preview.thumb).to.equal("");
				expect(data.preview.link).to.equal(body_no_title_url);
				resolve();
			});
		});
	});

	it("should not send thumbnail if image is 404", function () {
		return new Promise<void>((resolve) => {
			const thumb_404_url = _makeUrl("thumb-404");
			const message = irc.createMessage({
				text: thumb_404_url,
			});

			link(irc, network.channels[0], message, message.text);

			const invalid_url = _makeUrl("this-image-does-not-exist.png");
			app.get("/thumb-404", function (req, res) {
				res.send(
					`<title>404 image</title><meta property='og:image' content='${invalid_url}>`
				);
			});

			irc.once("msg:preview", function (data) {
				expect(data.preview.head).to.equal("404 image");
				expect(data.preview.link).to.equal(thumb_404_url);
				expect(data.preview.thumb).to.be.empty;
				resolve();
			});
		});
	});

	it("should send image preview", function () {
		return new Promise<void>((resolve) => {
			const real_image_url = _makeUrl("real-test-image.png");
			const message = irc.createMessage({
				text: real_image_url,
			});

			link(irc, network.channels[0], message, message.text);

			irc.once("msg:preview", function (data) {
				expect(data.preview.type).to.equal("image");
				expect(data.preview.link).to.equal(real_image_url);
				expect(data.preview.thumb).to.equal(real_image_url);
				expect(data.preview.size).to.equal(960);
				resolve();
			});
		});
	});

	it("should load multiple URLs found in messages", function () {
		return new Promise<void>((resolve) => {
			const url_one = _makeUrl("one");
			const url_two = _makeUrl("two");
			const message = irc.createMessage({
				text: `${url_one} ${url_two}`,
			});

			link(irc, network.channels[0], message, message.text);

			expect(message.previews).to.eql([
				{
					body: "",
					head: "",
					link: url_one,
					thumb: "",
					size: -1,
					type: "loading",
					shown: null,
				},
				{
					body: "",
					head: "",
					link: url_two,
					thumb: "",
					size: -1,
					type: "loading",
					shown: null,
				},
			]);

			app.get("/one", function (req, res) {
				res.send("<title>first title</title>");
			});

			app.get("/two", function (req, res) {
				res.send("<title>second title</title>");
			});

			const previews: LinkPreview[] = [];

			irc.on("msg:preview", function (data) {
				if (data.preview.link === url_one) {
					expect(data.preview.head).to.equal("first title");
					previews[0] = data.preview;
				} else if (data.preview.link === url_two) {
					expect(data.preview.head).to.equal("second title");
					previews[1] = data.preview;
				}

				if (previews[0] && previews[1]) {
					expect(message.previews).to.eql(previews);
					resolve();
				}
			});
		});
	});

	it("should use client's preferred language as Accept-Language header", function () {
		return new Promise<void>((resolve) => {
			const language = "sv,en-GB;q=0.9,en;q=0.8";
			irc.config.browser.language = language;

			app.get("/language-check", function (req, res) {
				expect(req.headers["accept-language"]).to.equal(language);
				res.send();
				resolve();
			});

			const message = irc.createMessage({
				text: _makeUrl("language-check"),
			});

			link(irc, network.channels[0], message, message.text);
		});
	});

	it("should send accept text/html for initial request", function () {
		return new Promise<void>((resolve) => {
			app.get("/accept-header-html", function (req, res) {
				expect(req.headers.accept).to.equal(
					"text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
				);
				res.send();
				resolve();
			});

			const message = irc.createMessage({
				text: _makeUrl("accept-header-html"),
			});

			link(irc, network.channels[0], message, message.text);
		});
	});

	it("should ask for the file first when the link names a media file", function () {
		return new Promise<void>((resolve) => {
			app.get("/m/abc/laughing.gif", function (req, res) {
				expect(req.headers.accept).to.equal("image/*,video/*,audio/*,*/*;q=0.8");
				res.send();
				resolve();
			});

			const message = irc.createMessage({
				text: _makeUrl("m/abc/laughing.gif"),
			});

			link(irc, network.channels[0], message, message.text);
		});
	});

	it("chooses the Accept header from the link's path", function () {
		const page = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
		const media = "image/*,video/*,audio/*,*/*;q=0.8";

		expect(previewAccept("https://media1.tenor.com/m/x/king-homer.gif")).to.equal(media);
		expect(previewAccept("https://example.com/clip.MP4?x=1#t=2")).to.equal(media);
		expect(previewAccept("https://example.com/song.mp3")).to.equal(media);
		expect(previewAccept("https://example.com/article")).to.equal(page);
		expect(previewAccept("https://example.com/page.html?f=a.gif")).to.equal(page);
		expect(previewAccept("https://gif.example.com/")).to.equal(page);
		expect(previewAccept("not a url")).to.equal(page);
	});

	it("should send accept */* for meta image", function () {
		return new Promise<void>((resolve) => {
			const msg_url = _makeUrl("msg");
			const image_url = _makeUrl("image-url.png");
			app.get("/msg", function (req, res) {
				res.send(
					`<title>404 image</title><meta property='og:image' content='${image_url}'>`
				);
			});

			app.get("/image-url.png", function (req, res) {
				expect(req.headers.accept).to.equal("*/*");
				res.send();
				resolve();
			});

			const message = irc.createMessage({
				text: msg_url,
			});

			link(irc, network.channels[0], message, message.text);
		});
	});

	it("should not add slash to url", function () {
		return new Promise<void>((resolve) => {
			const url = _makeUrl("").slice(0, -1); // trim the trailing slash for testing
			const message = irc.createMessage({
				text: url,
			});

			link(irc, network.channels[0], message, message.text);

			irc.once("msg:preview", function (data) {
				expect(data.preview.link).to.equal(url);
				resolve();
			});
		});
	});

	it("should work on non-ASCII urls", function () {
		return new Promise<void>((resolve) => {
			const links = [
				"unicode/ıoı-test",
				"unicode/русский-текст-test",
				"unicode/🙈-emoji-test",
				"unicodeq/?q=ıoı-test",
				"unicodeq/?q=русский-текст-test",
				"unicodeq/?q=🙈-emoji-test",
			].map((p) => _makeUrl(p));
			const message = irc.createMessage({
				text: links.join(" "),
			});

			link(irc, network.channels[0], message, message.text);

			app.get("/unicode/:q", function (req, res) {
				res.send(`<title>${escapeHtml(req.params.q)}</title>`);
			});

			app.get("/unicodeq/", function (req, res) {
				res.send(`<title>${escapeHtml(String(req.query.q))}</title>`);
			});

			const previews: LinkPreview[] = [];

			irc.on("msg:preview", function (data) {
				previews.push(data.preview.link);

				if (data.preview.link.includes("ıoı-test")) {
					expect(data.preview.head).to.equal("ıoı-test");
				} else if (data.preview.link.includes("русский-текст-test")) {
					expect(data.preview.head).to.equal("русский-текст-test");
				} else if (data.preview.link.includes("🙈-emoji-test")) {
					expect(data.preview.head).to.equal("🙈-emoji-test");
				} else {
					expect("This should never happen").to.equal(data.preview.link);
				}

				if (previews.length === 5) {
					expect(
						message.previews.map((preview) => preview.link as LinkPreview)
					).to.have.members(previews);
					resolve();
				}
			});
		});
	});

	describe("previews per message", function () {
		// Twelve different image links in one message
		const manyImages = () =>
			Array.from({length: 12}, (_, i) => _makeUrl(`real-test-image.png?n=${i}`)).join(" ");

		// Builds the previews and waits for every fetch to finish
		const previewCount = (setting?: unknown) =>
			new Promise<number>((resolve) => {
				if (setting !== undefined) {
					irc.config.clientSettings.previewsPerMessage = setting;
				}

				const message = irc.createMessage({text: manyImages()});
				link(irc, network.channels[0], message, message.text);

				const expected = message.previews.length;
				let done = 0;

				irc.on("msg:preview", () => {
					if (++done === expected) {
						resolve(expected);
					}
				});
			});

		it("gives 5 previews by default", async function () {
			expect(await previewCount()).to.equal(5);
		});

		it("gives as many previews as the user's setting", async function () {
			expect(await previewCount(2)).to.equal(2);
			irc.removeAllListeners("msg:preview");
			expect(await previewCount(8)).to.equal(8);
		});

		it("keeps the first links in the message", function () {
			irc.config.clientSettings.previewsPerMessage = 3;
			const message = irc.createMessage({text: manyImages()});
			link(irc, network.channels[0], message, message.text);

			expect(message.previews.map((p: LinkPreview) => p.link)).to.deep.equal([
				_makeUrl("real-test-image.png?n=0"),
				_makeUrl("real-test-image.png?n=1"),
				_makeUrl("real-test-image.png?n=2"),
			]);
		});

		it("clamps a stored value outside 1 to 10", async function () {
			expect(await previewCount(50)).to.equal(10);
			irc.removeAllListeners("msg:preview");
			expect(await previewCount(0)).to.equal(1);
			irc.removeAllListeners("msg:preview");
			expect(await previewCount("nonsense")).to.equal(5);
		});
	});

	it("should not fetch links without a schema", function () {
		const message = irc.createMessage({
			text: `//${host}:${port} ${host}:${port} //${host}:${port}/test ${host}:${port}/test`,
		});

		link(irc, network.channels[0], message, message.text);

		expect(message.previews).to.be.empty;
	});

	it("should de-duplicate links", function () {
		return new Promise<void>((resolve) => {
			app.get("/", function (req, res) {
				res.send(
					"<!DOCTYPE html><html><head><title>test</title></head><body></body></html>"
				);
			});

			const message = irc.createMessage({
				text: `//${host}:${port}/ http://${host}:${port}/ http://${host}:${port}/`,
			});

			link(irc, network.channels[0], message, message.text);

			const root_url = _makeUrl("");
			expect(message.previews).to.deep.equal([
				{
					type: "loading",
					head: "",
					body: "",
					thumb: "",
					size: -1,
					link: root_url,
					shown: null,
				},
			]);

			irc.once("msg:preview", function (data) {
				expect(data.preview.link).to.equal(root_url);
				expect(data.preview.type).to.equal("link");
				resolve();
			});
		});
	});

	it("should not try to fetch links with wrong protocol", function () {
		const message = irc.createMessage({
			text: "ssh://example.com ftp://example.com irc://example.com http:////////example.com",
		});

		expect(message.previews).to.be.empty;
	});

	it("should not try to fetch links with username or password", function () {
		const message = irc.createMessage({
			text: "http://root:'some%pass'@hostname/database http://a:%p@c http://a:%p@example.com http://test@example.com",
		});

		expect(message.previews).to.be.empty;
	});

	it("should fetch same link only once at the same time", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("basic-og-once"),
			});

			let requests = 0;
			let responses = 0;

			irc.config.browser.language = "very nice language";

			link(irc, network.channels[0], message, message.text);
			link(irc, network.channels[0], message, message.text);
			process.nextTick(() => link(irc, network.channels[0], message, message.text));

			app.get("/basic-og-once", function (req, res) {
				requests++;

				expect(req.header("accept-language")).to.equal("very nice language");

				// delay the request so it doesn't resolve immediately
				setTimeout(() => {
					res.send("<title>test prefetch</title>");
				}, 100);
			});

			const cb = (data) => {
				responses++;

				expect(data.preview.head, "test prefetch");

				if (responses === 3) {
					irc.removeListener("msg:preview", cb);
					expect(requests).to.equal(1);
					resolve();
				}
			};

			irc.on("msg:preview", cb);
		});
	});

	it("should fetch same link with different languages multiple times", function () {
		return new Promise<void>((resolve) => {
			const message = irc.createMessage({
				text: _makeUrl("basic-og-once-lang"),
			});

			const requests: string[] = [];
			let responses = 0;

			irc.config.browser.language = "first language";
			link(irc, network.channels[0], message, message.text);

			setTimeout(() => {
				irc.config.browser.language = "second language";
				link(irc, network.channels[0], message, message.text);
			}, 100);

			app.get("/basic-og-once-lang", function (req, res) {
				requests.push(req.header("accept-language"));

				// delay the request so it doesn't resolve immediately
				setTimeout(() => {
					res.send("<title>test prefetch</title>");
				}, 100);
			});

			const cb = (data) => {
				responses++;

				expect(data.preview.head, "test prefetch");

				if (responses === 2) {
					irc.removeListener("msg:preview", cb);
					expect(requests).to.deep.equal(["first language", "second language"]);
					resolve();
				}
			};

			irc.on("msg:preview", cb);
		});
	});
	describe("preview blocklist", function () {
		afterEach(function () {
			Config.values.prefetchBlocklist = undefined;
		});

		const previewsOf = (text: string, nick = "someone"): Msg => {
			const message: Msg = irc.createMessage({text, from: {nick}});
			link(irc, network.channels[0], message, message.text);
			return message;
		};

		it("skips links to a blocked domain, from the user's setting", function () {
			irc.config.clientSettings.previewBlockDomains = host;
			const message = previewsOf(`${_makeUrl("real-test-image.png")} https://other.test/`);

			expect(message.previews.map((p: LinkPreview) => p.link)).toEqual([
				"https://other.test/",
			]);
		});

		it("skips links to a blocked domain, from config.js", function () {
			Config.values.prefetchBlocklist = {domains: [host]};
			expect(previewsOf(_makeUrl("real-test-image.png")).previews).toEqual([]);
		});

		it("skips every link a blocked nick sends", function () {
			irc.config.clientSettings.previewBlockNicks = "spam*";
			expect(previewsOf("https://a.test/ https://b.test/", "SpamBot").previews).toEqual([]);
			expect(previewsOf("https://a.test/", "friend").previews).toHaveLength(1);
		});

		it("drops a preview redirected to a blocked domain", async function () {
			app.get("/to-blocked", (req, res) => {
				res.redirect(`http://localhost:${port}/real-test-image.png`);
			});
			irc.config.clientSettings.previewBlockDomains = "localhost";

			const message = previewsOf(_makeUrl("to-blocked"));
			expect(message.previews).toHaveLength(1);
			await vi.waitFor(() => expect(message.previews).toEqual([]));
		});

		it("refuses requested previews of blocked links", function () {
			irc.config.clientSettings.previewBlockDomains = host;
			const url = _makeUrl("real-test-image.png");
			const message = irc.createMessage({text: url, from: {nick: "someone"}});

			expect(fetchRequestedPreview(irc, network.channels[0], message, url)).toBe(false);
		});
	});

	describe("a network's own blocklist", function () {
		beforeEach(function () {
			irc.networks = [network];
		});

		afterEach(function () {
			irc.networks = [];
			network.previewBlockChannels = "";
			network.previewBlockDomains = "";
			network.previewBlockNicks = "";
		});

		const previewsIn = (chan: Chan, text: string, nick = "someone"): Msg => {
			const message: Msg = irc.createMessage({text, from: {nick}});
			link(irc, chan, message, message.text);
			return message;
		};

		it("fetches nothing in a listed channel", function () {
			const chan = network.channels[0];
			network.previewBlockChannels = chan.name.toUpperCase();

			expect(previewsIn(chan, _makeUrl("real-test-image.png")).previews).toEqual([]);
		});

		it("skips the network's domains and nicks", function () {
			const chan = network.channels[0];
			network.previewBlockDomains = host;
			network.previewBlockNicks = "spam*";

			expect(previewsIn(chan, _makeUrl("real-test-image.png")).previews).toEqual([]);
			expect(previewsIn(chan, "https://a.test/", "SpamBot").previews).toEqual([]);
			expect(previewsIn(chan, "https://a.test/").previews).toHaveLength(1);
		});

		it("refuses requested previews in a listed channel", function () {
			const chan = network.channels[0];
			network.previewBlockChannels = chan.name;
			const url = _makeUrl("real-test-image.png");
			const message = irc.createMessage({text: url, from: {nick: "someone"}});

			expect(fetchRequestedPreview(irc, chan, message, url)).toBe(false);
		});
	});

	describe("links relayed by a shoutbox bridge", function () {
		beforeEach(function () {
			irc.networks = [network];
			Config.values.trackers = {DP: {name: "DarkPeers", network: "example.com"}};
		});

		afterEach(function () {
			irc.networks = [];
			irc.config.clientSettings.previewBlockNicks = "";
			network.previewBlockNicks = "";
			Config.values.trackers = null;
		});

		// The lobby comes first, then the network's channel
		const channel = () => (network.channels as Chan[]).find((c) => c.name === "#test-channel")!;

		const relayed = (text: string, type = MessageType.MESSAGE): Msg => {
			const message: Msg = irc.createMessage({text, type, from: {nick: "dp"}});
			link(irc, channel(), message, message.text);
			return message;
		};

		it("skips links of a blocked user the bridge names", function () {
			irc.config.clientSettings.previewBlockNicks = "Spammer";

			expect(relayed("[spammer] https://a.test/").previews).toEqual([]);
			expect(relayed("[friend] https://a.test/").previews).toHaveLength(1);
		});

		it("checks the network's list too, and actions", function () {
			network.previewBlockNicks = "spam*";

			expect(relayed("[spammer] https://a.test/", MessageType.ACTION).previews).toEqual([]);
		});

		it("reads no bridge on a network that isn't the tracker's", function () {
			irc.config.clientSettings.previewBlockNicks = "spammer";
			Config.values.trackers = {DP: {name: "DarkPeers", network: "other.test"}};

			expect(relayed("[spammer] https://a.test/").previews).toHaveLength(1);
		});

		it("refuses requested previews of a blocked bridged user", function () {
			irc.config.clientSettings.previewBlockNicks = "spammer";
			const url = _makeUrl("real-test-image.png");
			const message = irc.createMessage({
				text: `[spammer] ${url}`,
				type: MessageType.MESSAGE,
				from: {nick: "dp"},
			});

			expect(fetchRequestedPreview(irc, channel(), message, url)).toBe(false);
		});
	});

	describe("previews asked for by hand", function () {
		const historyMessage = (text: string) =>
			new Msg({text, time: new Date("2026-01-02T03:04:05.000Z")});

		it("fetches a link in the message and says which message by its time", function () {
			return new Promise<void>((resolve) => {
				const url = _makeUrl("asked");
				const message = historyMessage(`look ${url}`);

				app.get("/asked", function (req, res) {
					res.send("<title>asked for</title>");
				});

				irc.once("msg:preview", function (data) {
					expect(data.preview.head).to.equal("asked for");
					expect(data.preview.shown).to.equal(true);
					expect(data.time).to.equal(message.time.getTime());
					resolve();
				});

				expect(fetchRequestedPreview(irc, network.channels[0], message, url)).to.equal(
					true
				);
				expect(message.previews[0].type).to.equal("loading");
			});
		});

		it("does not fetch a link that isn't in the message", function () {
			const message = historyMessage("no links here");

			expect(
				fetchRequestedPreview(irc, network.channels[0], message, _makeUrl("elsewhere"))
			).to.equal(false);
			expect(message.previews).to.deep.equal([]);
		});

		it("reports a page with nothing to show instead of going quiet", function () {
			return new Promise<void>((resolve) => {
				const url = _makeUrl("empty");
				const message = historyMessage(url);

				app.get("/empty", function (req, res) {
					res.send("<p>nothing</p>");
				});

				irc.once("msg:preview", function (data) {
					expect(data.preview.type).to.equal("error");
					expect(data.preview.message).to.equal("No preview");
					resolve();
				});

				fetchRequestedPreview(irc, network.channels[0], message, url);
			});
		});

		it("answers a quiet request with nothing to show with a hidden preview, once", function () {
			return new Promise<void>((resolve) => {
				const url = _makeUrl("empty-quiet");
				const message = historyMessage(url);
				let fetched = 0;

				app.get("/empty-quiet", function (req, res) {
					fetched++;
					res.send("<p>nothing</p>");
				});

				irc.once("msg:preview", function (data) {
					expect(data.preview.type).to.equal("none");
					expect(data.preview.shown).to.equal(false);

					// Asked quietly again: answered from what is known
					irc.once("msg:preview", function (again) {
						expect(again.preview.type).to.equal("none");
						expect(fetched).to.equal(1);
						resolve();
					});
					expect(
						fetchRequestedPreview(irc, network.channels[0], message, url, true)
					).to.equal(false);
				});

				fetchRequestedPreview(irc, network.channels[0], message, url, true);
			});
		});

		it("fetches a few requested previews at a time", function () {
			const saved = {...requestLimits};
			requestLimits.active = 1;
			requestLimits.waiting = 1;

			return new Promise<void>((resolve, reject) => {
				const order: string[] = [];
				let release: (() => void) | undefined;

				app.get("/slow-:n", function (req, res) {
					const first = req.params.n === "1";
					order.push(first ? "1" : "2");

					const send = () => {
						res.send(
							`<title>slow ${first ? 1 : 2}</title><meta name="description" content="x">`
						);
					};

					if (first) {
						release = send;
					} else {
						send();
					}
				});

				const first = historyMessage(_makeUrl("slow-1"));
				const second = historyMessage(_makeUrl("slow-2"));
				const third = historyMessage(_makeUrl("slow-3"));
				const chan = network.channels[0];

				expect(fetchRequestedPreview(irc, chan, first, _makeUrl("slow-1"), true)).to.equal(
					true
				);
				expect(fetchRequestedPreview(irc, chan, second, _makeUrl("slow-2"), true)).to.equal(
					true
				);
				// Nothing left to wait in: dropped, and can be asked for later
				expect(fetchRequestedPreview(irc, chan, third, _makeUrl("slow-3"), true)).to.equal(
					false
				);
				expect(third.previews).to.deep.equal([]);

				const heads: string[] = [];

				const onPreview = (data: {preview: {head: string}}) => {
					heads.push(data.preview.head);

					if (heads.length === 2) {
						irc.off("msg:preview", onPreview);

						try {
							expect(order).to.deep.equal(["1", "2"]);
							expect(heads).to.deep.equal(["slow 1", "slow 2"]);
							resolve();
						} catch (err) {
							reject(err instanceof Error ? err : new Error(String(err)));
						}
					}
				};

				irc.on("msg:preview", onPreview);

				// The second waits for the first to finish
				setTimeout(() => {
					try {
						expect(order).to.deep.equal(["1"]);
					} catch (err) {
						reject(err instanceof Error ? err : new Error(String(err)));
					}

					release?.();
				}, 200);
			}).finally(() => Object.assign(requestLimits, saved));
		});
	});

	describe("YouTube links", function () {
		const id = "dQw4w9WgXcQ";
		// YouTube sends about 18 KiB of headers, Node accepts 16 KiB by default
		const bigHeader = "a".repeat(20 * 1024);
		const thumbUrl = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
		const requested = () => youtubeRedirect.requests.map((r) => r.url);

		// Requests to YouTube go to the test server, under /yt/<host>/<path>
		beforeEach(function () {
			youtubeRedirect.requests = [];

			youtubeRedirect.to = (target) => {
				const url = new URL(target);

				return /(^|\.)(youtube\.com|ytimg\.com)$/.test(url.hostname)
					? _makeUrl(`yt/${url.hostname}${url.pathname}${url.search}`)
					: null;
			};

			app.get(`/yt/i.ytimg.com/vi/${id}/hqdefault.jpg`, function (req, res) {
				res.type("png").send(testImage);
			});
		});

		afterEach(function () {
			youtubeRedirect.to = null;
			Config.values.disableMediaPreview = false;
		});

		const serveOEmbed = (body: unknown) => {
			app.get("/yt/www.youtube.com/oembed", function (req, res) {
				expect(req.query.url).to.equal(`https://www.youtube.com/watch?v=${id}`);
				res.json(body);
			});
		};

		const preview = (text: string) =>
			new Promise<LinkPreview>((resolve) => {
				const message = irc.createMessage({text});
				irc.once("msg:preview", (data) => resolve(data.preview));
				link(irc, network.channels[0], message, message.text);
			});

		it("should preview a youtu.be link from oEmbed", async function () {
			serveOEmbed({title: "A video", author_name: "A channel", thumbnail_url: thumbUrl});

			const data = await preview(`https://youtu.be/${id}?si=share`);

			expect(data.type).to.equal("link");
			expect(data.head).to.equal("A video");
			expect(data.body).to.equal("A channel");
			expect(data.thumb).to.equal(thumbUrl);
			expect(data.link).to.equal(`https://youtu.be/${id}?si=share`);
			expect(data.embed).to.deep.equal({
				url: `https://www.youtube-nocookie.com/embed/${id}`,
				vertical: false,
			});
			expect(requested()).to.have.length(2);
			expect(requested()[0]).to.match(/^https:\/\/www\.youtube\.com\/oembed\?/);
			expect(requested()[1]).to.equal(thumbUrl);
		});

		it("should use the video's hqdefault thumbnail when oEmbed has none", async function () {
			serveOEmbed({title: "A short"});

			const data = await preview(`https://www.youtube.com/shorts/${id}`);

			expect(data.head).to.equal("A short");
			expect(data.body).to.equal("");
			expect(data.thumb).to.equal(thumbUrl);
			expect(data.embed?.vertical).to.equal(true);
		});

		it("should preview the page when there is no oEmbed", async function () {
			app.get("/yt/www.youtube.com/oembed", function (req, res) {
				res.status(401).send("Unauthorized");
			});
			app.get("/yt/m.youtube.com/watch", function (req, res) {
				expect(req.query.v).to.equal(id);
				res.set("X-Large", bigHeader).send("<title>A video - YouTube</title>");
			});

			const data = await preview(`https://m.youtube.com/watch?v=${id}`);

			expect(data.type).to.equal("link");
			expect(data.head).to.equal("A video - YouTube");
			expect(data.thumb).to.equal(thumbUrl);
			// No oEmbed, the video may not allow embedding
			expect(data.embed).to.equal(undefined);
		});

		it("should accept the large headers of other YouTube pages", async function () {
			app.get("/yt/www.youtube.com/@channel", function (req, res) {
				res.set("X-Large", bigHeader).send("<title>A channel - YouTube</title>");
			});

			const data = await preview("https://www.youtube.com/@channel");

			expect(data.type).to.equal("link");
			expect(data.head).to.equal("A channel - YouTube");
			expect(youtubeRedirect.requests[0].maxHeaderSize).to.equal(64 * 1024);
		});

		it("should keep the default header limit for other sites", async function () {
			app.get("/large-headers", function (req, res) {
				res.set("X-Large", bigHeader).send("<title>Too big</title>");
			});

			const data = await preview(_makeUrl("large-headers"));

			expect(data.type).to.equal("error");
		});

		it("should not send a thumbnail that doesn't load", async function () {
			serveOEmbed({
				title: "A video",
				thumbnail_url: `https://i.ytimg.com/vi/${id}/missing.jpg`,
			});

			const data = await preview(`https://www.youtube.com/watch?v=${id}`);

			expect(data.head).to.equal("A video");
			expect(data.thumb).to.equal("");
		});

		it("should not offer the player if youtubeEmbed is off", async function () {
			Config.values.youtubeEmbed = false;
			serveOEmbed({title: "A video", thumbnail_url: thumbUrl});

			try {
				const data = await preview(`https://www.youtube.com/watch?v=${id}`);

				expect(data.thumb).to.equal(thumbUrl);
				expect(data.embed).to.equal(undefined);
			} finally {
				Config.values.youtubeEmbed = true;
			}
		});

		it("should not fetch the thumbnail if disableMediaPreview", async function () {
			Config.values.disableMediaPreview = true;
			serveOEmbed({title: "A video", thumbnail_url: thumbUrl});

			const data = await preview(`https://www.youtube.com/watch?v=${id}`);

			expect(data.head).to.equal("A video");
			expect(data.thumb).to.equal("");
			expect(data.embed).to.equal(undefined);
			expect(requested()).to.have.length(1);
		});
	});
	describe("previews for the details page", function () {
		let hits: number;

		beforeEach(function () {
			hits = 0;
			app.get("/page", function (req, res) {
				hits++;
				res.send("<title>a page</title>");
			});
			app.get("/elsewhere", function (req, res) {
				res.redirect(`http://localhost:${port}/page`);
			});
			irc.networks = [network];
		});

		afterEach(function () {
			Config.values.prefetchBlocklist = {domains: [], channels: [], nicks: []} as never;
		});

		const offered = (url: string) => {
			const chan = network.channels[0] as Chan;
			offerLink(irc, chan, irc.createMessage({text: url, from: {nick: "bob"}}), url);
			return chan;
		};

		it("fetches a link it offered, once", async function () {
			const url = _makeUrl("page");
			const chan = offered(url);
			expect(await previewFor(irc, chan, url)).toMatchObject({head: "a page"});
			expect(await previewFor(irc, chan, url)).toMatchObject({head: "a page"});
			expect(hits).toBe(1);
		});

		it("fetches nothing else", async function () {
			const chan = network.channels[0];
			expect(await previewFor(irc, chan, _makeUrl("page"))).toBe(null);
			// Offered in another conversation
			offered(_makeUrl("page"));
			const other = new Chan({id: 77, name: "#other"});
			expect(await previewFor(irc, other, _makeUrl("page"))).toBe(null);
			expect(hits).toBe(0);
		});

		it("follows the blocklist, also for what was fetched before", async function () {
			const url = _makeUrl("page");
			const chan = offered(url);
			expect(await previewFor(irc, chan, url)).toMatchObject({head: "a page"});

			for (const blocklist of [
				{domains: [host]},
				{nicks: ["bob"]},
				{channels: [chan.name]},
			]) {
				Config.values.prefetchBlocklist = blocklist;
				expect(await previewFor(irc, chan, url)).toBe(null);
			}

			expect(hits).toBe(1);
		});

		it("shows nothing for a redirect to a blocked domain", async function () {
			Config.values.prefetchBlocklist = {domains: ["localhost"]};
			const url = _makeUrl("elsewhere");
			expect(await previewFor(irc, offered(url), url)).toBe(null);
		});
	});

	describe("non-public addresses", function () {
		const blockedMessage = "Link points to a non-public address and was not fetched.";
		let hits: number;

		beforeEach(function () {
			hits = 0;
			app.get("/internal", function (req, res) {
				hits++;
				res.send("<title>internal service</title>");
			});
			Config.values.prefetchAllowPrivateIPs = false;
		});

		afterEach(function () {
			Config.values.prefetchAllowPrivateIPs = true;
			exemptAddresses.clear();
		});

		const expectBlocked = async (url: string) => {
			const message = irc.createMessage({text: url});
			link(irc, network.channels[0], message, message.text);

			await vi.waitFor(() =>
				expect(message.previews[0]).toMatchObject({
					type: "error",
					error: "message",
					message: blockedMessage,
				})
			);
			expect(hits).to.equal(0);
		};

		// Bracketed IPv6 literals are not detected as links in message text, but
		// can still be reached through redirects and page metadata
		const expectFetchBlocked = async (url: string) => {
			await expect(fetchLink(url, {})).rejects.toThrow(blockedMessage);
			expect(hits).to.equal(0);
		};

		it("should not fetch a loopback IP address", function () {
			return expectBlocked(`http://127.0.0.1:${port}/internal`);
		});

		it("should not fetch a hostname that resolves to a loopback address", function () {
			return expectBlocked(`http://localhost:${port}/internal`);
		});

		it("should not fetch a loopback address written in decimal notation", function () {
			return expectBlocked(`http://2130706433:${port}/internal`);
		});

		it("should not fetch the unspecified address", function () {
			return expectBlocked(`http://0.0.0.0:${port}/internal`);
		});

		it("should not fetch a non-public address through a bound agent", function () {
			Config.values.bind = "127.0.0.1";
			return expectBlocked(`http://127.0.0.1:${port}/internal`);
		});

		for (const ip of [
			"::1",
			"::ffff:127.0.0.1",
			"::",
			"fd00::1",
			"fe80::1",
			"64:ff9b::7f00:1",
		]) {
			it(`should not fetch [${ip}]`, function () {
				return expectFetchBlocked(`http://[${ip}]:${port}/internal`);
			});
		}

		describe("redirects", function () {
			let redirectHits: number;

			beforeEach(function () {
				redirectHits = 0;
				// The first hop has to be the local test server; everything it
				// redirects to is still checked
				exemptAddresses.add("127.0.0.1");
			});

			const expectRedirectBlocked = async (target: string) => {
				app.get("/redirect", function (req, res) {
					redirectHits++;
					res.redirect(target);
				});

				await expectBlocked(`http://127.0.0.1:${port}/redirect`);

				// The redirect itself was followed, only its target was refused
				expect(redirectHits).to.equal(1);
			};

			it("should not follow a redirect to another loopback address", function () {
				return expectRedirectBlocked(`http://127.0.0.2:${port}/internal`);
			});

			it("should not follow a redirect to a link-local address", function () {
				return expectRedirectBlocked("http://169.254.169.254/latest/meta-data/");
			});

			it("should not follow a redirect to an IPv6 loopback address", function () {
				return expectRedirectBlocked(`http://[::1]:${port}/internal`);
			});

			it("should not follow a redirect to an IPv4-mapped loopback address", function () {
				return expectRedirectBlocked(`http://[::ffff:127.0.0.1]:${port}/internal`);
			});

			it("should not follow a redirect to a name that resolves to loopback", function () {
				return expectRedirectBlocked(`http://localhost:${port}/internal`);
			});
		});

		it("should fetch non-public addresses when prefetchAllowPrivateIPs is enabled", async function () {
			Config.values.prefetchAllowPrivateIPs = true;

			const message = irc.createMessage({text: `http://127.0.0.1:${port}/internal`});
			link(irc, network.channels[0], message, message.text);

			await vi.waitFor(() =>
				expect(message.previews[0]).toMatchObject({head: "internal service"})
			);
			expect(hits).to.equal(1);
		});
	});
});

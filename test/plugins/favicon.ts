import {expect} from "chai";
import {vi} from "vitest";
import dns from "node:dns";
import {fetch, Response} from "undici";
import {faviconDomains, faviconFor, iconFromHtml} from "../../server/plugins/favicon.js";

vi.mock("undici", async (importOriginal) => ({
	...(await importOriginal<typeof import("undici")>()),
	fetch: vi.fn(),
}));

describe("network favicons", function () {
	it("tries the parent domain first, and nothing for IPs or single names", function () {
		expect(faviconDomains("irc.libera.chat")).to.deep.equal(["libera.chat", "irc.libera.chat"]);
		expect(faviconDomains("Libera.Chat.")).to.deep.equal(["libera.chat"]);
		expect(faviconDomains("127.0.0.1")).to.deep.equal([]);
		expect(faviconDomains("::1")).to.deep.equal([]);
		expect(faviconDomains("localhost")).to.deep.equal([]);
		expect(faviconDomains("bad host/x")).to.deep.equal([]);
	});

	it("checks destinations introduced by both icon links and redirects", async function () {
		const request = vi.mocked(fetch);
		request.mockReset();
		request
			.mockResolvedValueOnce(
				new Response('<link rel="icon" href="http://[::1]/icon">', {
					headers: {"content-type": "text/html"},
				})
			)
			.mockResolvedValueOnce(
				new Response(null, {
					status: 302,
					headers: {location: "http://127.1/icon"},
				})
			);

		expect(await faviconFor("favicon-target.test")).to.equal(null);
		expect(request.mock.calls.map(([url]) => url)).to.deep.equal([
			"https://favicon-target.test/",
			"https://favicon-target.test/favicon.ico",
		]);
	});

	it("picks the biggest icon link in a page", function () {
		const html = `
			<link rel="stylesheet" href="/a.css">
			<link rel="icon" href="/favicon-16.png" sizes="16x16">
			<link rel="mask-icon" href="/mask.svg">
			<link rel="icon" href="/favicon-64.png" sizes="64x64">
			<link href="https://cdn.example.org/touch.png" rel="apple-touch-icon">`;
		expect(iconFromHtml(html, "https://example.org/x/")).to.equal(
			"https://cdn.example.org/touch.png"
		);
		expect(
			iconFromHtml(`<link rel="shortcut icon" href="fav.ico">`, "https://e.org/p/")
		).to.equal("https://e.org/p/fav.ico");
		expect(
			iconFromHtml(`<link rel="icon" href="javascript:alert(1)">`, "https://e.org/")
		).to.equal(null);
		expect(iconFromHtml("<p>nothing</p>", "https://e.org/")).to.equal(null);
	});

	it("connects to public addresses only, whatever the preview settings allow", async function () {
		const {fetch: realFetch} = await vi.importActual<typeof import("undici")>("undici");
		const request = vi.mocked(fetch);
		request.mockReset();
		request.mockImplementation(realFetch);

		// NAT64 for 127.0.0.1, 6to4 for 10.0.0.1, and a site-local address
		for (const [i, address] of ["64:ff9b::7f00:1", "2002:a00:1::1", "fec0::1"].entries()) {
			const lookup = vi
				.spyOn(dns, "lookup")
				.mockImplementation(((
					_host: string,
					_options: unknown,
					callback: (e: null, a: dns.LookupAddress[]) => void
				) => callback(null, [{address, family: 6}])) as never);

			expect(await faviconFor(`rebind${i}.test`)).to.equal(null);
			expect(lookup.mock.calls.length).to.be.greaterThan(0);
			const failures = await Promise.allSettled(
				request.mock.results.map((r) => r.value as Promise<unknown>)
			);
			expect(
				failures.every(
					(f) =>
						f.status === "rejected" &&
						(f.reason as {cause?: {code?: string}}).cause?.code === "ENONPUBLIC"
				),
				address
			).to.equal(true);
			lookup.mockRestore();
		}
	});

	it("makes lookups over the limit wait instead of answering that there is no icon", async function () {
		const request = vi.mocked(fetch);
		request.mockReset();
		let running = 0;
		let most = 0;
		request.mockImplementation(async () => {
			most = Math.max(most, ++running);
			await new Promise((resolve) => setTimeout(resolve, 5));
			running--;
			return new Response("icon", {headers: {"content-type": "image/png"}});
		});

		const icons = await Promise.all(
			Array.from({length: 20}, (_, i) => faviconFor(`busy${i}.test`))
		);

		expect(icons.every((icon) => icon?.startsWith("data:image/png"))).to.equal(true);
		expect(most).to.be.at.most(8);
	});

	it("asks the site again on a refresh, but not right after, and keeps an icon it had", async function () {
		const request = vi.mocked(fetch);
		const now = Date.now();
		const clock = vi.spyOn(Date, "now").mockReturnValue(now);
		const answer = (text: string | null) =>
			request.mockImplementation(() =>
				Promise.resolve(
					text === null
						? new Response("", {status: 503})
						: new Response(text, {headers: {"content-type": "image/png"}})
				)
			);
		const icon = (text: string) =>
			`data:image/png;base64,${Buffer.from(text).toString("base64")}`;

		try {
			answer("one");
			expect(await faviconFor("again.test")).to.equal(icon("one"));
			answer("two");
			expect(await faviconFor("again.test", true)).to.equal(icon("one"));
			clock.mockReturnValue(now + 11 * 1000);
			expect(await faviconFor("again.test")).to.equal(icon("one"));
			expect(await faviconFor("again.test", true)).to.equal(icon("two"));
			answer(null);
			clock.mockReturnValue(now + 30 * 1000);
			expect(await faviconFor("again.test", true)).to.equal(icon("two"));
		} finally {
			clock.mockRestore();
		}
	});
});

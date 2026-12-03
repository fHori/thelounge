import {expect} from "chai";
import Config from "../../server/config.js";
import {stickerProviderFor} from "../../shared/types/gifs.js";
import {
	allowGifSearch,
	fetchGifFile,
	gifImageHosts,
	gifLimits,
	gifProvider,
	gifProviders,
	isGifMediaUrl,
	parseGiphy,
	parseKlipy,
	parseTenor,
	resetGifs,
} from "../../server/plugins/gifs.js";

describe("GIF search", function () {
	beforeEach(resetGifs);

	it("reads Giphy results and paging", function () {
		const page = parseGiphy({
			data: [
				{
					id: "a",
					title: "hello",
					images: {
						fixed_width: {
							url: "https://media.giphy.com/a/200w.gif",
							width: "200",
							height: "150",
							mp4: "https://media.giphy.com/a/200w.mp4",
						},
						downsized: {url: "https://media.giphy.com/a/giphy-downsized.gif"},
						original: {url: "https://media.giphy.com/a/giphy.gif"},
					},
				},
				{id: "no-images"},
				{
					id: "http",
					images: {fixed_width: {url: "http://x/a.gif"}, original: {url: "http://x"}},
				},
			],
			pagination: {total_count: 100, count: 30, offset: 0},
		});

		expect(page.items).to.deep.equal([
			{
				id: "a",
				title: "hello",
				preview: {
					url: "https://media.giphy.com/a/200w.gif",
					width: 200,
					height: 150,
					mp4: "https://media.giphy.com/a/200w.mp4",
				},
				url: "https://media.giphy.com/a/giphy-downsized.gif",
			},
		]);
		expect(page.next).to.equal("30");
		expect(parseGiphy({data: [], pagination: {total_count: 0}}).next).to.equal(null);
	});

	it("reads Tenor v1 and v2 results", function () {
		const v1 = parseTenor({
			results: [
				{
					id: "1",
					content_description: "a wave",
					media: [
						{
							tinygif: {url: "https://media.tenor.com/t.gif", dims: [220, 124]},
							gif: {url: "https://media.tenor.com/g.gif"},
						},
					],
				},
			],
			next: "20",
		});
		expect(v1.items[0]).to.deep.include({
			id: "1",
			title: "a wave",
			url: "https://media.tenor.com/g.gif",
		});
		expect(v1.items[0].preview).to.deep.include({width: 220, height: 124});
		expect(v1.next).to.equal("20");

		const v2 = parseTenor({
			results: [
				{
					id: "2",
					media_formats: {
						tinygif: {url: "https://media.tenor.com/t2.gif", dims: [100, 80]},
						gif: {url: "https://media.tenor.com/g2.gif"},
						tinymp4: {url: "https://media.tenor.com/t2.mp4"},
					},
				},
			],
			next: "",
		});
		expect(v2.items[0].preview.mp4).to.equal("https://media.tenor.com/t2.mp4");
		expect(v2.next).to.equal(null);
	});

	it("rehosts only GIFs from the provider's media hosts", async function () {
		expect(isGifMediaUrl("https://media.giphy.com/a/giphy.gif", ["giphy"])).to.equal(true);
		expect(isGifMediaUrl("https://i.giphy.com/a.gif", ["giphy"])).to.equal(true);
		expect(isGifMediaUrl("https://media.tenor.com/a.gif", ["tenor"])).to.equal(true);
		expect(isGifMediaUrl("https://media.tenor.com/a.gif", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("http://media.giphy.com/a.gif", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("https://evilgiphy.com/a.gif", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("https://giphy.com.evil.test/a.gif", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("https://media.giphy.com:8443/a.gif", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("https://u:p@media.giphy.com/a.gif", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("not a url", ["giphy"])).to.equal(false);
		expect(isGifMediaUrl("https://media.tenor.com/a.gif", ["giphy", "tenor"])).to.equal(true);
		expect(isGifMediaUrl("https://media.giphy.com/a.gif", [])).to.equal(false);

		// Refused before any request is made
		let error = "";
		await fetchGifFile("https://127.0.0.1/a.gif", 1000).catch(
			(e: Error) => (error = e.message)
		);
		expect(error).to.contain("Not a GIF");
	});

	it("reads KLIPY results and paging, without ads", function () {
		const gif = (size: string) => ({
			gif: {url: `https://static.klipy.com/ii/a/${size}.gif`, width: 200, height: 150},
			mp4: {url: `https://static.klipy.com/ii/a/${size}.mp4`},
		});
		const page = parseKlipy({
			result: true,
			data: {
				data: [
					{id: 7, title: "wave", type: "gif", file: {sm: gif("sm"), md: gif("md")}},
					{id: 8, type: "ad", file: {sm: gif("sm"), md: gif("md")}},
					{id: 9, type: "gif", file: {}},
				],
				current_page: 2,
				per_page: 30,
				has_next: true,
			},
		});

		expect(page.items).to.deep.equal([
			{
				id: "7",
				title: "wave",
				preview: {
					url: "https://static.klipy.com/ii/a/sm.gif",
					width: 200,
					height: 150,
					mp4: "https://static.klipy.com/ii/a/sm.mp4",
				},
				url: "https://static.klipy.com/ii/a/md.gif",
			},
		]);
		expect(page.next).to.equal("3");
		expect(parseKlipy({data: {data: [], has_next: false}}).next).to.equal(null);
	});

	it("reads Tenor stickers from the transparent versions", function () {
		const page = parseTenor(
			{
				results: [
					{
						id: "s",
						media: [
							{
								tinygif: {
									url: "https://media.tenor.com/a/plain-small.gif",
									dims: [1, 1],
								},
								gif: {url: "https://media.tenor.com/a/plain.gif"},
								tinygif_transparent: {
									url: "https://media.tenor.com/a/clear-small.gif",
									dims: [220, 200],
								},
								gif_transparent: {url: "https://media.tenor.com/a/clear.gif"},
							},
						],
					},
				],
			},
			"stickers"
		);

		expect(page.items[0].preview.url).to.equal("https://media.tenor.com/a/clear-small.gif");
		expect(page.items[0].url).to.equal("https://media.tenor.com/a/clear.gif");
	});

	it("takes stickers from the user's provider if it has them, else another offered one", function () {
		expect(stickerProviderFor(["giphy", "tenor", "klipy"], "klipy")).to.equal("klipy");
		expect(stickerProviderFor(["giphy", "tenor", "klipy"], "tenor")).to.equal("tenor");
		expect(stickerProviderFor(["tenor", "giphy"], "klipy")).to.equal("giphy");
		expect(stickerProviderFor(["giphy"], "giphy")).to.equal("giphy");
		expect(stickerProviderFor(["tenor"], null)).to.equal("tenor");
		expect(stickerProviderFor([], null)).to.equal(null);
	});

	it("offers every provider with a key, the configured one first", function () {
		const saved = Config.values.gifs;

		try {
			Config.values.gifs = {
				...saved,
				enable: true,
				provider: "tenor",
				giphyKey: "g",
				tenorKey: "t",
				klipyKey: "",
			};
			expect(gifProviders()).to.deep.equal(["tenor", "giphy"]);
			expect(gifProvider()).to.equal("tenor");
			expect(gifProvider("giphy")).to.equal("giphy");
			expect(gifProvider("klipy")).to.equal("tenor");
			expect(gifImageHosts())
				.to.include("https://media.tenor.com")
				.and.include("https://*.giphy.com");

			Config.values.gifs = {
				...saved,
				enable: true,
				provider: "tenor",
				giphyKey: "g",
				tenorKey: "",
				klipyKey: "",
			};
			expect(gifProviders()).to.deep.equal(["giphy"]);
			expect(gifProvider("tenor")).to.equal("giphy");

			Config.values.gifs = {...saved, enable: true, provider: "klipy"};
			expect(gifProviders()[0]).to.equal("klipy");
			expect(gifImageHosts()).to.include("https://static.klipy.com");
			expect(isGifMediaUrl("https://static.klipy.com/ii/a.gif")).to.equal(true);

			Config.values.gifs = {...saved, enable: false};
			expect(gifProviders()).to.deep.equal([]);
			expect(gifProvider()).to.equal(null);
			expect(gifImageHosts()).to.deep.equal([]);
		} finally {
			Config.values.gifs = saved;
		}
	});

	it("rate limits searches per user", function () {
		const now = 1_000_000;

		for (let i = 0; i < gifLimits.searchesPerMinute; i++) {
			expect(allowGifSearch("alice", now)).to.equal(true);
		}

		expect(allowGifSearch("alice", now)).to.equal(false);
		expect(allowGifSearch("bob", now)).to.equal(true);
		expect(allowGifSearch("alice", now + 61000)).to.equal(true);
	});
});

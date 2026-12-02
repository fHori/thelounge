import {expect} from "vitest";
import Config from "../../../server/config.js";
import {
	embedAllowed,
	getEmbed,
	getOEmbedUrl,
	getThumbnailUrl,
	getVideoId,
	isYouTubeLink,
	parseOEmbed,
} from "../../../server/plugins/irc-events/youtube.js";

describe("YouTube links", function () {
	const id = "dQw4w9WgXcQ";

	it("finds the video id in every video link form", function () {
		for (const link of [
			`https://www.youtube.com/watch?v=${id}`,
			`https://youtube.com/watch?v=${id}`,
			`http://www.youtube.com/watch?v=${id}`,
			`https://m.youtube.com/watch?v=${id}`,
			`https://music.youtube.com/watch?v=${id}&list=RDAMVM${id}`,
			`https://www.youtube.com/watch?feature=share&v=${id}&t=42s`,
			`https://WWW.YouTube.com/watch?v=${id}`,
			`https://youtu.be/${id}`,
			`https://youtu.be/${id}?si=abcdef&t=10`,
			`https://www.youtube.com/shorts/${id}`,
			`https://youtube.com/shorts/${id}?feature=share`,
			`https://m.youtube.com/shorts/${id}`,
			`https://www.youtube.com/live/${id}`,
			`https://www.youtube.com/embed/${id}`,
			`https://www.youtube-nocookie.com/embed/${id}`,
		]) {
			expect(getVideoId(link), link).to.equal(id);
		}
	});

	it("keeps - and _ in video ids", function () {
		expect(getVideoId("https://youtu.be/a-b_c-d_e-f")).to.equal("a-b_c-d_e-f");
	});

	it("ignores links that are not a single video", function () {
		for (const link of [
			"https://www.youtube.com/",
			"https://www.youtube.com/watch",
			"https://www.youtube.com/watch?list=PL1234567890",
			"https://www.youtube.com/@RickAstleyYT",
			"https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw",
			"https://www.youtube.com/playlist?list=PL1234567890",
			`https://www.youtube.com/shorts/`,
			`https://www.youtube.com/watch?v=${id}x`,
			`https://www.youtube.com/watch?v=short`,
			`https://www.youtube.com/watch?v=bad%2Fid%3F0`,
			`https://youtu.be/`,
			`https://notyoutube.com/watch?v=${id}`,
			`https://youtube.com.example.com/watch?v=${id}`,
			`https://example.com/watch?v=${id}`,
			`https://example.com/shorts/${id}`,
			`ftp://youtu.be/${id}`,
			"not a url",
		]) {
			expect(getVideoId(link), link).to.equal(null);
		}
	});

	it("knows which links are on YouTube", function () {
		expect(isYouTubeLink("https://www.youtube.com/@RickAstleyYT")).to.equal(true);
		expect(isYouTubeLink(`https://youtu.be/${id}`)).to.equal(true);
		expect(isYouTubeLink("https://m.youtube.com/")).to.equal(true);
		expect(isYouTubeLink("https://youtube.com.example.com/")).to.equal(false);
		expect(isYouTubeLink("https://example.com/youtube.com")).to.equal(false);
		expect(isYouTubeLink("not a url")).to.equal(false);
	});

	it("builds the oEmbed and thumbnail urls", function () {
		expect(getOEmbedUrl(id)).to.equal(
			`https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D${id}`
		);
		expect(getThumbnailUrl(id)).to.equal(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
	});

	it("builds the player url, vertical for shorts", function () {
		const url = `https://www.youtube-nocookie.com/embed/${id}`;

		expect(getEmbed(id, `https://youtu.be/${id}`)).to.deep.equal({url, vertical: false});
		expect(getEmbed(id, `https://www.youtube.com/shorts/${id}`)).to.deep.equal({
			url,
			vertical: true,
		});
	});

	it("allows the player only while media previews are on", function () {
		const {prefetch, youtubeEmbed, disableMediaPreview} = Config.values;

		try {
			Object.assign(Config.values, {
				prefetch: true,
				youtubeEmbed: true,
				disableMediaPreview: false,
			});
			expect(embedAllowed()).to.equal(true);

			Config.values.youtubeEmbed = false;
			expect(embedAllowed()).to.equal(false);

			Config.values.youtubeEmbed = true;
			Config.values.disableMediaPreview = true;
			expect(embedAllowed()).to.equal(false);

			Config.values.disableMediaPreview = false;
			Config.values.prefetch = false;
			expect(embedAllowed()).to.equal(false);
		} finally {
			Object.assign(Config.values, {prefetch, youtubeEmbed, disableMediaPreview});
		}
	});

	it("reads an oEmbed reply", function () {
		const data = Buffer.from(
			JSON.stringify({
				title: "A video",
				author_name: "A channel",
				thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
			})
		);

		expect(parseOEmbed("application/json", data)).to.deep.equal({
			title: "A video",
			author: "A channel",
			thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
		});
	});

	it("rejects replies that are not a video's oEmbed", function () {
		expect(parseOEmbed("text/html", Buffer.from("Not Found"))).to.equal(null);
		expect(parseOEmbed("application/json", Buffer.from("{truncated"))).to.equal(null);
		expect(parseOEmbed("application/json", Buffer.from("null"))).to.equal(null);
		expect(parseOEmbed("application/json", Buffer.from('{"title":""}'))).to.equal(null);
		expect(parseOEmbed("application/json", Buffer.from('{"title":5}'))).to.equal(null);
	});

	it("tolerates a reply without author or thumbnail", function () {
		expect(parseOEmbed("application/json", Buffer.from('{"title":"T"}'))).to.deep.equal({
			title: "T",
			author: "",
			thumbnail: "",
		});
	});
});

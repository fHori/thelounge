import {expect} from "chai";
import {
	channelCategoryLimits,
	isValidChannelCategories,
	parseChannelCategories,
	serializeChannelCategories,
} from "../../shared/channelCategories.js";

const net = "8f6a3f4e-0000-4000-8000-000000000000";

describe("channel categories setting", function () {
	it("round-trips what the client saves", function () {
		const saved = serializeChannelCategories({
			[net]: [{id: "a", name: "Trackers", channels: ["#one", "#two", "#one"]}],
			other: [],
		});

		expect(isValidChannelCategories(saved)).to.equal(true);
		expect(parseChannelCategories(saved)).to.deep.equal({
			[net]: [{id: "a", name: "Trackers", channels: ["#one", "#two"]}],
		});
		expect(serializeChannelCategories({})).to.equal("");
		expect(isValidChannelCategories("")).to.equal(true);
	});

	it("rejects malformed or oversized values", function () {
		const tooMany = Array.from({length: channelCategoryLimits.perNetwork + 1}, (_, i) => ({
			id: String(i),
			name: "x",
			channels: [],
		}));

		for (const value of [
			undefined,
			42,
			"not json",
			"[]",
			JSON.stringify({[net]: {id: "a"}}),
			JSON.stringify({[net]: [{id: "", name: "x", channels: []}]}),
			JSON.stringify({[net]: [{id: "a", name: "x", channels: [1]}]}),
			JSON.stringify({
				[net]: [{id: "a", name: "x".repeat(channelCategoryLimits.name + 1), channels: []}],
			}),
			JSON.stringify({[net]: tooMany}),
			"x".repeat(channelCategoryLimits.total + 1),
		]) {
			expect(isValidChannelCategories(value), String(value).slice(0, 40)).to.equal(false);
		}
	});

	it("parses broken saved data leniently", function () {
		expect(parseChannelCategories("nope")).to.deep.equal({});
		expect(
			parseChannelCategories(
				JSON.stringify({
					[net]: [{id: "a", name: "A", channels: ["#a", 3]}, {name: "no id"}],
					bad: "x",
				})
			)
		).to.deep.equal({[net]: [{id: "a", name: "A", channels: ["#a"]}]});
	});
});

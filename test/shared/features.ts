import {expect} from "chai";
import {featureEnabled, features, parseFeatureValues} from "../../shared/features.js";

describe("optional features", function () {
	it("keeps only known features with boolean values", function () {
		expect(
			parseFeatureValues('{"quickSwitcher": true, "nope": true, "discover": "yes"}')
		).to.deep.equal({quickSwitcher: true});
		expect(parseFeatureValues("{broken")).to.deep.equal({});
		expect(parseFeatureValues("")).to.deep.equal({});
		expect(parseFeatureValues({discover: false})).to.deep.equal({discover: false});
	});

	it("the user's choice wins over the theme's default, which wins over the built-in one", function () {
		expect(featureEnabled("quickSwitcher", {}, {})).to.equal(features.quickSwitcher.default);
		expect(featureEnabled("quickSwitcher", {}, {quickSwitcher: true})).to.equal(true);
		expect(
			featureEnabled("quickSwitcher", {quickSwitcher: false}, {quickSwitcher: true})
		).to.equal(false);
		expect(featureEnabled("discover", {}, {discover: true})).to.equal(true);
	});

	it("a feature with its own setting: setting on, else the user's choice, else the theme's", function () {
		// Setting off by default: the theme's default counts
		expect(featureEnabled("discover", {}, {discover: true}, false)).to.equal(true);
		expect(featureEnabled("discover", {}, {}, false)).to.equal(false);
		// Setting on (user turned it on before themes had a say)
		expect(featureEnabled("discover", {}, {}, true)).to.equal(true);
		// The user flipped the switch: their choice wins over the theme
		expect(featureEnabled("discover", {discover: false}, {discover: true}, false)).to.equal(
			false
		);
		expect(featureEnabled("discover", {discover: true}, {}, true)).to.equal(true);
		expect(features.discover.setting).to.equal("discoverChannels");
	});
});

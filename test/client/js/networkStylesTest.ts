import {expect} from "vitest";
import {
	applyNetworkStyles,
	parseNetworkStyles,
	serializeNetworkStyles,
	stylesFor,
} from "../../../client/js/networkStyles";

describe("Network stylesheets", function () {
	beforeEach(function () {
		document.head.innerHTML = '<style id="user-specified-css"></style>';
		delete document.documentElement.dataset.network;
		delete document.documentElement.dataset.networkId;
	});

	it("keeps only entries with CSS", function () {
		const parsed = parseNetworkStyles(
			JSON.stringify({
				a: {css: "body{}", replace: true},
				b: {css: "  "},
				c: {css: 1},
				d: "body{}",
				e: {css: "p{}", replace: "yes"},
			})
		);
		expect(parsed).toEqual({a: {css: "body{}", replace: true}, e: {css: "p{}"}});
		expect(parseNetworkStyles("not json")).toEqual({});
		expect(parseNetworkStyles("[1]")).toEqual({});
		expect(parseNetworkStyles("")).toEqual({});
		expect(parseNetworkStyles(null)).toEqual({});
	});

	it("drops empty entries when saving", function () {
		expect(serializeNetworkStyles({a: {css: ""}, b: {css: "p{}", replace: false}})).toBe(
			'{"b":{"css":"p{}"}}'
		);
		expect(serializeNetworkStyles({a: {css: " "}})).toBe("");
	});

	it("adds to or replaces the main stylesheet", function () {
		const styles = {add: {css: "a{}"}, swap: {css: "b{}", replace: true}};
		expect(stylesFor("main{}", styles, undefined)).toEqual({user: "main{}", network: ""});
		expect(stylesFor("main{}", styles, "other")).toEqual({user: "main{}", network: ""});
		expect(stylesFor("main{}", styles, "add")).toEqual({user: "main{}", network: "a{}"});
		expect(stylesFor("main{}", styles, "swap")).toEqual({user: "", network: "b{}"});
	});

	it("swaps the stylesheets and data-network as the network changes", function () {
		const setting = JSON.stringify({u1: {css: ".a{}"}, u2: {css: ".b{}", replace: true}});
		const root = document.documentElement;
		const user = () => document.getElementById("user-specified-css")?.textContent;
		const network = () => document.getElementById("network-specified-css")?.textContent;

		applyNetworkStyles("main{}", setting, {uuid: "u1", name: "Tracker"});
		expect(root.dataset.network).toBe("Tracker");
		expect(root.dataset.networkId).toBe("u1");
		expect(user()).toBe("main{}");
		expect(network()).toBe(".a{}");
		// Comes after the main stylesheet so it wins
		expect(document.getElementById("user-specified-css")?.nextElementSibling?.id).toBe(
			"network-specified-css"
		);

		applyNetworkStyles("main{}", setting, {uuid: "u2", name: "Libera"});
		expect(root.dataset.network).toBe("Libera");
		expect(user()).toBe("");
		expect(network()).toBe(".b{}");

		applyNetworkStyles("main{}", setting, undefined);
		expect(root.dataset.network).toBeUndefined();
		expect(root.dataset.networkId).toBeUndefined();
		expect(user()).toBe("main{}");
		expect(network()).toBe("");
	});

	it("keeps CSS as text, never markup", function () {
		const css = "</style><img src=x onerror=alert(1)>";
		applyNetworkStyles("", JSON.stringify({u: {css}}), {uuid: "u", name: "n"});
		expect(document.getElementById("network-specified-css")?.textContent).toBe(css);
		expect(document.querySelector("img")).toBeNull();
	});
});

import {expect} from "vitest";
import {
	applyNetworkStyles,
	parseNetworkStyles,
	reloadImports,
	serializeNetworkStyles,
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

	const networkStyle = (uuid: string) =>
		document.querySelector<HTMLStyleElement>(`style[data-network-css="${uuid}"]`)!;
	const shown = () =>
		[...document.querySelectorAll("style")]
			.filter((element) => element.media !== "not all")
			.map((element) => element.textContent);

	it("switches stylesheets and data-network without touching their text", function () {
		const setting = JSON.stringify({u1: {css: ".a{}"}, u2: {css: ".b{}", replace: true}});
		const root = document.documentElement;

		applyNetworkStyles("main{}", setting, undefined);
		expect(root.dataset.network).toBeUndefined();
		expect(shown()).toEqual(["main{}"]);
		const elements = [...document.querySelectorAll("style")];

		applyNetworkStyles("main{}", setting, {uuid: "u1", name: "Tracker"});
		expect(root.dataset.network).toBe("Tracker");
		expect(root.dataset.networkId).toBe("u1");
		// After the main stylesheet, so it wins
		expect(shown()).toEqual(["main{}", ".a{}"]);

		applyNetworkStyles("main{}", setting, {uuid: "u2", name: "Libera"});
		expect(shown()).toEqual([".b{}"]);
		expect([...document.querySelectorAll("style")]).toEqual(elements);
	});

	it("swaps in reloaded imports off screen, and keeps the old on failure", async function () {
		const setting = JSON.stringify({u: {css: '@import "https://css.example/a.css";'}});

		const reload = async (event: string) => {
			const done = reloadImports();
			const copy = networkStyle("u").previousElementSibling!;
			copy.dispatchEvent(new Event(event));
			await done;
			return copy;
		};

		applyNetworkStyles("", setting, {uuid: "u", name: "n"});
		const old = networkStyle("u");
		await reload("error");
		const fresh = await reload("load");
		expect(networkStyle("u")).toBe(old);

		applyNetworkStyles("", setting, undefined);
		expect(networkStyle("u")).toBe(fresh);
		expect(document.querySelectorAll("style")).toHaveLength(2);
	});

	it("keeps CSS as text, never markup", function () {
		const css = "</style><img src=x onerror=alert(1)>";
		applyNetworkStyles("", JSON.stringify({u: {css}}), {uuid: "u", name: "n"});
		expect(networkStyle("u").textContent).toBe(css);
		expect(document.querySelector("img")).toBeNull();
	});
});

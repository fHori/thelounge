import {expect} from "vitest";
import {
	applyNetworkStyles,
	parseNetworkStyles,
	reloadImports,
	serializeNetworkStyles,
	useLoadedCopies,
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

	const userStyle = () => document.getElementById("user-specified-css") as HTMLStyleElement;
	const networkStyle = (uuid: string) =>
		document.querySelector<HTMLStyleElement>(`style[data-network-css="${uuid}"]`)!;
	const shown = () =>
		[...document.querySelectorAll("style")]
			.filter((element) => element.media !== "not all")
			.map((element) => element.textContent);

	it("switches stylesheets and data-network as the network changes", function () {
		const setting = JSON.stringify({u1: {css: ".a{}"}, u2: {css: ".b{}", replace: true}});
		const root = document.documentElement;

		// Every network's stylesheet is there from the start, switched off
		applyNetworkStyles("main{}", setting, undefined);
		expect(root.dataset.network).toBeUndefined();
		expect(shown()).toEqual(["main{}"]);
		const before = [userStyle(), networkStyle("u1"), networkStyle("u2")];
		expect(before.map((element) => element.textContent)).toEqual(["main{}", ".a{}", ".b{}"]);

		applyNetworkStyles("main{}", setting, {uuid: "u1", name: "Tracker"});
		expect(root.dataset.network).toBe("Tracker");
		expect(root.dataset.networkId).toBe("u1");
		// Comes after the main stylesheet so it wins
		expect(shown()).toEqual(["main{}", ".a{}"]);

		applyNetworkStyles("main{}", setting, {uuid: "u2", name: "Libera"});
		expect(root.dataset.network).toBe("Libera");
		expect(shown()).toEqual([".b{}"]);

		applyNetworkStyles("main{}", setting, {uuid: "u3", name: "Other"});
		expect(shown()).toEqual(["main{}"]);

		// The same elements throughout, their text untouched
		expect([userStyle(), networkStyle("u1"), networkStyle("u2")]).toEqual(before);
		expect(userStyle().textContent).toBe("main{}");
	});

	it("applies edits and removes stylesheets that are gone", function () {
		const network = {uuid: "u", name: "n"};
		applyNetworkStyles("", JSON.stringify({u: {css: ".a{}"}}), network);
		applyNetworkStyles("", JSON.stringify({u: {css: ".b{}"}}), network);
		expect(networkStyle("u").textContent).toBe(".b{}");
		applyNetworkStyles("", "", network);
		expect(networkStyle("u")).toBeNull();
	});

	describe("reloading imports", function () {
		const css = '@import "https://css.example/a.css";';
		const setting = JSON.stringify({u: {css}, plain: {css: "a{}"}});
		const network = {uuid: "u", name: "n"};
		const copy = () =>
			document.querySelector<HTMLStyleElement>("style:not([id]):not([data-network-css])")!;

		it("swaps a hidden network's stylesheet once loaded", async function () {
			applyNetworkStyles("", setting, undefined);
			const old = networkStyle("u");
			const done = reloadImports();
			expect(document.querySelectorAll("style")).toHaveLength(4);
			const fresh = copy();
			expect(networkStyle("u")).toBe(old);
			fresh.dispatchEvent(new Event("load"));
			expect(await done).toBe(true);
			expect(networkStyle("u")).toBe(fresh);
			expect(fresh.media).toBe("not all");
			expect(old.isConnected).toBe(false);
		});

		it("waits until the network on screen is left", async function () {
			applyNetworkStyles("", setting, network);
			const old = networkStyle("u");
			const done = reloadImports();
			const fresh = copy();
			fresh.dispatchEvent(new Event("load"));
			await done;
			useLoadedCopies();
			expect(networkStyle("u")).toBe(old);
			expect(shown()).toEqual(["", css]);

			applyNetworkStyles("", setting, undefined);
			expect(networkStyle("u")).toBe(fresh);
		});

		it("swaps straight away when asked to", async function () {
			applyNetworkStyles("", setting, network);
			const done = reloadImports(true);
			const fresh = copy();
			fresh.dispatchEvent(new Event("load"));
			await done;
			expect(networkStyle("u")).toBe(fresh);
			expect(fresh.media).toBe("");
		});

		it("keeps the old one when the new one fails or was edited meanwhile", async function () {
			applyNetworkStyles("", setting, network);
			const old = networkStyle("u");
			let done = reloadImports(true);
			copy().dispatchEvent(new Event("error"));
			expect(await done).toBe(false);
			expect(networkStyle("u")).toBe(old);
			expect(copy()).toBeNull();

			done = reloadImports(true);
			applyNetworkStyles("", JSON.stringify({u: {css: ".b{}"}}), network);
			expect(await done).toBe(true);
			expect(copy()).toBeNull();
			expect(networkStyle("u").textContent).toBe(".b{}");
		});
	});

	it("keeps CSS as text, never markup", function () {
		const css = "</style><img src=x onerror=alert(1)>";
		applyNetworkStyles("", JSON.stringify({u: {css}}), {uuid: "u", name: "n"});
		expect(networkStyle("u").textContent).toBe(css);
		expect(document.querySelector("img")).toBeNull();
	});
});

// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

import {store} from "../../../client/js/store.js";
import {reducedMotion} from "../../../client/js/accessibility";

describe("Accessibility settings", function () {
	const root = document.documentElement;
	const set = (name: string, value: unknown) =>
		store.dispatch("settings/update", {name, value, sync: false});

	beforeEach(async function () {
		window.matchMedia = vi.fn(() => ({matches: false})) as never;
		await set("messageSize", 100);
		await set("saturation", 100);
		await set("linkUnderline", "theme");
		await set("reduceMotion", "device");
	});

	it("leaves the page alone by default", function () {
		expect(root.hasAttribute("data-links")).toBe(false);
		expect(root.hasAttribute("data-saturation")).toBe(false);
		expect(root.hasAttribute("data-reduce-motion")).toBe(false);
		expect(root.style.getPropertyValue("--message-zoom")).toBe("");
		expect(root.style.getPropertyValue("--saturation")).toBe("");
	});

	it("sets the message size and saturation", async function () {
		await set("messageSize", 120);
		await set("saturation", 40);
		expect(root.style.getPropertyValue("--message-zoom")).toBe("1.2");
		expect(root.style.getPropertyValue("--saturation")).toBe("0.4");
		expect(root.hasAttribute("data-saturation")).toBe(true);
	});

	it("keeps bad values in range", async function () {
		await set("messageSize", 9000);
		await set("saturation", "nonsense");
		expect(root.style.getPropertyValue("--message-zoom")).toBe("1.5");
		expect(root.hasAttribute("data-saturation")).toBe(false);
	});

	it("underlines links as asked", async function () {
		await set("linkUnderline", "always");
		expect(root.dataset.links).toBe("always");
		await set("linkUnderline", "hover");
		expect(root.dataset.links).toBe("hover");
		await set("linkUnderline", "nonsense");
		expect(root.hasAttribute("data-links")).toBe(false);
	});

	it("reduces motion when asked or when the device does", async function () {
		expect(reducedMotion()).toBe(false);
		await set("reduceMotion", "on");
		expect(root.hasAttribute("data-reduce-motion")).toBe(true);
		expect(reducedMotion()).toBe(true);
		await set("reduceMotion", "device");
		window.matchMedia = vi.fn(() => ({matches: true})) as never;
		expect(reducedMotion()).toBe(true);
	});
});

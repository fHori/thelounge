// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

import {mount} from "@vue/test-utils";
import TypingIndicator from "../../../client/components/TypingIndicator.vue";
import type {ClientChan} from "../../../client/js/types";
import {store, key} from "../../../client/js/store.js";

function text(typingNicks: string[]) {
	const wrapper = mount(TypingIndicator, {
		props: {channel: {typingNicks} as unknown as ClientChan},
		global: {plugins: [[store, key]]},
	});

	return {
		text: wrapper.text().replace(/\s+/g, " ").trim(),
		bold: wrapper.findAll("strong").map((s) => s.text()),
	};
}

describe("TypingIndicator", function () {
	it("is empty when nobody types", function () {
		expect(text([]).text).toBe("");
	});

	it("names up to three people", function () {
		expect(text(["alice"])).toEqual({text: "alice is typing...", bold: ["alice"]});
		expect(text(["alice", "bob"]).text).toBe("alice and bob are typing...");
		expect(text(["alice", "bob", "carol"])).toEqual({
			text: "alice, bob and carol are typing...",
			bold: ["alice", "bob", "carol"],
		});
	});

	it("says several people from four on", function () {
		expect(text(["a", "b", "c", "d", "e"])).toEqual({
			text: "Several people are typing...",
			bold: [],
		});
	});
});

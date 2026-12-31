import {afterEach, describe, expect, it, vi} from "vitest";
import {nextTick} from "vue";
import {profileRefreshHooks, runProfileRefresh} from "../../../client/js/profileRefreshHooks";

describe("the profile.refresh hook", function () {
	const net = {uuid: "n", channels: [], status: {}, serverOptions: {}} as never;
	const channel = {id: 2, name: "bob", type: "query", messages: [], users: []} as never;

	afterEach(function () {
		profileRefreshHooks.length = 0;
		vi.useRealTimers();
	});

	it("waits for packages, but not forever, and gets past one that throws", async function () {
		vi.useFakeTimers();
		vi.spyOn(console, "error").mockImplementation(() => {});
		const nicks: string[] = [];
		profileRefreshHooks.push(
			{
				theme: "a",
				id: 1,
				fn() {
					throw new Error("no");
				},
			},
			{theme: "b", id: 2, fn: ({nick}) => (nicks.push(nick), new Promise(() => {}))}
		);
		let over = false;
		void runProfileRefresh(net, channel, "bob").then(() => (over = true));
		await nextTick();
		expect(nicks).toEqual(["bob"]);
		expect(over).toBe(false);
		await vi.advanceTimersByTimeAsync(10000);
		expect(over).toBe(true);
	});

	it("tells when a package couldn't", async function () {
		profileRefreshHooks.push({theme: "a", id: 1, fn: () => undefined});
		expect(await runProfileRefresh(net, channel, "bob")).toBe(true);
		profileRefreshHooks.push({theme: "b", id: 2, fn: () => Promise.resolve(false)});
		expect(await runProfileRefresh(net, channel, "bob")).toBe(false);
	});
});

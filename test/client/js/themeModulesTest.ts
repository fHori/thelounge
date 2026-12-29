import {expect, vi} from "vitest";
import eventbus from "../../../client/js/eventbus";
import {store} from "../../../client/js/store";
import {
	apiFor,
	networkPages,
	runNickClick,
	slots,
	onAuthenticatedConnection,
} from "../../../client/js/themeModules";
import {moduleProfileLookup} from "../../../client/js/trackerProfileHooks";

describe("client package modules", function () {
	it("orders slots and exclusive hooks across packages and disposes registrations", function () {
		const later = apiFor("z-theme");
		const earlier = apiFor("a-extension");
		const themeComponent = {};
		const extensionComponent = {};
		const removeTheme = later.slots.register("footer.start", themeComponent);
		const removeExtension = earlier.slots.register("footer.start", extensionComponent);
		const first = vi.fn(() => true);
		const second = vi.fn(() => true);
		const removeSecond = later.hooks.register("nick.click", second);
		const removeFirst = earlier.hooks.register("nick.click", first);
		const opened = vi.fn();
		const removeOpened = later.hooks.register("nick.open", opened);
		const page = earlier.networkPages.register("test", "Test page", extensionComponent);

		try {
			expect(slots.get("footer.start")?.map((entry) => entry.component)).toEqual([
				extensionComponent,
				themeComponent,
			]);
			expect(
				earlier.networkPages.register("test", "Duplicate", themeComponent)
			).toBeUndefined();
			expect(networkPages.filter((entry) => entry.theme === "a-extension")).toHaveLength(1);
			const click = {
				event: new MouseEvent("click"),
				element: document.body,
				nick: "test",
				network: undefined,
				channel: undefined,
			};
			expect(runNickClick(click)).toBe(true);
			expect(first).toHaveBeenCalledOnce();
			// Told about it although another module took the click
			expect(opened).toHaveBeenCalledWith({nick: "test", network: null, channel: null});
			expect(second).not.toHaveBeenCalled();
			removeFirst?.();
			expect(runNickClick(click)).toBe(true);
			expect(second).toHaveBeenCalledOnce();
			removeExtension?.();
			expect(slots.get("footer.start")?.map((entry) => entry.component)).toEqual([
				themeComponent,
			]);
		} finally {
			removeTheme?.();
			removeExtension?.();
			removeFirst?.();
			removeSecond?.();
			removeOpened?.();
			page?.();
		}
	});

	it("opens and closes the recent mentions", function () {
		const toggled = vi.fn();
		eventbus.on("mentions:toggle", toggled);

		try {
			apiFor("a-theme").actions.toggleMentions();
			expect(toggled).toHaveBeenCalledOnce();
		} finally {
			eventbus.off("mentions:toggle", toggled);
		}
	});

	it("runs a late init listener once per connection until unsubscribed", async function () {
		store.commit("isConnected", true);
		const listener = vi.fn();
		const unsubscribe = onAuthenticatedConnection(listener);

		try {
			await Promise.resolve();
			expect(listener).toHaveBeenCalledTimes(1);

			store.commit("isConnected", false);
			store.commit("isConnected", true);
			await Promise.resolve();
			expect(listener).toHaveBeenCalledTimes(2);

			unsubscribe();
			store.commit("isConnected", false);
			store.commit("isConnected", true);
			await Promise.resolve();
			expect(listener).toHaveBeenCalledTimes(2);
		} finally {
			unsubscribe();
			store.commit("isConnected", false);
		}
	});

	it("offers the first tracker.profile lookup and skips hooks that throw", function () {
		const later = apiFor("z-lookup");
		const earlier = apiFor("a-lookup");
		const lookup = () => Promise.resolve("https://tracker.example/user/1");
		const query = {network: {} as never, channel: {} as never, nick: "bob"};
		const removeLater = later.hooks.register("tracker.profile", () => lookup);
		const removeBroken = earlier.hooks.register("tracker.profile", () => {
			throw new Error("broken");
		});
		const removeNone = earlier.hooks.register("tracker.profile", () => undefined);
		const error = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			expect(moduleProfileLookup(query)).toBe(lookup);
			expect(error).toHaveBeenCalledOnce();
			removeLater?.();
			expect(moduleProfileLookup(query)).toBe(null);
		} finally {
			removeBroken?.();
			removeNone?.();
			error.mockRestore();
		}
	});
});

import {expect, vi} from "vitest";
import {store} from "../../../../client/js/store";
import {apiFor} from "../../../../client/js/themeModules";
import {
	hasTrackerProfile,
	openTrackerProfile,
} from "../../../../client/js/helpers/openTrackerProfile";
import {ChanType} from "../../../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../../../../client/js/types";
import type {ThemeTrackerProfileQuery} from "../../../../client/js/trackerProfileHooks";

const network = {
	uuid: "n1",
	trackers: [
		{id: "SP", name: "Seedpool", profileUrl: "https://seedpool.org/users/{nick}"},
		{id: "DC", name: "DigitalCore", channels: ["#dc"]},
	],
} as unknown as ClientNetwork;
const inChannel = (name: string) =>
	({id: 1, type: ChanType.CHANNEL, name}) as unknown as ClientChan;
const plain = {...network, trackers: [network.trackers![1]]} as ClientNetwork;

describe("tracker profiles found by a module", function () {
	let remove: (() => void) | undefined;
	let openTab: {mock: unknown};
	let lookup: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
	let tab: {
		opener: unknown;
		closed: boolean;
		close: ReturnType<typeof vi.fn>;
		location: {replace: ReturnType<typeof vi.fn>};
	};

	beforeEach(function () {
		lookup = vi.fn(() => Promise.resolve<string | null>("https://digitalcore.club/user/9/bob"));
		remove = apiFor("lookup-test").hooks.register(
			"tracker.profile",
			(q: ThemeTrackerProfileQuery) =>
				q.network.trackers?.some((t) => t.id === "DC") && q.channel.name === "#dc"
					? lookup
					: undefined
		);
		tab = {opener: {}, closed: false, close: vi.fn(), location: {replace: vi.fn()}};
		openTab = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
	});

	afterEach(function () {
		remove?.();
		vi.restoreAllMocks();
		store.commit("currentUserVisibleError", null);
	});

	it("offers the profile where a module has a lookup", function () {
		expect(hasTrackerProfile(plain, inChannel("#dc"), "bob")).toBe(true);
		expect(hasTrackerProfile(plain, inChannel("#other"), "bob")).toBe(false);
	});

	it("keeps core's own link first", function () {
		openTrackerProfile(network, inChannel("#dc"), "bob");
		expect(lookup).not.toHaveBeenCalled();
	});

	it("opens the tab on the click and sends it to what the lookup found", async function () {
		openTrackerProfile(plain, inChannel("#dc"), "bob");

		expect(openTab).toHaveBeenCalledWith("about:blank", "_blank");
		expect(tab.opener).toBe(null);
		await vi.waitFor(() =>
			expect(tab.location.replace).toHaveBeenCalledWith("https://digitalcore.club/user/9/bob")
		);
	});

	it("closes the tab and shows the module's message when the lookup fails", async function () {
		lookup.mockRejectedValueOnce(new Error("Log in to DigitalCore in this browser."));
		openTrackerProfile(plain, inChannel("#dc"), "bob");

		await vi.waitFor(() =>
			expect(store.state.currentUserVisibleError).toBe(
				"Log in to DigitalCore in this browser."
			)
		);
		expect(tab.close).toHaveBeenCalled();
	});

	it("opens only https addresses", async function () {
		lookup.mockResolvedValueOnce("javascript:alert(1)");
		openTrackerProfile(plain, inChannel("#dc"), "bob");

		await vi.waitFor(() =>
			expect(store.state.currentUserVisibleError).toBe(
				"Could not find a tracker profile for bob."
			)
		);
		expect(tab.location.replace).not.toHaveBeenCalled();
	});
});

import {expect} from "chai";
import {flushPromises, mount} from "@vue/test-utils";
import {reactive} from "vue";
import {vi} from "vitest";
import ProfileCard from "../../../client/components/ProfileCard.vue";
import {avatarColor} from "../../../client/js/helpers/avatarColor";
import {clearAvatars, setAvatarLookup, setAvatars} from "../../../client/js/avatars";
import {applyState} from "../../../client/js/metadata";
import {store} from "../../../client/js/store";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";
import type {UserProfile} from "../../../shared/types/profile";

const entry = reactive<{
	loading: boolean;
	profile: UserProfile | null;
	at: number;
	failed?: boolean;
}>({
	loading: true,
	profile: null,
	at: 0,
});

vi.mock("../../../client/js/profiles", () => ({getProfile: () => entry}));
vi.mock("../../../client/js/helpers/avatarColor", () => ({
	avatarColor: vi.fn(() => Promise.resolve(null)),
}));

describe("ProfileCard", function () {
	it("shows what someone set on IRC, also while the rest loads", function () {
		store.state.settings.experimentalMetadata = true;
		entry.loading = true;
		entry.profile = null;
		applyState({
			network: "net",
			casemapping: "rfc1459",
			users: {
				alice: {
					displayName: "Alice B",
					pronouns: "she/her",
					status: "Out for a walk",
					homepage: "https://example.com/users/alice",
				},
			},
			channels: {},
		});

		const wrapper = mount(ProfileCard, {
			props: {
				network: {
					uuid: "net",
					channels: [],
					status: {connected: true},
				} as unknown as ClientNetwork,
				channel: {id: 1, name: "alice"} as unknown as ClientChan,
				nick: "alice",
			},
		});

		try {
			expect(wrapper.find(".profile-nick").text()).to.equal("alice");
			expect(wrapper.find(".profile-display-name").text()).to.equal("Alice B");
			expect(wrapper.find(".profile-pronouns").text()).to.equal("she/her");
			expect(wrapper.find(".profile-custom-status").text()).to.equal("Out for a walk");
			const link = wrapper.find(".profile-section a");
			expect(link.text()).to.equal("example.com/users/alice");
			expect(link.attributes("href")).to.equal("https://example.com/users/alice");
			expect(link.attributes("rel")).to.equal("noopener noreferrer");
		} finally {
			wrapper.unmount();
			store.state.settings.experimentalMetadata = false;
		}
	});

	it("shows one placeholder on the first lookup, and the button's label on a refresh", async function () {
		const wrapper = mount(ProfileCard, {
			props: {
				network: {
					uuid: "net",
					channels: [],
					status: {connected: true},
				} as unknown as ClientNetwork,
				channel: {id: 1, name: "alice"} as unknown as ClientChan,
				nick: "alice",
			},
		});

		expect(wrapper.findAll("[role=status]")).to.have.length(1);
		expect(wrapper.find(".profile-refresh").exists()).to.equal(false);
		expect(wrapper.text()).to.equal("alice");

		entry.loading = false;
		entry.profile = {realName: "Alice"} as UserProfile;
		await wrapper.vm.$nextTick();
		expect(wrapper.find("[role=status]").exists()).to.equal(false);
		expect(wrapper.find(".profile-refresh").text()).to.equal("Refresh");

		entry.loading = true;
		await wrapper.vm.$nextTick();
		expect(wrapper.find("[role=status]").exists()).to.equal(false);
		expect(wrapper.text()).to.include("Alice");
		expect(wrapper.find(".profile-refresh").text()).to.equal("Refreshing…");

		entry.loading = false;
		entry.profile = null;
		await wrapper.vm.$nextTick();
		expect(wrapper.text()).to.include("Not online right now.");
		expect(wrapper.find(".profile-refresh").text()).to.equal("Refresh");
		wrapper.unmount();
	});

	it("shows a refresh for a moment and how it went, even when the answer comes at once", async function () {
		vi.useFakeTimers();

		try {
			entry.loading = false;
			entry.failed = false;
			entry.profile = {realName: "Alice"} as UserProfile;
			const wrapper = mount(ProfileCard, {
				props: {
					network: {
						uuid: "net",
						channels: [],
						status: {connected: true},
					} as unknown as ClientNetwork,
					channel: {id: 1, name: "alice"} as unknown as ClientChan,
					nick: "alice",
				},
			});
			const button = () => wrapper.find(".profile-refresh");
			const state = () => [button().attributes("data-refresh"), button().text()];

			expect(state()).to.deep.equal(["idle", "Refresh"]);
			await button().trigger("click");
			expect(state()).to.deep.equal(["busy", "Refreshing…"]);
			expect(button().attributes("disabled")).to.not.equal(undefined);
			await vi.advanceTimersByTimeAsync(599);
			expect(state()[0]).to.equal("busy");
			await vi.advanceTimersByTimeAsync(1);
			expect(state()).to.deep.equal(["done", "Updated"]);
			expect(button().attributes("disabled")).to.equal(undefined);
			await vi.advanceTimersByTimeAsync(2000);
			expect(state()[0]).to.equal("idle");

			// Still waiting after the shortest time, then no answer
			await button().trigger("click");
			entry.loading = true;
			await vi.advanceTimersByTimeAsync(3000);
			expect(state()[0]).to.equal("busy");
			entry.loading = false;
			entry.failed = true;
			await vi.advanceTimersByTimeAsync(0);
			expect(state()).to.deep.equal(["failed", "Couldn't refresh"]);

			// Someone else's card starts fresh
			await wrapper.setProps({nick: "bob"});
			expect(state()[0]).to.equal("idle");
			wrapper.unmount();
		} finally {
			vi.useRealTimers();
			entry.failed = undefined;
		}
	});

	it("tells themes the person's status once it's known", async function () {
		const network = reactive({uuid: "net", channels: [], status: {connected: true}});
		entry.loading = true;
		entry.profile = null;
		const wrapper = mount(ProfileCard, {
			props: {
				network: network as unknown as ClientNetwork,
				channel: {id: 1, name: "alice"} as unknown as ClientChan,
				nick: "alice",
			},
		});

		const status = async () => {
			await wrapper.vm.$nextTick();
			return wrapper.attributes("data-status");
		};

		expect(await status()).to.equal(undefined);

		entry.loading = false;
		entry.profile = {realName: "Alice"} as UserProfile;
		expect(await status()).to.equal("online");

		entry.profile = {realName: "Alice", away: "Lunch"} as UserProfile;
		expect(await status()).to.equal("away");

		entry.profile = null;
		expect(await status()).to.equal("offline");

		network.status.connected = false;
		expect(await status()).to.equal(undefined);
		wrapper.unmount();
	});

	it("tells themes a picture is loading, and never keeps the last person's colour", async function () {
		const colors = new Map<string, (color: string | null) => void>();
		vi.mocked(avatarColor).mockImplementation(
			(url) => new Promise((resolve) => colors.set(url.split("/").pop()!, resolve))
		);
		setAvatars("pics", [
			{network: "net", nick: "alice", url: "packages/pics/alice.png"},
			{network: "net", nick: "bob", url: "packages/pics/bob.png"},
		]);
		const wrapper = mount(ProfileCard, {
			props: {
				network: {
					uuid: "net",
					channels: [],
					status: {connected: true},
				} as unknown as ClientNetwork,
				channel: {id: 1, name: "#dev"} as unknown as ClientChan,
				nick: "alice",
			},
		});

		const card = async () => {
			await flushPromises();
			return [
				wrapper.attributes("data-picture"),
				(wrapper.element as HTMLElement).style.getPropertyValue("--profile-color"),
			];
		};

		expect(await card()).to.deep.equal(["loading", ""]);
		colors.get("alice.png")!("#112233");
		expect(await card()).to.deep.equal([undefined, "#112233"]);

		await wrapper.setProps({nick: "bob"});
		expect(await card()).to.deep.equal(["loading", ""]);
		colors.get("bob.png")!("#445566");
		expect(await card()).to.deep.equal([undefined, "#445566"]);

		// Nobody knows a picture of them; a package looks
		await wrapper.setProps({nick: "carol"});
		expect(await card()).to.deep.equal([undefined, ""]);
		let found: () => void;
		setAvatarLookup("net", "Carol", new Promise<void>((resolve) => (found = resolve)));
		expect(await card()).to.deep.equal(["loading", ""]);
		found!();
		expect(await card()).to.deep.equal([undefined, ""]);
		wrapper.unmount();
		clearAvatars("pics");
	});

	it("makes Refresh an icon, except on themes with their own profile card", async function () {
		entry.loading = false;
		entry.profile = {realName: "Alice"} as UserProfile;
		store.state.settings.theme = "own-card";
		store.state.serverConfiguration = {
			themes: [{name: "own-card", features: {profilePanel: true}}],
		} as unknown as typeof store.state.serverConfiguration;
		const wrapper = mount(ProfileCard, {
			props: {
				network: {
					uuid: "net",
					channels: [],
					status: {connected: true},
				} as unknown as ClientNetwork,
				channel: {id: 1, name: "alice"} as unknown as ClientChan,
				nick: "alice",
			},
		});
		const button = () => wrapper.find(".profile-refresh");

		expect(wrapper.classes()).to.not.include("profile-card-plain");
		expect(button().classes()).to.include("btn");
		expect(button().attributes("title")).to.equal(undefined);

		store.state.settings.theme = "default";
		await wrapper.vm.$nextTick();
		expect(wrapper.classes()).to.include("profile-card-plain");
		expect(button().classes()).to.deep.equal(["profile-refresh"]);
		expect(button().attributes("title")).to.equal("Refresh");
		expect(button().text()).to.equal("Refresh");

		store.state.serverConfiguration = null;
		wrapper.unmount();
	});
});

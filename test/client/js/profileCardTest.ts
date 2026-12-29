import {expect} from "chai";
import {mount} from "@vue/test-utils";
import {reactive} from "vue";
import {vi} from "vitest";
import ProfileCard from "../../../client/components/ProfileCard.vue";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";
import type {UserProfile} from "../../../shared/types/profile";

const entry = reactive<{loading: boolean; profile: UserProfile | null; at: number}>({
	loading: true,
	profile: null,
	at: 0,
});

vi.mock("../../../client/js/profiles", () => ({getProfile: () => entry}));

describe("ProfileCard", function () {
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
});

// @vitest-environment jsdom
import {expect, vi} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";

const route = vi.hoisted(() => ({name: "UserActionEdit", params: {id: "a"}}));
const push = vi.hoisted(() => vi.fn());

vi.mock("vue-router", () => ({
	useRoute: () => route,
	useRouter: () => ({push}),
}));

import UserActionEdit from "../../../client/components/Windows/UserActionEdit.vue";
import {store, key} from "../../../client/js/store.js";

const action = (id: string, label: string) => ({
	id,
	label,
	networks: [],
	steps: [{kind: "send", to: "", text: "!report {nick}"}],
});

describe("UserActionEdit", function () {
	afterEach(function () {
		store.state.settings.userActions = "";
		push.mockClear();
	});

	it("keeps the edit open, and saves it back, when another device deletes the action", async function () {
		store.state.settings.userActions = JSON.stringify({
			v: 1,
			actions: [action("a", "Report {nick}"), action("b", "Other")],
		});

		const wrapper = mount(UserActionEdit, {
			global: {
				plugins: [[store, key]],
				stubs: {SidebarToggle: true, SettingsCrumbs: true},
			},
			attachTo: document.body,
		});
		await flushPromises();

		await wrapper.find(`#user-action-a-label`).setValue("Report {nick} now");

		// Another device deletes it meanwhile
		store.state.settings.userActions = JSON.stringify({
			v: 1,
			actions: [action("b", "Other")],
		});
		await flushPromises();

		expect(wrapper.find(`#user-action-a-label`).exists()).toBe(true);
		await wrapper.find("form").trigger("submit");

		const saved = JSON.parse(store.state.settings.userActions) as {
			actions: {id: string; label: string}[];
		};
		expect(saved.actions.map((a) => [a.id, a.label])).toEqual([
			["b", "Other"],
			["a", "Report {nick} now"],
		]);
		wrapper.unmount();
	});
});

// @vitest-environment jsdom
import {expect, vi} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import {h, reactive} from "vue";

import NetworkForm from "../../../client/components/NetworkForm.vue";
import {store, key} from "../../../client/js/store.js";
import {apiFor} from "../../../client/js/themeModules.js";

const mountForm = (defaults: Record<string, unknown>) => {
	const handleSubmit = vi.fn();
	const network = reactive(defaults);
	const wrapper = mount(NetworkForm, {
		props: {handleSubmit, defaults: network as any},
		global: {
			plugins: [[store, key]],
			stubs: {SidebarToggle: true, NetworkStyles: true, RouterLink: true},
		},
		attachTo: document.body,
	});

	return {wrapper, handleSubmit, network};
};

describe("NetworkForm", function () {
	const previousConfig = store.state.serverConfiguration;

	beforeEach(function () {
		// jsdom has no scrollTo on elements
		Element.prototype.scrollTo = vi.fn() as any;
		store.state.serverConfiguration = {public: false} as any;
	});

	afterEach(function () {
		store.state.serverConfiguration = previousConfig;
		document.body.innerHTML = "";
	});

	it("keeps typed commands when the marked menu section changes", async function () {
		const {wrapper, handleSubmit} = mountForm({uuid: "a", nick: "me", commands: ["/old"]});
		const commands = wrapper.find<HTMLTextAreaElement>("textarea[name=commands]");
		expect(commands.element.value).toBe("/old");

		await commands.setValue("/old\n/new");
		// Scrolling moves the mark the same way
		await wrapper.find(".network-section-identity").trigger("click");
		expect(wrapper.find(".network-section-identity").classes()).toContain("active");
		expect(commands.element.value).toBe("/old\n/new");

		await wrapper.find("form").trigger("submit");
		expect(handleSubmit.mock.calls[0][0].commands).toBe("/old\n/new");
		wrapper.unmount();
	});

	it("shows the commands the server sends after opening", async function () {
		const {wrapper, network} = mountForm({uuid: "a", nick: "me"});
		const commands = wrapper.find<HTMLTextAreaElement>("textarea[name=commands]");
		expect(commands.element.value).toBe("");

		network.commands = ["/one", "/two"];
		await flushPromises();
		expect(commands.element.value).toBe("/one\n/two");
		wrapper.unmount();
	});

	const typeNicks = async (defaults: Record<string, unknown>, ...nicks: string[]) => {
		const {wrapper, handleSubmit} = mountForm(defaults);

		for (const nick of nicks) {
			await wrapper.find("input[name=nick]").setValue(nick);
		}

		await wrapper.find("form").trigger("submit");
		wrapper.unmount();
		return handleSubmit.mock.calls[0][0] as {nick: string; username: string};
	};

	it("fills the username from the nick on a new network", async function () {
		const saved = await typeNicks({nick: "guest12", username: "thelounge"}, "h", "hori");
		expect(saved).toMatchObject({nick: "hori", username: "hori"});
	});

	it("keeps a username typed on a new network", async function () {
		const {wrapper} = mountForm({nick: "guest12", username: "thelounge"});
		const username = wrapper.find<HTMLInputElement>("input[name=username]");
		await username.setValue("custom");
		await wrapper.find("input[name=nick]").setValue("hori");
		expect(username.element.value).toBe("custom");
		wrapper.unmount();
	});

	it("changes a saved username only if it matched the nick", async function () {
		expect(await typeNicks({uuid: "a", nick: "me", username: "me"}, "m", "my")).toMatchObject({
			nick: "my",
			username: "my",
		});
		expect(await typeNicks({uuid: "a", nick: "me", username: "ident"}, "my")).toMatchObject({
			nick: "my",
			username: "ident",
		});
	});

	it("draws extension pages outside the form, so their buttons don't save the network", async function () {
		const remove = apiFor("ext").networkPages.register("page", "Page", {
			render: () =>
				h("div", [h("button", {class: "own"}, "Do it"), h("input", {name: "host"})]),
		});
		const {wrapper, handleSubmit} = mountForm({uuid: "a", nick: "me", host: "irc.test"});

		try {
			const button = wrapper.find<HTMLButtonElement>(".network-extension button.own");
			expect(button.element.form).toBe(null);
			button.element.click();
			expect(handleSubmit).not.toHaveBeenCalled();
			await wrapper.find("form").trigger("submit");
			expect(handleSubmit.mock.calls[0][0].host).toBe("irc.test");
		} finally {
			wrapper.unmount();
			remove?.();
		}
	});
});

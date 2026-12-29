import {expect} from "vitest";
import {mount} from "@vue/test-utils";
import ReplyContext from "../../../client/components/ReplyContext.vue";
import {clearAvatars, setAvatars} from "../../../client/js/avatars";
import {store} from "../../../client/js/store";

describe("a reply's quoted line", function () {
	const configuration = store.state.serverConfiguration;

	afterEach(function () {
		clearAvatars("pics");
		store.state.serverConfiguration = configuration;
		store.state.settings.theme = "default";
	});

	it("gives themes that draw pictures the person's", async function () {
		setAvatars("pics", [{network: "n1", nick: "sable", url: "packages/pics/x/img/a.png"}]);
		const wrapper = mount(ReplyContext, {
			props: {
				message: {replyToNick: "sable", replyToText: "hello"} as any,
				network: {uuid: "n1"} as any,
				parentInHistory: true,
			},
		});
		const nick = wrapper.find(".reply-context-nick");
		const picture = () => (nick.element as HTMLElement).style.getPropertyValue("--tl-avatar");

		expect(nick.text()).to.equal("sable");
		expect(nick.attributes("data-name")).to.equal("sable");
		expect(picture()).to.equal("");

		store.state.serverConfiguration = {
			themes: [{name: "drawer", displayName: "D", themeColor: null, drawsAvatars: true}],
		} as any;
		store.state.settings.theme = "drawer";
		await wrapper.vm.$nextTick();
		expect(picture()).to.contain("packages/pics/x/img/a.png");
	});
});

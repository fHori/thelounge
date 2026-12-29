import {expect, vi} from "vitest";
import {mount} from "@vue/test-utils";
import {reactive} from "vue";

const getProfile = vi.hoisted(() => vi.fn());

vi.mock("../../../client/js/profiles", () => ({getProfile}));
vi.mock("../../../client/js/router", () => ({switchToChannel: vi.fn()}));

import {key, store} from "../../../client/js/store";
import StatusIcon from "../../../client/components/StatusIcon.vue";
import {askAwayMessage, awayIn, awayLabel} from "../../../client/js/helpers/awayMessage";
import {generateUserContextMenu} from "../../../client/js/helpers/contextMenu";
import {ChanType} from "../../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";

describe("Away messages", function () {
	const make = () => {
		const channel = reactive({
			id: 1,
			name: "#dev",
			type: ChanType.CHANNEL,
			users: [
				{nick: "Sable", away: "away", modes: []},
				{nick: "quill", away: "", modes: []},
			],
		}) as unknown as ClientChan;
		const network = {
			uuid: "net",
			name: "Net",
			nick: "me",
			status: {connected: true},
			channels: [channel],
			serverOptions: {PREFIX: {prefix: [], symbols: []}},
		} as unknown as ClientNetwork;
		return {channel, network};
	};

	beforeEach(() => getProfile.mockClear());

	it("read as one line without formatting", function () {
		expect(awayLabel("Crashing out")).to.equal("Away: Crashing out");
		expect(awayLabel("\x02Back\x02  at\n5")).to.equal("Away: Back at 5");
		expect(awayLabel("away")).to.equal("Away");
		expect(awayLabel("\x02\x02")).to.equal("Away");
		expect(awayLabel(null)).to.equal("Away");
	});

	it("are asked for only when unknown", function () {
		const {channel, network} = make();
		askAwayMessage(network, channel, "quill");
		askAwayMessage(network, channel, "nobody");
		expect(getProfile.mock.calls).to.have.length(0);
		askAwayMessage(network, channel, "sable");
		expect(getProfile.mock.calls).to.deep.equal([[1, "sable"]]);

		channel.users[0].away = "Lunch";
		askAwayMessage(network, channel, "sable");
		expect(getProfile.mock.calls).to.have.length(1);
	});

	it("are in the nick menu, also when they come after it opened", function () {
		const {channel, network} = make();

		const labels = (nick: string) => {
			const items = generateUserContextMenu(store, channel, network, {nick, modes: []});
			return () =>
				items.flatMap((item) =>
					"class" in item && item.class === "user-away" ? [item.label] : []
				);
		};

		const sable = labels("Sable");
		expect(sable()).to.deep.equal(["Away"]);
		channel.users[0].away = "Lunch";
		expect(sable()).to.deep.equal(["Away: Lunch"]);
		expect(labels("quill")()).to.deep.equal([]);
	});

	it("of a private conversation come from it", function () {
		const query = {type: ChanType.QUERY, name: "sable", userAway: "Lunch", users: []};
		expect(awayIn(query as unknown as ClientChan, "Sable")).to.equal("Lunch");
		expect(awayIn(query as unknown as ClientChan, "quill")).to.equal("");
	});

	it("are on the dot, which says when the pointer rests on it", async function () {
		vi.useFakeTimers();

		try {
			const wrapper = mount(StatusIcon, {
				props: {away: true, awayMessage: "Lunch", online: true},
				global: {plugins: [[store, key]]},
			});
			expect(wrapper.attributes("data-tooltip")).to.equal("Away: Lunch");
			expect(wrapper.find(".status-away").exists()).to.equal(true);

			await wrapper.trigger("mouseenter");
			await wrapper.trigger("mouseleave");
			vi.advanceTimersByTime(1000);
			expect(wrapper.emitted("hover")).to.equal(undefined);

			await wrapper.trigger("mouseenter");
			vi.advanceTimersByTime(1000);
			expect(wrapper.emitted("hover")).to.have.length(1);

			const long = "Back around five, ping me here";
			await wrapper.setProps({awayMessage: long});
			expect(wrapper.attributes("title")).to.equal(`Away: ${long}`);
			expect(wrapper.attributes("data-tooltip")).to.equal(undefined);

			await wrapper.setProps({away: false});
			expect(wrapper.attributes("title")).to.equal(undefined);
			expect(wrapper.attributes("data-tooltip")).to.equal("Online");
			wrapper.unmount();
		} finally {
			vi.useRealTimers();
		}
	});
});

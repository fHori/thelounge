import {expect} from "chai";
import {h} from "vue";
import {mount} from "@vue/test-utils";
// The sidebar components import each other in a cycle; load them in app order
import "../../../client/components/App.vue";
import ChannelWrapper from "../../../client/components/ChannelWrapper.vue";
import {store, key} from "../../../client/js/store.js";
import type {ClientChan, ClientNetwork} from "../../../client/js/types.js";

function chan(id: number, name: string) {
	return {id, name, type: "channel", state: 1, unread: 0, highlight: 0} as ClientChan;
}

describe("ChannelWrapper", function () {
	afterEach(function () {
		store.commit("activeChannel", undefined);
	});

	it("doesn't redraw a row when another channel is opened", async function () {
		const rows = [chan(2001, "#one"), chan(2002, "#two"), chan(2003, "#three")];
		const network = {
			uuid: "wrapper-test-net",
			isCollapsed: false,
			status: {connected: true, secure: true},
			channels: rows,
		} as unknown as ClientNetwork;

		let renders = 0;
		const wrapper = mount(ChannelWrapper, {
			props: {network, channel: rows[2], active: false},
			global: {plugins: [[store, key]]},
			slots: {
				default() {
					renders++;
					return h("span", "row");
				},
			},
		});

		const before = renders;
		store.commit("activeChannel", {network, channel: rows[0]});
		await wrapper.vm.$nextTick();
		store.commit("activeChannel", {network, channel: rows[1]});
		await wrapper.vm.$nextTick();

		expect(renders).to.equal(before);
		wrapper.unmount();
	});
});

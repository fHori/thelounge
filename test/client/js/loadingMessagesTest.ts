import {expect} from "chai";
import {mount} from "@vue/test-utils";
import LoadingMessages from "../../../client/components/LoadingMessages.vue";

describe("LoadingMessages", function () {
	it("tells screen readers what loads, and hides the drawn lines from them", function () {
		const wrapper = mount(LoadingMessages);

		expect(wrapper.attributes("role")).to.equal("status");
		expect(wrapper.attributes("aria-label")).to.equal("Loading messages");
		expect(wrapper.findAll(".loading-message").length).to.be.greaterThan(10);
		expect(wrapper.findAll(".loading-message:not([aria-hidden])")).to.have.length(0);
	});
});

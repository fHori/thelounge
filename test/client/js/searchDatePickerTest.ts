import {expect} from "chai";
import {mount} from "@vue/test-utils";
import SearchDatePicker from "../../../client/components/SearchDatePicker.vue";

// The search form feeds every hover back in as activeDay
function picker(activeDay: string) {
	const wrapper = mount(SearchDatePicker, {props: {activeDay}});
	return wrapper;
}

const title = (wrapper: ReturnType<typeof picker>) => wrapper.find(".search-calendar-title").text();

describe("SearchDatePicker", function () {
	it("stays on its month when a day of the next month is hovered", async function () {
		const wrapper = picker("2033-01-28");
		const shown = title(wrapper);
		const feb = wrapper.find('[aria-label="2033-02-01"]');

		await feb.trigger("mousemove");
		expect(wrapper.emitted("hover")?.at(-1)).to.deep.equal(["2033-02-01"]);
		await wrapper.setProps({activeDay: "2033-02-01"});

		expect(title(wrapper)).to.equal(shown);
	});

	it("turns the page when the keyboard moves into another month", async function () {
		const wrapper = picker("2033-01-28");
		const shown = title(wrapper);

		await wrapper.find('[aria-label="2033-02-01"]').trigger("mousemove");
		await wrapper.setProps({activeDay: "2033-02-01"});
		await wrapper.setProps({activeDay: "2033-02-02"});

		expect(title(wrapper)).to.not.equal(shown);
		expect(wrapper.find('[aria-label="2033-02-28"]').classes()).to.not.include("other-month");
	});
});

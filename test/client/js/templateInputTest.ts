// @vitest-environment jsdom
import {expect} from "vitest";
import {mount} from "@vue/test-utils";
import TemplateInput from "../../../client/components/Settings/TemplateInput.vue";

const suggestions = [
	{name: "{nick}", title: "The nick"},
	{name: "{network}", title: "The network"},
];

describe("TemplateInput", function () {
	it("doesn't complete after the caret moved away from the {", async function () {
		const wrapper = mount(TemplateInput, {
			props: {
				modelValue: "",
				suggestions,
				"onUpdate:modelValue": (value: string) => wrapper.setProps({modelValue: value}),
			},
			attachTo: document.body,
		});
		const input = wrapper.find("input");
		const el = input.element as HTMLInputElement;

		el.value = "abc {n";
		el.setSelectionRange(6, 6);
		await input.trigger("input");
		expect(wrapper.find(".template-suggest").exists()).toBe(true);

		// Two presses of the left arrow: the caret is now just before the "{"
		el.setSelectionRange(4, 4);
		await input.trigger("keydown", {key: "ArrowLeft"});
		await input.trigger("keyup", {key: "ArrowLeft"});
		await input.trigger("keydown", {key: "Enter"});

		expect(wrapper.props("modelValue")).toBe("abc {n");
		wrapper.unmount();
	});
});

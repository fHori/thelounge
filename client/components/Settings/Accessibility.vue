<template>
	<div>
		<h1 class="settings-page-title">Accessibility</h1>

		<SettingCard title="Reading">
			<SettingRange
				name="messageSize"
				label="Message size"
				unit="%"
				:min="messageSize.min"
				:max="messageSize.max"
				:step="messageSize.step"
				:model-value="store.state.settings.messageSize"
				@select="(value) => save('messageSize', value)"
			/>
			<SettingChoice
				name="linkUnderline"
				label="Underline links"
				:options="[
					{value: 'theme', label: 'Theme default'},
					{value: 'always', label: 'Always'},
					{value: 'hover', label: 'On hover'},
				]"
				:model-value="store.state.settings.linkUnderline"
				@select="(value) => save('linkUnderline', value)"
			/>
		</SettingCard>

		<SettingCard title="Colour and motion">
			<SettingRange
				name="saturation"
				label="Saturation"
				description="Applies to pictures too"
				unit="%"
				:min="saturation.min"
				:max="saturation.max"
				:step="saturation.step"
				:model-value="store.state.settings.saturation"
				@select="(value) => save('saturation', value)"
			/>
			<SettingChoice
				name="reduceMotion"
				label="Reduce motion"
				:options="[
					{value: 'device', label: 'Match device'},
					{value: 'on', label: 'Always'},
				]"
				:model-value="store.state.settings.reduceMotion"
				@select="(value) => save('reduceMotion', value)"
			/>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {useStore} from "../../js/store";
import SettingCard from "./SettingCard.vue";
import SettingChoice from "./SettingChoice.vue";
import SettingRange from "./SettingRange.vue";
import {messageSize, saturation} from "../../../shared/settings";

export default defineComponent({
	name: "AccessibilitySettings",
	components: {
		SettingCard,
		SettingChoice,
		SettingRange,
	},
	setup() {
		const store = useStore();

		const save = (name: string, value: boolean | string | number) =>
			store.dispatch("settings/update", {name, value, sync: true});

		return {store, save, messageSize, saturation};
	},
});
</script>

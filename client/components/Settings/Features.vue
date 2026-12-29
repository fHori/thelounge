<template>
	<SettingCard title="Features">
		<div
			v-for="item in items"
			:key="item.name"
			class="setting-row"
			:data-setting="`feature-${item.name}`"
		>
			<div class="setting-row-text">
				<label :for="`feature-${item.name}`" class="setting-row-label">{{
					item.label
				}}</label><SettingHelp
					v-if="item.description"
					:text="item.description"
					:open="helpOpen === item.name"
					@toggle="helpOpen = helpOpen === item.name ? null : item.name"
				/>
				<div v-if="helpOpen === item.name" class="setting-row-description">
					{{ item.description }}
				</div>
				<div
					v-if="item.followsDefault && item.themeChanged"
					class="setting-row-description"
				>
					On with this theme
				</div>
			</div>
			<button
				v-if="!item.followsDefault"
				type="button"
				class="btn btn-small"
				@click="set(item.name, null)"
			>
				Use default
			</button>
			<div class="setting-toggle">
				<input
					:id="`feature-${item.name}`"
					type="checkbox"
					:checked="item.enabled"
					@change.stop="set(item.name, ($event.target as HTMLInputElement).checked)"
				/>
				<div class="toggle-track">
					<div class="toggle-thumb" />
				</div>
			</div>
		</div>
	</SettingCard>
</template>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {useStore} from "../../js/store";
import {feature, featureDefault, setFeature, userFeatureChoice} from "../../js/features";
import {featureNames, features, type FeatureName} from "../../../shared/features";
import SettingCard from "./SettingCard.vue";
import SettingHelp from "./SettingHelp.vue";

export default defineComponent({
	name: "FeatureSettings",
	components: {SettingCard, SettingHelp},
	setup() {
		const store = useStore();

		const items = computed(() => {
			// Read so the list updates with the settings and the theme
			void store.state.settings.features;
			void store.state.settings.theme;

			// Discover has its own row (Discover channels) further up
			return featureNames
				.filter((name) => !("setting" in features[name]))
				.map((name) => {
					const info: {label: string; description?: string; default: boolean} =
						features[name];

					return {
						name,
						label: info.label,
						description: info.description || "",
						enabled: feature(name),
						followsDefault: userFeatureChoice(name) === undefined,
						themeChanged: featureDefault(name) !== info.default,
					};
				});
		});

		const set = (name: FeatureName, enabled: boolean | null) => setFeature(name, enabled);

		const helpOpen = ref<FeatureName | null>(null);

		return {items, set, helpOpen};
	},
});
</script>

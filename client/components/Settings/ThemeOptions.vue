<template>
	<template v-if="theme">
		<div v-if="theme.author || theme.repositoryUrl" class="setting-row theme-credits">
			<div class="setting-row-text">
				<div class="setting-row-label">{{ theme.displayName }}</div>
				<div v-if="theme.author" class="setting-row-description">by {{ theme.author }}</div>
			</div>
			<a
				v-if="theme.repositoryUrl"
				:href="theme.repositoryUrl"
				class="theme-credits-link"
				target="_blank"
				rel="noopener noreferrer"
				>Source</a
			>
		</div>
		<p
			v-for="rec in missingRecommendations"
			:key="rec.name"
			class="setting-section-intro theme-recommends"
		>
			Goes well with <strong>{{ rec.name }}</strong><template v-if="rec.description"
				>: {{ rec.description }}</template
			>. Not installed on this Lounge; the server's admin can add it with
			<code>{{ rec.install || `thelounge install ${rec.name}` }}</code>
		</p>
		<div
			v-for="[key, option] in entries"
			:key="key"
			class="setting-row theme-option"
			:data-setting="`themeOption-${key}`"
		>
			<div class="setting-row-text">
				<label :for="`theme-option-${key}`" class="setting-row-label">{{
					option.label
				}}</label><SettingHelp
					v-if="option.description"
					:text="option.description"
					:open="helpOpen === key"
					@toggle="helpOpen = helpOpen === key ? null : key"
				/>
				<div v-if="helpOpen === key" class="setting-row-description">
					{{ option.description }}
				</div>
			</div>
			<div v-if="option.type === 'boolean'" class="setting-toggle">
				<input
					:id="`theme-option-${key}`"
					type="checkbox"
					:checked="values[key] === true"
					@change.stop="set(key, ($event.target as HTMLInputElement).checked)"
				/>
				<div class="toggle-track">
					<div class="toggle-thumb" />
				</div>
			</div>
			<select
				v-else-if="option.type === 'select'"
				:id="`theme-option-${key}`"
				class="input"
				:value="values[key]"
				@change.stop="set(key, ($event.target as HTMLSelectElement).value)"
			>
				<option v-for="(label, value) in option.choices" :key="value" :value="value">
					{{ label }}
				</option>
			</select>
			<div v-else-if="option.type === 'color'" class="theme-option-control">
				<button
					v-if="values[key] !== option.default"
					type="button"
					class="btn btn-small"
					@click="set(key, option.default)"
				>
					Reset
				</button>
				<input
					:id="`theme-option-${key}`"
					type="color"
					:value="values[key]"
					@change.stop="set(key, ($event.target as HTMLInputElement).value)"
				/>
			</div>
			<div v-else-if="option.type === 'range'" class="theme-option-control">
				<span>{{ values[key] }}{{ option.unit || "" }}</span>
				<input
					:id="`theme-option-${key}`"
					type="range"
					:min="option.min"
					:max="option.max"
					:step="option.step || 1"
					:value="values[key]"
					@change.stop="set(key, Number(($event.target as HTMLInputElement).value))"
				/>
			</div>
		</div>
	</template>
</template>

<style>
.theme-option .theme-option-control {
	display: flex;
	flex: none;
	align-items: center;
	gap: 10px;
}
</style>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {useStore} from "../../js/store";
import {selectedTheme, setThemeOption, themeOptionValues} from "../../js/themeOptions";
import type {ThemeOptionValue} from "../../../shared/themeOptions";
import SettingHelp from "./SettingHelp.vue";

export default defineComponent({
	name: "ThemeOptions",
	components: {SettingHelp},
	setup() {
		const store = useStore();

		// Reading settings.theme and settings.themeOptions keeps these reactive
		const theme = computed(() => {
			void store.state.settings.theme;
			return selectedTheme(store);
		});
		const entries = computed(() => Object.entries(theme.value?.options || {}));
		// Packages the theme recommends that aren't installed here
		const missingRecommendations = computed(() =>
			(theme.value?.recommends || []).filter((r) => !r.installed)
		);
		const values = computed(() => {
			void store.state.settings.themeOptions;
			return theme.value ? themeOptionValues(store, theme.value) : {};
		});

		const set = (key: string, value: ThemeOptionValue) => setThemeOption(store, key, value);

		// Which option's "?" is open, shown under its label
		const helpOpen = ref<string | null>(null);

		return {theme, entries, missingRecommendations, values, set, helpOpen};
	},
});
</script>

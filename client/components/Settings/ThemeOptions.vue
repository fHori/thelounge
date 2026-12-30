<template>
	<template v-if="theme">
		<template v-if="about">
			<div v-if="theme.author || theme.repositoryUrl" class="setting-row theme-credits">
				<div class="setting-row-text">
					<div class="setting-row-label">{{ theme.displayName }}</div>
					<div v-if="theme.author" class="setting-row-description">
						by {{ theme.author }}
					</div>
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
				Goes well with
				<strong
					><a
						v-if="rec.href"
						:href="rec.href"
						:title="rec.href"
						target="_blank"
						rel="noopener noreferrer"
						>{{ rec.name }}</a
					><template v-else>{{ rec.name }}</template></strong
				><template v-if="rec.about.length"
					>:
					<template v-for="(part, i) in rec.about" :key="i"
						><a
							v-if="part.href"
							:href="part.href"
							:title="part.href"
							target="_blank"
							rel="noopener noreferrer"
							>{{ part.text }}</a
						><template v-else>{{ part.text }}</template></template
					></template
				>. Not installed on this Lounge; the server's admin can add it with
				<code>{{ rec.install || `thelounge install ${rec.name}` }}</code>
			</p>
		</template>
		<template v-for="block in blocks" :key="block.key">
			<div v-if="block.colors" class="theme-colors-grid theme-option-colors">
				<div
					v-for="[key, option] in block.entries"
					:key="key"
					class="theme-color-cell theme-option"
					:data-setting="`themeOption-${key}`"
				>
					<label :for="`theme-option-${key}`">{{ option.label }}</label>
					<ColorField
						:id="`theme-option-${key}`"
						:label="option.label"
						:value="String(values[key])"
						:changed="values[key] !== option.default"
						@preview="(value) => previewColor(option, value)"
						@commit="(value) => set(key, value)"
						@reset="set(key, option.default)"
					/>
				</div>
			</div>
			<div
				v-for="[key, option] in block.colors ? [] : block.entries"
				v-else
				:key="key"
				class="setting-row theme-option"
				:class="{'theme-option-list': showsRadios(option)}"
				:data-setting="`themeOption-${key}`"
			>
				<div class="setting-row-text">
					<label :for="`theme-option-${key}`" class="setting-row-label">{{
						option.label
					}}</label><SettingHelp
						v-if="option.description && !showsRadios(option)"
						:text="option.description"
						:open="helpOpen === key"
						@toggle="helpOpen = helpOpen === key ? null : key"
					/>
					<div
						v-if="helpOpen === key || (option.description && showsRadios(option))"
						class="setting-row-description"
					>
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
				<div
					v-else-if="option.type === 'select' && option.swatches"
					class="theme-swatches"
					role="radiogroup"
					:aria-label="option.label"
					@change.stop
				>
					<label
						v-for="(label, value) in option.choices"
						:key="value"
						class="theme-swatch tooltipped tooltipped-n tooltipped-no-touch"
						:aria-label="label"
						:style="{'--swatch': option.swatches[value]}"
					>
						<input
							:id="value === values[key] ? `theme-option-${key}` : undefined"
							type="radio"
							:name="`theme-swatch-${key}`"
							:aria-label="label"
							:checked="value === values[key]"
							@change="set(key, value)"
						/>
					</label>
				</div>
				<div
					v-else-if="option.type === 'select' && option.display === 'radios'"
					class="setting-radios"
					role="radiogroup"
					:aria-label="option.label"
					@change.stop
				>
					<label v-for="(label, value) in option.choices" :key="value">
						<input
							:id="value === values[key] ? `theme-option-${key}` : undefined"
							type="radio"
							:name="`theme-radio-${key}`"
							:checked="value === values[key]"
							@change="set(key, value)"
						/>
						{{ label }}
					</label>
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
		<div v-if="about && hasPage" class="setting-row" data-setting="themePage">
			<div class="setting-row-text">
				<div class="setting-row-label">Customise {{ theme.displayName }}</div>
			</div>
			<router-link to="/settings/theme" class="btn btn-small theme-page-link"
				>Open</router-link
			>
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
import {computed, defineComponent, ref, type PropType} from "vue";
import {useStore} from "../../js/store";
import {
	selectedTheme,
	setThemeOption,
	themeOptionValues,
	themeWithPage,
} from "../../js/themeOptions";
import {parseMaskedLinks} from "../../../shared/maskedLinks";
import type {ThemeOption, ThemeOptionValue} from "../../../shared/themeOptions";
import ColorField from "./ColorField.vue";
import SettingHelp from "./SettingHelp.vue";

type Entry = [string, ThemeOption];

// The selected theme's options in one group (null: the ungrouped ones). Colour options next to each other
// share a row of swatches.
export default defineComponent({
	name: "ThemeOptions",
	components: {ColorField, SettingHelp},
	props: {
		group: {type: String as PropType<string | null>, default: null},
		// Under Appearance: the theme's name and author, and the way to its page if it has one
		about: Boolean,
	},
	setup(props) {
		const store = useStore();

		// Reading settings.theme and settings.themeOptions keeps these reactive
		const theme = computed(() => {
			void store.state.settings.theme;
			return selectedTheme(store);
		});
		const hasPage = computed(() => !!theme.value && !!themeWithPage(store));
		const entries = computed(() =>
			Object.entries(theme.value?.options || {}).filter(
				([, option]) => (option.group ?? null) === props.group
			)
		);
		const blocks = computed(() => {
			const result: {key: string; colors: boolean; entries: Entry[]}[] = [];

			// A theme with its own page keeps only its squares under Appearance
			const shown =
				props.about && hasPage.value
					? Object.entries(theme.value?.options || {}).filter(
							([, option]) => option.type === "select" && option.swatches
						)
					: entries.value;

			for (const entry of shown) {
				const colors = entry[1].type === "color";
				const last = result[result.length - 1];

				if (last && last.colors && colors) {
					last.entries.push(entry);
				} else {
					result.push({key: entry[0], colors, entries: [entry]});
				}
			}

			return result;
		});
		// Packages the theme recommends that aren't installed here
		const missingRecommendations = computed(() =>
			(theme.value?.recommends || [])
				.filter((r) => !r.installed)
				.map((r) => {
					const repo = / github:([\w.-]+\/[\w.-]+)/.exec(r.install || "")?.[1];
					return {
						...r,
						href: repo && `https://github.com/${repo}`,
						about: parseMaskedLinks(r.description || ""),
					};
				})
		);
		const values = computed(() => {
			void store.state.settings.themeOptions;
			return theme.value ? themeOptionValues(store, theme.value) : {};
		});

		const showsRadios = (option: ThemeOption) =>
			option.type === "select" && option.display === "radios";

		const set = (key: string, value: ThemeOptionValue) => setThemeOption(store, key, value);

		// While a swatch is dragged, show the colour without saving it
		const previewColor = (option: ThemeOption, value: string) => {
			if (option.type === "color" && option.cssVar) {
				document.documentElement.style.setProperty(option.cssVar, value);
			}
		};

		// Which option's "?" is open, shown under its label
		const helpOpen = ref<string | null>(null);

		return {
			theme,
			hasPage,
			blocks,
			missingRecommendations,
			values,
			set,
			showsRadios,
			previewColor,
			helpOpen,
		};
	},
});
</script>

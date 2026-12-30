<template>
	<div class="theme-colors">
		<div v-if="showAccent" class="setting-row theme-color-row" data-setting="themeAccent">
			<div class="setting-row-text">
				<label for="theme-color-accent" class="setting-row-label">Accent</label
				><SettingHelp
					text="Buttons, links, selection and focus. Kept per theme."
					:open="accentHelp"
					@toggle="accentHelp = !accentHelp"
				/>
				<div v-if="accentHelp" class="setting-row-description">
					Buttons, links, selection and focus. Kept per theme.
				</div>
				<div v-if="issues.accent" class="theme-color-issue">{{ issues.accent }}</div>
			</div>
			<ColorField
				id="theme-color-accent"
				label="Accent"
				:value="effective.accent"
				:changed="!!colors.accent"
				@preview="(value) => preview('accent', value)"
				@commit="(value) => commit('accent', value)"
				@reset="commit('accent', null)"
			/>
		</div>

		<div
			v-for="(group, index) in styleGroupsForTheme"
			:key="group.key"
			class="setting-row theme-style-row"
			:data-setting="index === 0 ? 'themeStyle' : undefined"
		>
			<div class="setting-row-text">
				<label :for="'theme-style-' + group.key" class="setting-row-label">{{
					group.label
				}}</label>
			</div>
			<div class="setting-toggle">
				<input
					:id="'theme-style-' + group.key"
					type="checkbox"
					:checked="isStyleOn(group.key, styleOff)"
					@change="setStyle(group.key, ($event.target as HTMLInputElement).checked)"
				/>
				<div class="toggle-track">
					<div class="toggle-thumb" />
				</div>
			</div>
		</div>

		<div
			v-if="fields.length"
			class="setting-row theme-color-row"
			data-setting="themeCustomColors"
		>
			<div class="setting-row-text">
				<button
					type="button"
					class="theme-colors-toggle setting-row-label"
					:aria-expanded="open"
					aria-controls="theme-colors-custom"
					@click="open = !open"
				>
					Custom colours
					<span v-if="customCount" class="theme-colors-count">{{ customCount }}</span>
				</button>
			</div>
			<button
				v-if="changedCount"
				type="button"
				class="btn btn-small theme-colors-reset"
				@click="resetAll"
			>
				Reset
			</button>
		</div>

		<div v-if="open && fields.length" id="theme-colors-custom" class="theme-colors-grid">
			<div
				v-for="field in fields"
				:key="field.key"
				class="theme-color-cell"
				:data-field="field.key"
			>
				<label :for="'theme-color-' + field.key">{{ field.label }}</label>
				<ColorField
					:id="'theme-color-' + field.key"
					:label="field.label"
					:value="effective[field.key]"
					:changed="!!colors[field.key]"
					@preview="(value) => preview(field.key, value)"
					@commit="(value) => commit(field.key, value)"
					@reset="commit(field.key, null)"
				/>
				<div v-if="issues[field.key]" class="theme-color-issue">
					{{ issues[field.key] }}
				</div>
			</div>
		</div>
	</div>
</template>

<style>
.theme-colors-toggle {
	display: inline-flex;
	align-items: center;
	gap: var(--space-2);
	color: inherit;
	font: inherit;
}

.theme-colors-toggle::before {
	content: "";
	width: 0;
	height: 0;
	border-left: 5px solid currentcolor;
	border-top: 4px solid transparent;
	border-bottom: 4px solid transparent;
	transition: transform 0.15s;
}

.theme-colors-toggle[aria-expanded="true"]::before {
	transform: rotate(90deg);
}

.theme-colors-count {
	min-width: 18px;
	padding: 0 6px;
	border-radius: 9px;
	background: var(--settings-active);
	color: var(--settings-active-text);
	font-size: 11px;
	line-height: 18px;
	text-align: center;
}

.theme-colors-reset {
	margin: 0;
}

.theme-colors-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
	gap: 14px 18px;
	padding: var(--space-1) 0 var(--space-4);
}

.theme-color-cell > label {
	display: block;
	margin-bottom: 6px;
	font-size: 13px;
	color: var(--ui-text-muted);
}

.theme-color-issue {
	margin-top: var(--space-1);
	font-size: 12px;
	color: var(--warning-color, #c27a22);
}

.color-field {
	display: flex;
	align-items: center;
	gap: var(--space-2);
}

.color-field-swatch {
	flex: none;
	width: var(--space-6);
	height: var(--space-6);
	padding: 0;
	border: 1px solid var(--settings-line);
	border-radius: var(--radius-lg);
	background: none;
	cursor: pointer;
	overflow: hidden;
}

.color-field-swatch::-webkit-color-swatch-wrapper {
	padding: 0;
}

.color-field-swatch::-webkit-color-swatch {
	border: none;
	border-radius: 7px;
}

.color-field-swatch::-moz-color-swatch {
	border: none;
	border-radius: 7px;
}

.color-field-swatch:focus-visible {
	outline: 2px solid var(--button-color);
	outline-offset: 2px;
}

#settings .color-field-hex {
	width: 92px;
	margin: 0;
	font-family: var(--font-family-mono, monospace);
	font-size: 13px;
	text-transform: lowercase;
}

.color-field-hex[aria-invalid="true"] {
	border-color: var(--ui-danger);
}

.color-field-reset {
	width: var(--space-5);
	height: var(--space-5);
	border-radius: var(--radius-md);
	color: var(--ui-text-muted);
}

/* Not on the button itself, whose ::before is the tooltip's arrow */
.color-field-reset-icon::before {
	content: "\f0e2"; /* https://fontawesome.com/icons/arrow-rotate-left?s=solid */
	font: normal normal 900 12px/1 "Font Awesome 7 Pro";
}

.color-field-reset:hover {
	background: var(--settings-soft);
	color: var(--body-color);
}

.color-field:not(.changed) .color-field-hex {
	color: var(--ui-text-muted);
}
</style>

<script lang="ts">
import {computed, defineComponent, nextTick, onBeforeUnmount, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {
	accentField,
	applyThemeColors,
	contrastIssue,
	customFields,
	parseThemeCustom,
	parseThemeStyleOff,
	readThemeColors,
	serializeThemeCustom,
	serializeThemeStyleOff,
	isStyleOn,
	styleGroups,
	supportedThemeColors,
	type StyleGroup,
	type ThemeColors,
} from "../../js/themeColors";
import ColorField from "./ColorField.vue";
import SettingHelp from "./SettingHelp.vue";

export default defineComponent({
	name: "ThemeColors",
	components: {ColorField, SettingHelp},
	setup() {
		const store = useStore();
		const open = ref(false);
		const accentHelp = ref(false);
		const base = ref<Record<string, string>>(readThemeColors());
		const previewColors = ref<ThemeColors | null>(null);

		const theme = computed(() => store.state.settings.theme ?? "");
		const themeInfo = computed(() =>
			store.state.serverConfiguration?.themes.find((t) => t.name === theme.value)
		);
		// The colours this theme supports (all, unless it lists them)
		const supported = computed<readonly string[] | undefined>(
			() => themeInfo.value?.customColors
		);
		const showAccent = computed(() => !supported.value || supported.value.includes("accent"));
		const fields = computed(() =>
			customFields.filter((field) => !supported.value || supported.value.includes(field.key))
		);
		const custom = computed(() => parseThemeCustom(store.state.settings.themeCustom));
		const colors = computed<ThemeColors>(() =>
			supportedThemeColors(custom.value[theme.value], supported.value)
		);
		const effective = computed<Record<string, string>>(() => ({
			...base.value,
			...(colors.value as Record<string, string>),
			...((previewColors.value ?? {}) as Record<string, string>),
		}));

		const changedCount = computed(() => Object.keys(colors.value).length);
		const customCount = computed(
			() => fields.value.filter((field) => colors.value[field.key]).length
		);

		const issues = computed(() => {
			const result: Record<string, string | null> = {};
			// Only for what the user changed: the theme's own colours are its business
			const changed = new Set([
				...Object.keys(colors.value),
				...Object.keys(previewColors.value ?? {}),
			]);

			for (const field of [accentField, ...customFields]) {
				const touched =
					changed.has(field.key) ||
					(!!field.contrastWith && changed.has(field.contrastWith));
				result[field.key] = touched ? contrastIssue(field, effective.value) : null;
			}

			return result;
		});

		// Base colours change when the theme does, once its stylesheet has loaded
		const refreshBase = () => {
			base.value = readThemeColors();
		};

		const link = document.getElementById("theme");

		watch(theme, () => {
			previewColors.value = null;
			link?.addEventListener("load", refreshBase, {once: true});
			void nextTick(refreshBase);
		});

		onBeforeUnmount(() => {
			link?.removeEventListener("load", refreshBase);

			if (previewColors.value) {
				applyThemeColors(colors.value);
			}
		});

		const save = (next: ThemeColors) => {
			const all = {...custom.value, [theme.value]: next};
			void store.dispatch("settings/update", {
				name: "themeCustom",
				value: serializeThemeCustom(all),
				sync: true,
			});
		};

		// While a picker is being dragged: show it, save on commit
		const preview = (key: string, value: string) => {
			previewColors.value = {...(previewColors.value ?? {}), [key]: value};
			applyThemeColors({...colors.value, ...previewColors.value});
		};

		const commit = (key: string, value: string | null) => {
			previewColors.value = null;
			const next = {...colors.value};

			// Picking the theme's own colour is the same as no change
			if (value === null || value === base.value[key]) {
				delete next[key];
			} else {
				next[key] = value;
			}

			save(next);
			// The setting didn't change (same value): put back what the preview replaced
			applyThemeColors(next);
		};

		// Only the groups the current theme says it changes
		const styleGroupsForTheme = computed(() =>
			styleGroups.filter((group) => themeInfo.value?.styles?.includes(group.key))
		);

		const allStyleOff = computed(() => parseThemeStyleOff(store.state.settings.themeStyleOff));
		const styleOff = computed<StyleGroup[]>(() => allStyleOff.value[theme.value] ?? []);

		const setStyle = (group: StyleGroup, on: boolean) => {
			const next = styleOff.value.filter((g) => g !== group);

			if (on !== isStyleOn(group, [])) {
				next.push(group);
			}

			void store.dispatch("settings/update", {
				name: "themeStyleOff",
				value: serializeThemeStyleOff({...allStyleOff.value, [theme.value]: next}),
				sync: true,
			});
		};

		const resetAll = () => {
			previewColors.value = null;
			save({});
		};

		return {
			open,
			accentHelp,
			colors,
			effective,
			issues,
			showAccent,
			fields,
			changedCount,
			customCount,
			preview,
			commit,
			resetAll,
			styleGroupsForTheme,
			styleOff,
			setStyle,
			isStyleOn,
		};
	},
});
</script>

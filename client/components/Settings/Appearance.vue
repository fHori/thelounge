<template>
	<div>
		<h1 class="settings-page-title">Appearance</h1>

		<SettingCard title="Theme">
			<div class="theme-tiles" role="radiogroup" aria-label="Theme">
				<label
					v-for="theme in store.state.serverConfiguration?.themes"
					:key="theme.name"
					class="theme-tile"
					data-setting="theme"
				>
					<input
						type="radio"
						name="theme"
						:value="theme.name"
						:checked="store.state.settings.theme === theme.name"
					/>
					<span class="theme-preview" aria-hidden="true">
						<b :style="{background: palette(theme).side}" />
						<i :style="{background: palette(theme).window}">
							<u :style="{width: '80%', background: palette(theme).line}" />
							<u :style="{width: '60%', background: palette(theme).line}" />
							<u :style="{width: '40%', background: palette(theme).accent}" />
						</i>
					</span>
					{{ theme.displayName }}
				</label>
			</div>
			<ThemeColors />
			<ThemeOptions />
		</SettingCard>

		<ThemeOptionGroups />

		<SettingCard title="Layout">
			<SettingToggle
				name="compactSidebar"
				label="Compact sidebar"
				:checked="store.state.settings.compactSidebar"
			/>
			<SettingToggle
				name="showInputNick"
				label="Show your nick in the input box"
				:checked="store.state.settings.showInputNick"
			/>
			<SettingToggle
				name="jumpToEnabled"
				label="Jump to box in the sidebar"
				:checked="store.state.settings.jumpToEnabled"
			/>
			<SettingToggle
				name="filterDmsEnabled"
				label="Filter box for direct messages"
				:checked="store.state.settings.filterDmsEnabled"
			/>
			<SettingToggle
				name="showAllDMs"
				label="List every direct message"
				description="Always list every direct message in the sidebar, not only recent ones"
				:checked="store.state.settings.showAllDMs"
			/>
			<SettingChoice
				name="dmSort"
				label="Direct message order"
				description="Pinned ones always come first. Also set from the sort button in the DM filter box."
				:options="dmSortOptions"
				:model-value="store.state.settings.dmSort"
				@select="(value) => save('dmSort', value)"
			/>
			<!-- Saved as a feature choice too, so it wins over the theme's default -->
			<div @change.stop="onDiscoverChange">
				<SettingToggle
					name="discoverChannels"
					label="Discover channels"
					description="A button in the sidebar footer to browse channels on all your networks at once"
					:checked="discoverOn"
				/>
			</div>
			<SettingToggle
				name="disableMutedUnread"
				label="Hide unread counts on muted channels"
				:checked="store.state.settings.disableMutedUnread"
			/>
			<SettingToggle
				name="enhancedUserListEnabled"
				label="Enhanced user list"
				description="Group people in the user list by the roles the server sends (SPGROUPS), on servers that support it"
				:checked="store.state.settings.enhancedUserListEnabled"
			/>
			<SettingToggle
				name="enhancedContextMenuEnabled"
				label="Enhanced menus for users and channels"
				description="Adds Tracker Profile links, the person's group and extras such as Slap to the right-click menus"
				:checked="store.state.settings.enhancedContextMenuEnabled"
			/>
			<SettingRange
				v-if="store.state.serverConfiguration?.prefetch"
				name="previewsPerMessage"
				label="Previews per message"
				description="Applies to new messages"
				:min="previewsPerMessage.min"
				:max="previewsPerMessage.max"
				:model-value="store.state.settings.previewsPerMessage"
				@select="(value) => save('previewsPerMessage', value)"
			/>
			<SettingToggle
				v-if="store.state.serverConfiguration?.prefetch"
				name="historyPreviews"
				label="Load history previews"
				description="Fetches previews for links in history that have none, such as from before a restart"
				:checked="store.state.settings.historyPreviews"
			/>
			<div
				v-if="store.state.serverConfiguration?.prefetch"
				class="setting-row"
				data-setting="previewBlockDomains"
			>
				<div class="setting-row-text">
					<label for="previewBlockDomains" class="setting-row-label"
						>No previews from sites</label
					><SettingHelp
						text="Domains, separated by commas. Subdomains are included."
						:open="help === 'previewBlockDomains'"
						@toggle="help = help === 'previewBlockDomains' ? '' : 'previewBlockDomains'"
					/>
					<div v-if="help === 'previewBlockDomains'" class="setting-row-description">
						Domains, separated by commas. Subdomains are included.
					</div>
				</div>
				<input
					id="previewBlockDomains"
					:value="store.state.settings.previewBlockDomains"
					type="text"
					name="previewBlockDomains"
					class="input"
					autocomplete="off"
					maxlength="4096"
					placeholder="example.com"
				/>
			</div>
			<div
				v-if="store.state.serverConfiguration?.prefetch"
				class="setting-row"
				data-setting="previewBlockNicks"
			>
				<div class="setting-row-text">
					<label for="previewBlockNicks" class="setting-row-label"
						>No previews from people</label
					><SettingHelp
						text="Nicks, separated by commas. * and ? work as wildcards."
						:open="help === 'previewBlockNicks'"
						@toggle="help = help === 'previewBlockNicks' ? '' : 'previewBlockNicks'"
					/>
					<div v-if="help === 'previewBlockNicks'" class="setting-row-description">
						Nicks, separated by commas. * and ? work as wildcards.
					</div>
				</div>
				<input
					id="previewBlockNicks"
					:value="store.state.settings.previewBlockNicks"
					type="text"
					name="previewBlockNicks"
					class="input"
					autocomplete="off"
					maxlength="4096"
					placeholder="somebot, spam*"
				/>
			</div>
		</SettingCard>

		<FeatureSettings />

		<SettingCard title="Names and status">
			<SettingToggle
				name="coloredNicks"
				label="Coloured nicknames"
				:checked="store.state.settings.coloredNicks"
			/>
			<SettingChoice
				name="statusDots"
				label="Online status dots"
				description="Dots for whether people are online or away, in direct messages and the user list. Live only skips the user list on servers that don't report away changes as they happen (IRCv3 away-notify), where the dots would go stale."
				:options="[
					{value: 'off', label: 'Off'},
					{value: 'live', label: 'Live only'},
					{value: 'always', label: 'Always'},
				]"
				:model-value="statusDots"
				@select="setStatusDots"
			/>
			<SettingChoice
				name="statusStyle"
				label="Status style"
				description="Dots: green online, grey away, red offline. zzz: nothing while someone's online, a small zzz when they're away."
				:options="[
					{value: 'dots', label: 'Dots'},
					{value: 'away', label: 'zzz when away'},
				]"
				:model-value="store.state.settings.statusStyle"
				:disabled="statusDots === 'off'"
				@select="(value) => save('statusStyle', value)"
			/>
		</SettingCard>

		<SettingCard v-if="canRegisterProtocol || hasInstallPromptEvent" title="App">
			<div v-if="hasInstallPromptEvent" class="setting-action-row">
				<div class="setting-row-text">
					<div class="setting-row-label">Install as an app</div>
				</div>
				<button type="button" class="btn btn-small" @click.prevent="nativeInstallPrompt">
					Install
				</button>
			</div>
			<div v-if="canRegisterProtocol" class="setting-action-row">
				<div class="setting-row-text">
					<div class="setting-row-label">Open irc:// links here</div>
				</div>
				<button type="button" class="btn btn-small" @click.prevent="registerProtocol">
					Register
				</button>
			</div>
		</SettingCard>

		<SettingCard title="Custom stylesheet">
			<div class="setting-block" data-setting="userStyles">
				<label for="user-specified-css-input" class="sr-only">Custom stylesheet</label>
				<textarea
					id="user-specified-css-input"
					:value="store.state.settings.userStyles"
					class="input"
					name="userStyles"
					placeholder="/* CSS for this device */"
				/>
			</div>
		</SettingCard>

		<SettingCard v-if="store.state.networks.length" title="Network stylesheets">
			<NetworkStyles />
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onMounted, ref} from "vue";
import {useStore} from "../../js/store";
import {BeforeInstallPromptEvent} from "../../js/types";
import NetworkStyles from "./NetworkStyles.vue";
import SettingCard from "./SettingCard.vue";
import SettingChoice from "./SettingChoice.vue";
import SettingHelp from "./SettingHelp.vue";
import SettingRange from "./SettingRange.vue";
import SettingToggle from "./SettingToggle.vue";
import ThemeColors from "./ThemeColors.vue";
import {parseThemeCustom, supportedThemeColors} from "../../js/themeColors";
import ThemeOptions from "./ThemeOptions.vue";
import ThemeOptionGroups from "./ThemeOptionGroups.vue";
import FeatureSettings from "./Features.vue";
import {feature, setFeature} from "../../js/features";
import {previewsPerMessage} from "../../../shared/settings";
import {dmSortOptions} from "../../js/helpers/dmSort";

type ThemeInfo = {
	name: string;
	themeColor: string | null;
	preview?: Palette;
	customColors?: string[];
};
type Palette = {side: string; window: string; line: string; accent: string};

// Colours for the preview tiles. The built-in ones are spelled out, package
// themes can give theirs ("preview"), and the rest show their toolbar colour
// on a light window.
const builtInPalettes: Record<string, Palette> = {
	default: {side: "#415364", window: "#ffffff", line: "#dde2e6", accent: "#84ce88"},
	morning: {side: "#415364", window: "#303e4a", line: "#52616e", accent: "#84ce88"},
	horizon: {side: "#0a0d11", window: "#0e1217", line: "#283342", accent: "#a78bfa"},
	xseek: {side: "#080808", window: "#020202", line: "#262626", accent: "#d93b40"},
	midnight: {side: "#0e0a19", window: "#151024", line: "#2a2040", accent: "#cf9cf7"},
	graphite: {side: "#232428", window: "#2b2d31", line: "#3a3c42", accent: "#f0a64b"},
	daylight: {side: "#f3f4f6", window: "#ffffff", line: "#d8dee4", accent: "#2563eb"},
	// Popular community theme, installed as a package
	"thelounge-theme-zenburn": {
		side: "#2b2b2b",
		window: "#3f3f3f",
		line: "#5f5f5f",
		accent: "#8faf9f",
	},
};

let installPromptEvent: BeforeInstallPromptEvent | null = null;

window.addEventListener("beforeinstallprompt", (e) => {
	e.preventDefault();
	installPromptEvent = e as BeforeInstallPromptEvent;
});

export default defineComponent({
	name: "AppearanceSettings",
	components: {
		NetworkStyles,
		SettingCard,
		SettingChoice,
		SettingHelp,
		SettingRange,
		SettingToggle,
		ThemeColors,
		ThemeOptions,
		ThemeOptionGroups,
		FeatureSettings,
	},
	setup() {
		const store = useStore();
		const canRegisterProtocol = ref(false);
		// The setting whose ? help is open
		const help = ref("");
		const discoverOn = computed(() => feature("discover"));
		const onDiscoverChange = (event: Event) =>
			setFeature("discover", (event.target as HTMLInputElement).checked);
		const hasInstallPromptEvent = ref(installPromptEvent !== null);

		onMounted(() => {
			canRegisterProtocol.value =
				!!window.navigator.registerProtocolHandler &&
				!store.state.serverConfiguration?.lockNetwork;
		});

		// The user's own colours show on their theme's tile
		const palette = (theme: ThemeInfo): Palette => {
			const base = builtInPalettes[theme.name] ??
				theme.preview ?? {
					side: theme.themeColor || "#415364",
					window: "#ffffff",
					line: "#dde2e6",
					accent: "#84ce88",
				};
			const custom = supportedThemeColors(
				parseThemeCustom(store.state.settings.themeCustom)[theme.name],
				theme.customColors
			);
			return {
				side: custom.sidebar ?? base.side,
				window: custom.window ?? base.window,
				line: custom.border ?? base.line,
				accent: custom.accent ?? base.accent,
			};
		};

		const save = (name: string, value: boolean | string | number) =>
			store.dispatch("settings/update", {name, value, sync: true});

		// Two settings behind one control
		const statusDots = computed(() => {
			if (!store.state.settings.statusIndicators) {
				return "off";
			}

			return store.state.settings.statusIndicatorsLiveOnly ? "live" : "always";
		});

		const setStatusDots = async (value: string) => {
			await save("statusIndicators", value !== "off");

			if (value !== "off") {
				await save("statusIndicatorsLiveOnly", value === "live");
			}
		};

		const nativeInstallPrompt = () => {
			if (!installPromptEvent) {
				return;
			}

			installPromptEvent.prompt().catch((e) => {
				// eslint-disable-next-line no-console
				console.error(e);
			});

			installPromptEvent = null;
			hasInstallPromptEvent.value = false;
		};

		const registerProtocol = () => {
			const uri = document.location.origin + document.location.pathname + "?uri=%s";
			// The third argument was deprecated and has been removed from the spec
			window.navigator.registerProtocolHandler("irc", uri);
			window.navigator.registerProtocolHandler("ircs", uri);
		};

		return {
			store,
			save,
			previewsPerMessage,
			dmSortOptions,
			palette,
			statusDots,
			setStatusDots,
			canRegisterProtocol,
			help,
			discoverOn,
			onDiscoverChange,
			hasInstallPromptEvent,
			nativeInstallPrompt,
			registerProtocol,
		};
	},
});
</script>

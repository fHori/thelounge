<template>
	<div>
		<h1 class="settings-page-title">Link previews</h1>

		<SettingCard title="Show">
			<SettingToggle
				name="media"
				label="Expand images and videos"
				:checked="store.state.settings.media"
			/>
			<SettingToggle
				name="links"
				label="Expand website previews"
				:checked="store.state.settings.links"
			/>
			<SettingToggle
				v-if="store.state.serverConfiguration?.youtubeEmbed"
				name="youtubePlayer"
				label="Play YouTube videos here"
				description="Pressing play loads YouTube's player (youtube-nocookie.com), which sends your IP address to YouTube."
				:checked="store.state.settings.youtubePlayer"
			/>
		</SettingCard>

		<SettingCard title="Loading">
			<SettingRange
				name="previewsPerMessage"
				label="Previews per message"
				description="Applies to new messages"
				:min="previewsPerMessage.min"
				:max="previewsPerMessage.max"
				:model-value="store.state.settings.previewsPerMessage"
				@select="(value) => save('previewsPerMessage', value)"
			/>
			<SettingToggle
				name="historyPreviews"
				label="Load history previews"
				description="Fetches previews for links in history that have none, such as from before a restart"
				:checked="store.state.settings.historyPreviews"
			/>
		</SettingCard>

		<SettingCard title="Blocked">
			<div class="setting-row" data-setting="previewBlockDomains">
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
			<div class="setting-row" data-setting="previewBlockNicks">
				<div class="setting-row-text">
					<label for="previewBlockNicks" class="setting-row-label"
						>No previews from users</label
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
	</div>
</template>

<script lang="ts">
import {defineComponent, ref} from "vue";
import {useStore} from "../../js/store";
import SettingCard from "./SettingCard.vue";
import SettingHelp from "./SettingHelp.vue";
import SettingRange from "./SettingRange.vue";
import SettingToggle from "./SettingToggle.vue";
import {previewsPerMessage} from "../../../shared/settings";

export default defineComponent({
	name: "PreviewSettings",
	components: {
		SettingCard,
		SettingHelp,
		SettingRange,
		SettingToggle,
	},
	setup() {
		const store = useStore();

		const save = (name: string, value: boolean | string | number) =>
			store.dispatch("settings/update", {name, value, sync: true});

		return {
			store,
			save,
			previewsPerMessage,
			// The setting whose ? help is open
			help: ref(""),
		};
	},
});
</script>

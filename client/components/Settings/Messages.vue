<template>
	<div>
		<h1 class="settings-page-title">Messages</h1>

		<SettingCard title="Timestamps">
			<SettingChoice
				name="use12hClock"
				label="Clock"
				:options="[
					{value: false, label: '24-hour'},
					{value: true, label: '12-hour'},
				]"
				:model-value="store.state.settings.use12hClock"
				@select="(value) => save('use12hClock', value)"
			>
				<div class="setting-row-description setting-example">
					Looks like <code>{{ exampleTime }}</code>
				</div>
			</SettingChoice>
			<SettingToggle
				name="showSeconds"
				label="Show seconds"
				:checked="store.state.settings.showSeconds"
			/>
		</SettingCard>

		<SettingCard title="Joins, parts and quits">
			<SettingChoice
				name="statusMessages"
				label="Status messages"
				description="Joins, parts, quits, kicks, nick changes and mode changes"
				:options="[
					{value: 'shown', label: 'Show'},
					{value: 'condensed', label: 'Condense'},
					{value: 'hidden', label: 'Hide'},
				]"
				:model-value="store.state.settings.statusMessages"
				@select="(value) => save('statusMessages', value)"
			/>
			<SettingToggle
				name="motd"
				label="Server message of the day"
				:checked="store.state.settings.motd"
			/>
		</SettingCard>

		<SettingCard title="Formatting">
			<SettingToggle
				name="codeFormatting"
				label="Show code formatting"
				description="Text in `backticks` and ``` blocks shows as code. Other clients see the backticks."
				:checked="store.state.settings.codeFormatting"
			/>
			<SettingToggle
				name="codeHighlighting"
				label="Colour code blocks"
				description="Code blocks that name their language, like ```sh or ```js, are coloured."
				:checked="store.state.settings.codeHighlighting"
				:disabled="!store.state.settings.codeFormatting"
			/>
			<SettingToggle
				name="blendLines"
				label="Join pasted lines (experimental)"
				description="Lines one person sends within 2 seconds of each other show as one message, so a code block pasted on a server without multiline shows as one block."
				:checked="store.state.settings.blendLines"
			/>
		</SettingCard>

		<SettingCard v-if="store.state.serverConfiguration?.prefetch" title="Link previews">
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

		<SettingCard title="Bridged shoutbox messages">
			<SettingToggle
				name="beautifyBridgedMessages"
				label="Show as the original sender"
				description="Messages relayed by supported shoutbox bridge bots show as if the original user sent them"
				:checked="store.state.settings.beautifyBridgedMessages"
			/>
			<SettingChoice
				name="bridgedMessageNicksStyle"
				label="Nickname style"
				:options="[
					{value: 'parentheses', label: '(nick)'},
					{value: 'normal', label: 'nick'},
				]"
				:model-value="store.state.settings.bridgedMessageNicksStyle"
				:disabled="!store.state.settings.beautifyBridgedMessages"
				@select="(value) => save('bridgedMessageNicksStyle', value)"
			/>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent} from "vue";
import dayjs from "dayjs";
import constants from "../../js/constants";
import {useStore} from "../../js/store";
import SettingCard from "./SettingCard.vue";
import SettingChoice, {type ChoiceValue} from "./SettingChoice.vue";
import SettingToggle from "./SettingToggle.vue";

export default defineComponent({
	name: "MessageSettings",
	components: {
		SettingCard,
		SettingChoice,
		SettingToggle,
	},
	setup() {
		const store = useStore();

		const save = (name: string, value: ChoiceValue) =>
			store.dispatch("settings/update", {name, value, sync: true});

		const exampleTime = computed(() => {
			const {use12hClock, showSeconds} = store.state.settings;
			const format = use12hClock
				? showSeconds
					? "msg12hWithSeconds"
					: "msg12h"
				: showSeconds
					? "msgWithSeconds"
					: "msgDefault";

			return dayjs().format(constants.timeFormats[format]);
		});

		return {
			store,
			save,
			exampleTime,
		};
	},
});
</script>

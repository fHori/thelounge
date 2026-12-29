<template>
	<div>
		<h1 class="settings-page-title">Input and typing</h1>

		<SettingCard title="Typing indicators">
			<SettingChoice
				name="typing"
				label="Typing indicators"
				description="Show when others are typing, and let them see when you are. Needs a server that supports them."
				:options="[
					{value: 'on', label: 'Send and receive'},
					{value: 'receive', label: 'Receive only'},
					{value: 'off', label: 'Off'},
				]"
				:model-value="store.state.settings.typing"
				@select="(value) => save('typing', value)"
			/>
		</SettingCard>

		<SettingCard title="Autocomplete">
			<SettingToggle
				name="autocomplete"
				label="Suggest nicks, channels and commands"
				:checked="store.state.settings.autocomplete"
			/>
			<div class="setting-row" data-setting="nickPostfix">
				<div class="setting-row-text">
					<label for="nickPostfix" class="setting-row-label"
						>Text after a completed nick</label
					>
				</div>
				<input
					id="nickPostfix"
					:value="store.state.settings.nickPostfix"
					type="text"
					name="nickPostfix"
					class="input"
					placeholder=", "
				/>
			</div>
		</SettingCard>

		<SettingCard title="Replies">
			<SettingChoice
				name="replyStyle"
				label="Reply style"
				description="Threaded replies only show as replies in clients that support them; others see the nick. Quotes show in every client. Networks without threaded replies always quote."
				:options="[
					{value: 'threaded', label: 'Threaded'},
					{value: 'quote', label: 'Quote'},
				]"
				:model-value="store.state.settings.replyStyle"
				@select="(value) => save('replyStyle', value)"
			/>
			<SettingToggle
				name="enableReplyToMessage"
				label="Quote-reply button"
				description="A button that quotes a message into your reply"
				:checked="store.state.settings.enableReplyToMessage"
			/>
			<SettingToggle
				v-if="store.state.settings.enableReplyToMessage"
				name="replyToMessagePlainText"
				label="Quote without formatting"
				description="Leave out IRC bold, colours and italics when quoting"
				:checked="store.state.settings.replyToMessagePlainText"
			/>
		</SettingCard>

		<SettingCard title="Code">
			<SettingToggle
				name="codeAsMonospace"
				label="Send code as IRC monospace"
				description="Text in `backticks` and lines in ``` blocks also go out in IRC monospace, for other clients that show it. The backticks stay. Clients without monospace may show stray characters."
				:checked="store.state.settings.codeAsMonospace"
			/>
		</SettingCard>

		<SettingCard title="Pickers">
			<SettingToggle
				name="emojiPicker"
				label="Emoji picker"
				:checked="store.state.settings.emojiPicker"
			/>
			<SettingToggle
				v-if="store.state.serverConfiguration?.gifs?.length"
				name="gifPicker"
				label="GIF picker"
				description="GIFs are sent as links"
				:checked="store.state.settings.gifPicker"
			/>
			<SettingChoice
				v-if="
					store.state.settings.gifPicker &&
					(store.state.serverConfiguration?.gifs?.length || 0) > 1
				"
				name="gifProvider"
				label="GIF search"
				:options="
					(store.state.serverConfiguration?.gifs || []).map((value) => ({
						value,
						label: gifProviderNames[value],
					}))
				"
				:model-value="
					store.state.settings.gifProvider ||
					store.state.serverConfiguration?.gifs?.[0] ||
					''
				"
				@select="(value) => save('gifProvider', value)"
			/>
			<SettingToggle
				v-if="
					(store.state.serverConfiguration?.gifs || []).some((p) =>
						stickerProviders.includes(p)
					)
				"
				name="stickerPicker"
				label="Sticker picker"
				:checked="store.state.settings.stickerPicker"
			/>
			<SettingToggle
				v-if="canSendWebp"
				name="gifWebp"
				label="Send GIFs as WebP"
				description="Uses GIPHY's or KLIPY's WebP version when it's smaller. Applies to stickers too."
				:checked="store.state.settings.gifWebp"
			/>
			<SettingToggle
				v-if="
					store.state.serverConfiguration?.gifs?.length &&
					store.state.serverConfiguration?.fileUpload &&
					store.state.settings.gifPicker
				"
				name="gifRehost"
				label="Rehost GIFs"
				description="Uploads a picked GIF to your file host (Settings → Uploads) and sends that link"
				:checked="store.state.settings.gifRehost"
			/>
			<SettingChoice
				v-if="
					store.state.serverConfiguration?.gifs?.length &&
					store.state.settings.emojiPicker &&
					(store.state.settings.gifPicker || store.state.settings.stickerPicker)
				"
				name="pickerButtons"
				label="Picker buttons"
				description="One button opens both, with tabs. Auto uses one on phones."
				:options="[
					{value: 'auto', label: 'Auto'},
					{value: 'one', label: 'One'},
					{value: 'separate', label: 'Separate'},
				]"
				:model-value="store.state.settings.pickerButtons"
				@select="(value) => save('pickerButtons', value)"
			/>
		</SettingCard>

		<SettingCard title="Shortcuts">
			<SettingToggle
				name="enableRainbowHotkey"
				label="Rainbow text with Ctrl+R"
				description="/rainbow and /rgb work either way"
				:checked="store.state.settings.enableRainbowHotkey"
			/>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent} from "vue";
import {useStore} from "../../js/store";
import SettingCard from "./SettingCard.vue";
import SettingChoice, {type ChoiceValue} from "./SettingChoice.vue";
import SettingToggle from "./SettingToggle.vue";
import {webpGifProviders, gifProviderNames, stickerProviders} from "../../../shared/types/gifs";

export default defineComponent({
	name: "InputSettings",
	components: {
		SettingCard,
		SettingChoice,
		SettingToggle,
	},
	setup() {
		const store = useStore();

		const save = (name: string, value: ChoiceValue) =>
			store.dispatch("settings/update", {name, value, sync: true});

		// Only for a provider that has WebP versions, the one the pickers use
		const canSendWebp = computed(() => {
			const {settings, serverConfiguration} = store.state;
			const offered = serverConfiguration?.gifs || [];
			const provider = offered.find((p) => p === settings.gifProvider) || offered[0];

			return (
				(settings.gifPicker || settings.stickerPicker) &&
				!!provider &&
				webpGifProviders.includes(provider)
			);
		});

		return {store, save, canSendWebp, gifProviderNames, stickerProviders};
	},
});
</script>

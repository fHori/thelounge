<template>
	<div>
		<h1 class="settings-page-title">Highlights</h1>

		<SettingCard title="Words">
			<div class="setting-row" data-setting="highlights">
				<div class="setting-row-text">
					<label for="highlights" class="setting-row-label">Also highlight</label
					><SettingHelp
						text="Words or phrases that count as a mention, separated by commas"
						:open="help === 'highlights'"
						@toggle="help = help === 'highlights' ? '' : 'highlights'"
					/>
					<div v-if="help === 'highlights'" class="setting-row-description">
						Words or phrases that count as a mention, separated by commas
					</div>
				</div>
				<input
					id="highlights"
					:value="store.state.settings.highlights"
					type="text"
					name="highlights"
					class="input"
					autocomplete="off"
					placeholder="word, some phrase"
				/>
			</div>
			<div class="setting-row" data-setting="highlightExceptions">
				<div class="setting-row-text">
					<label for="highlightExceptions" class="setting-row-label"
						>Never highlight</label
					><SettingHelp
						text="Words that never count as a mention, separated by commas"
						:open="help === 'exceptions'"
						@toggle="help = help === 'exceptions' ? '' : 'exceptions'"
					/>
					<div v-if="help === 'exceptions'" class="setting-row-description">
						Words that never count as a mention, separated by commas
					</div>
				</div>
				<input
					id="highlightExceptions"
					:value="store.state.settings.highlightExceptions"
					type="text"
					name="highlightExceptions"
					class="input"
					autocomplete="off"
					placeholder="bot, service"
				/>
			</div>
		</SettingCard>

		<SettingCard title="Users">
			<div class="setting-row" data-setting="highlightIgnoreNicks">
				<div class="setting-row-text">
					<label for="highlightIgnoreNicks" class="setting-row-label">Ignore users</label
					><SettingHelp
						text="Nicks whose messages never highlight, on every network. * and ? are wildcards."
						:open="help === 'users'"
						@toggle="help = help === 'users' ? '' : 'users'"
					/>
					<div v-if="help === 'users'" class="setting-row-description">
						Nicks whose messages never highlight, on every network. * and ? are
						wildcards.
					</div>
				</div>
				<input
					id="highlightIgnoreNicks"
					:value="store.state.settings.highlightIgnoreNicks"
					type="text"
					name="highlightIgnoreNicks"
					class="input"
					autocomplete="off"
					maxlength="2000"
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

export default defineComponent({
	name: "HighlightSettings",
	components: {
		SettingCard,
		SettingHelp,
	},
	setup() {
		return {
			store: useStore(),
			help: ref(""),
		};
	},
});
</script>

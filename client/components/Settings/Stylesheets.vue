<template>
	<div>
		<h1 class="settings-page-title">Stylesheets</h1>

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

		<SettingCard v-if="canRefresh" title="Imported CSS">
			<div class="setting-action-row" data-setting="refreshStyles">
				<div class="setting-row-text">
					<div
						v-if="feedback"
						class="feedback"
						:class="feedback.ok ? 'success' : 'error'"
						role="status"
					>
						{{ feedback.text }}
					</div>
				</div>
				<button
					type="button"
					class="btn btn-small"
					:disabled="refreshing"
					@click.prevent="refresh"
				>
					{{ refreshing ? "Refreshing…" : "Refresh" }}
				</button>
			</div>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {defineComponent, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {canRefreshStyles, refreshStyles} from "../../js/remoteStyles";
import NetworkStyles from "./NetworkStyles.vue";
import SettingCard from "./SettingCard.vue";

export default defineComponent({
	name: "StylesheetSettings",
	components: {NetworkStyles, SettingCard},
	setup() {
		const store = useStore();
		const canRefresh = ref(canRefreshStyles());
		const refreshing = ref(false);
		const feedback = ref<{ok: boolean; text: string} | null>(null);

		// An @import may have been added or removed
		watch(
			() => [store.state.settings.userStyles, store.state.settings.networkStyles],
			() => {
				canRefresh.value = canRefreshStyles();
			},
			{flush: "post"}
		);

		const refresh = async () => {
			refreshing.value = true;
			feedback.value = null;
			const ok = await refreshStyles();
			refreshing.value = false;
			feedback.value = ok
				? {ok, text: "Refreshed."}
				: {ok, text: "Some CSS couldn't be downloaded."};
		};

		return {store, canRefresh, refreshing, feedback, refresh};
	},
});
</script>

<template>
	<div>
		<h1 class="settings-page-title">Uploads</h1>

		<SettingCard title="Images">
			<SettingToggle
				name="uploadCanvas"
				label="Strip image metadata"
				description="Re-render images to remove EXIF data before uploading. May affect orientation in older browsers."
				:checked="store.state.settings.uploadCanvas"
			/>
		</SettingCard>

		<SettingCard
			v-if="store.state.serverConfiguration?.allowFileUploadBackendSelection"
			title="Where files go"
		>
			<div class="setting-row" data-setting="uploadTo">
				<div class="setting-row-text">
					<label for="uploadTo" class="setting-row-label">Upload to</label>
					<template v-if="currentUploadBackend?.supportNote">
						<p
							v-for="supportNote in currentUploadBackend.supportNote.split('\n')"
							:key="supportNote"
							class="upload-note"
						>
							{{ supportNote }}
						</p>
					</template>
				</div>
				<select
					id="uploadTo"
					:value="store.state.settings.uploadTo"
					name="uploadTo"
					class="input"
				>
					<option
						v-for="UploadProvider in UploadProviders"
						:key="UploadProvider.id"
						:value="UploadProvider.id"
					>
						{{ UploadProvider.displayName }}
					</option>
				</select>
			</div>
			<div
				v-if="currentUploadBackend?.requiresURL"
				class="setting-row"
				data-setting="uploadURL"
			>
				<div class="setting-row-text">
					<label for="uploadURL" class="setting-row-label">Upload API address</label>
				</div>
				<input
					id="uploadURL"
					:value="store.state.settings.uploadURL"
					autocomplete="off"
					type="text"
					name="uploadURL"
					class="input"
					placeholder="https://example.com/api/upload"
				/>
			</div>
			<div
				v-if="currentUploadBackend?.requiresToken"
				class="setting-row"
				data-setting="uploadToken"
			>
				<div class="setting-row-text">
					<label for="uploadToken" class="setting-row-label">API key</label>
				</div>
				<div class="password-container">
					<RevealPassword v-slot:default="slotProps">
						<input
							id="uploadToken"
							:value="store.state.settings.uploadToken"
							autocomplete="off"
							:type="slotProps.isVisible ? 'text' : 'password'"
							name="uploadToken"
							class="input"
						/>
					</RevealPassword>
				</div>
			</div>
			<div v-if="currentUploadBackend?.validTtl" class="setting-row" data-setting="uploadTTL">
				<div class="setting-row-text">
					<label for="uploadTTL" class="setting-row-label">Keep files for</label>
				</div>
				<select
					id="uploadTTL"
					:value="store.state.settings.uploadTTL"
					name="uploadTTL"
					class="input"
				>
					<option
						v-for="ttl in currentUploadBackend.validTtl"
						:key="ttl.id"
						:value="ttl.id"
					>
						{{ ttl.displayName }}
					</option>
				</select>
			</div>
			<div
				v-if="currentUploadBackend?.validTtl && store.state.settings.uploadTTL === 'custom'"
				class="setting-row"
				data-setting="uploadTTLCustom"
			>
				<div class="setting-row-text">
					<label for="uploadTTLCustom" class="setting-row-label">Seconds to keep</label>
				</div>
				<input
					id="uploadTTLCustom"
					:value="store.state.settings.uploadTTLCustom"
					type="number"
					min="1"
					step="1"
					autocomplete="off"
					name="uploadTTLCustom"
					class="input"
					placeholder="3600"
				/>
			</div>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onUpdated} from "vue";
import {useStore} from "../../js/store";
import SettingCard from "./SettingCard.vue";
import SettingToggle from "./SettingToggle.vue";
import RevealPassword from "../RevealPassword.vue";
import {UploadProviders} from "../../../shared/upload-providers";

export default defineComponent({
	name: "UploadSettings",
	components: {
		SettingCard,
		SettingToggle,
		RevealPassword,
	},
	setup() {
		const store = useStore();

		const currentUploadBackend = computed(() => {
			return UploadProviders.find((b) => b.id === store.state.settings.uploadTo);
		});

		onUpdated(() => {
			if (
				!currentUploadBackend.value?.validTtl?.find(
					(ttl) => ttl.id === store.state.settings.uploadTTL
				)
			) {
				store.state.settings.uploadTTL =
					currentUploadBackend.value?.validTtl?.find((ttl) => ttl.default === true)?.id ??
					"";
			}
		});

		return {
			store,
			UploadProviders,
			currentUploadBackend,
		};
	},
});
</script>

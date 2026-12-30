<template>
	<component
		:is="canEdit ? 'button' : 'div'"
		v-if="name"
		class="settings-user"
		:type="canEdit ? 'button' : undefined"
		@click="edit"
	>
		<span class="settings-user-picture" aria-hidden="true">
			<img v-if="picture" :src="picture" alt="" />
			<template v-else>{{ initialsFor(name) }}</template>
		</span>
		<span class="settings-user-names">
			<span class="settings-user-name">{{ name }}</span>
			<span class="settings-user-about">{{ canEdit ? "Edit account" : network?.name }}</span>
		</span>
	</component>
</template>

<script lang="ts">
import {computed, defineComponent} from "vue";
import {useRouter} from "vue-router";
import {avatarUrl, initialsFor} from "../../js/avatars";
import storage from "../../js/localStorage";
import {useStore} from "../../js/store";

// Over the settings menu: who you are on the network you were last on, or your account's
// name without one. Opens the account page; public mode has none.
export default defineComponent({
	name: "SettingsMenuUser",
	emits: ["navigate"],
	setup(props, {emit}) {
		const store = useStore();
		const router = useRouter();
		const network = computed(
			() =>
				(store.state.activeChannel ?? store.state.lastActiveChannel)?.network ??
				store.state.networks[0]
		);
		const canEdit = computed(() => !store.state.serverConfiguration?.public);
		const name = computed(
			() => network.value?.nick || (canEdit.value ? storage.get("user") : "") || ""
		);
		const picture = computed(() => avatarUrl(network.value?.uuid, network.value?.nick));

		const edit = () => {
			if (canEdit.value) {
				emit("navigate");
				void router.push("/settings/account");
			}
		};

		return {network, canEdit, name, picture, initialsFor, edit};
	},
});
</script>

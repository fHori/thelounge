<template>
	<div v-if="networks.length" class="network-styles" @change.stop>
		<div v-if="!network" class="setting-row" data-setting="networkStyles">
			<div class="setting-row-text">
				<label for="network-styles-network" class="setting-row-label">Network</label
				><SettingHelp :text="help" :open="helpOpen" @toggle="helpOpen = !helpOpen" />
				<div v-if="helpOpen" class="setting-row-description">{{ help }}</div>
			</div>
			<select id="network-styles-network" v-model="selected" class="input">
				<option v-for="n in networks" :key="n.uuid" :value="n.uuid">
					{{ n.name }}{{ styles[n.uuid] ? " •" : "" }}
				</option>
			</select>
		</div>
		<div class="setting-block">
			<label for="network-styles-input" class="sr-only">Stylesheet for this network</label>
			<textarea
				id="network-styles-input"
				:value="current?.css ?? ''"
				class="input"
				placeholder="/* CSS for this network */"
				@change="setCss(($event.target as HTMLTextAreaElement).value)"
			/>
		</div>
		<SettingToggle
			name="networkStylesReplace"
			label="Replace Custom stylesheet"
			description="Leave out the main Custom stylesheet while this network is open, instead of adding to it."
			:checked="!!current?.replace"
			:disabled="!current"
			@change="setReplace(($event.target as HTMLInputElement).checked)"
		/>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {parseNetworkStyles, serializeNetworkStyles} from "../../js/networkStyles";
import SettingHelp from "./SettingHelp.vue";
import SettingToggle from "./SettingToggle.vue";

export default defineComponent({
	name: "NetworkStyles",
	components: {SettingHelp, SettingToggle},
	props: {
		// Fixed to one network (the edit-network window); without it, a picker
		network: {type: String, default: ""},
	},
	setup(props) {
		const store = useStore();
		const helpOpen = ref(false);
		const help =
			"Extra CSS that applies only while a channel of this network is open. Networks with a stylesheet are marked •.";

		const networks = computed(() =>
			store.state.networks.map((network) => ({uuid: network.uuid, name: network.name}))
		);
		const styles = computed(() => parseNetworkStyles(store.state.settings.networkStyles));

		// Start on the network that's open
		const selected = ref(
			props.network ||
				store.state.activeChannel?.network.uuid ||
				store.state.networks[0]?.uuid ||
				""
		);

		watch(
			() => props.network,
			(uuid) => {
				if (uuid) {
					selected.value = uuid;
				}
			}
		);

		watch(networks, (list) => {
			if (!props.network && !list.some((network) => network.uuid === selected.value)) {
				selected.value = list[0]?.uuid ?? "";
			}
		});

		const current = computed(() => styles.value[selected.value]);

		const save = (css: string, replace: boolean) => {
			// Networks that have since been removed are dropped too
			const all = Object.fromEntries(
				Object.entries({...styles.value, [selected.value]: {css, replace}}).filter(
					([uuid]) => networks.value.some((network) => network.uuid === uuid)
				)
			);
			void store.dispatch("settings/update", {
				name: "networkStyles",
				value: serializeNetworkStyles(all),
				sync: true,
			});
		};

		const setCss = (css: string) => save(css, !!current.value?.replace);

		const setReplace = (replace: boolean) => {
			if (current.value) {
				save(current.value.css, replace);
			}
		};

		return {help, helpOpen, networks, styles, selected, current, setCss, setReplace};
	},
});
</script>

<template>
	<template v-for="reg in registrations" :key="reg.id">
		<component :is="reg.component" v-bind="views" />
	</template>
</template>

<script lang="ts">
import {computed, defineComponent, getCurrentInstance, onErrorCaptured, PropType} from "vue";
import {channelView, networkView} from "../js/themeView";
import type {ClientChan, ClientNetwork} from "../js/types";
import {removeRegistration, slots, type SlotName} from "../js/themeModules";

/** Where theme client modules' components go (see js/themeModules.ts). */
export default defineComponent({
	name: "ThemeSlot",
	props: {
		name: {type: String as PropType<SlotName>, required: true},
		props: {
			type: Object as PropType<{network?: ClientNetwork | null; channel?: ClientChan}>,
			default: () => ({}),
		},
	},
	setup(p) {
		const registrations = computed(() => slots.get(p.name) || []);

		// Modules get read-only views
		const views = computed(() => ({
			...("network" in p.props
				? {network: p.props.network ? networkView(p.props.network) : null}
				: {}),
			...(p.props.channel ? {channel: channelView(p.props.channel)} : {}),
		}));

		const self = getCurrentInstance();

		// A component that throws, itself or something inside it, is taken out;
		// the rest of the page carries on
		onErrorCaptured((err, instance) => {
			let failed = instance?.$ ?? null;

			while (failed && failed.parent !== self) {
				failed = failed.parent;
			}

			const reg = registrations.value.find((r) => r.id === failed?.vnode.key);
			// eslint-disable-next-line no-console
			console.error(`Theme slot ${p.name}: a component failed and was removed`, err);

			if (reg) {
				removeRegistration(p.name, reg.id);
			}

			return false;
		});

		return {registrations, views};
	},
});
</script>

<template>
	<div>
		<h1 class="settings-page-title">Experimental</h1>

		<SettingCard title="Features">
			<p v-if="!store.state.settings.syncSettings" class="setting-section-intro">
				Turn on Sync settings (Account) for these to reach the server.
			</p>
			<SettingToggle
				v-for="feature in features"
				:key="feature.key"
				:name="feature.key"
				:label="feature.label"
				:description="feature.description"
				:checked="store.state.settings[feature.key] === true"
			>
				<div class="setting-row-description">{{ noteFor(feature) }}</div>
			</SettingToggle>
			<p v-if="!features.length" class="setting-section-intro">Nothing to try right now.</p>
		</SettingCard>

		<SettingCard title="Connections">
			<div v-for="network in store.state.networks" :key="network.uuid" class="setting-row">
				<div class="setting-row-text">
					<div class="setting-row-label">{{ network.name }}</div>
				</div>
				<div class="setting-row-description">{{ softwareOf(network) }}</div>
			</div>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {useStore} from "../../js/store";
import type {ClientNetwork} from "../../js/types";
import SettingCard from "./SettingCard.vue";
import SettingToggle from "./SettingToggle.vue";
import {experimentalFeatures, type ExperimentalFeature} from "../../../shared/experimental";

export default defineComponent({
	name: "ExperimentalSettings",
	components: {
		SettingCard,
		SettingToggle,
	},
	setup() {
		const store = useStore();

		const offeredBy = (caps: string[]) => {
			const connected = store.state.networks.filter((network) => network.status.connected);
			const names = (offers: boolean) =>
				connected
					.filter(
						(network) =>
							caps.some((cap) =>
								network.serverOptions.availableCaps?.includes(cap)
							) === offers
					)
					.map((network) => network.name);
			const offering = names(true);
			const missing = names(false);

			if (!offering.length) {
				return "No network offers it.";
			}

			// Whichever list is shorter
			if (offering.length > 1 && missing.length < offering.length) {
				return missing.length
					? `Offered by every network except ${missing.join(", ")}.`
					: "Offered by every network.";
			}

			return `Offered by ${offering.join(", ")}.`;
		};

		const noteFor = (feature: ExperimentalFeature) =>
			[
				feature.caps?.length ? offeredBy(feature.caps) : "",
				feature.applies === "reconnect" ? "Applies on reconnect." : "",
			]
				.filter(Boolean)
				.join(" ");

		const softwareOf = (network: ClientNetwork) => {
			if (!network.status.connected) {
				return "Not connected";
			}

			const {bouncer, server} = network.serverOptions.software ?? {};
			const bouncerName = bouncer === "znc" ? "ZNC" : bouncer;

			if (bouncerName && server) {
				return `${bouncerName} → ${server}`;
			}

			return bouncerName || server || "Unknown";
		};

		return {
			store,
			features: experimentalFeatures,
			noteFor,
			softwareOf,
		};
	},
});
</script>

<template>
	<div id="bouncer-settings" @change.stop>
		<h1 class="settings-page-title">Bouncers</h1>
		<p class="settings-page-intro">Add a Soju or ZNC bouncer to sync its networks.</p>

		<section
			v-for="bouncer in bouncers"
			:id="`bouncer-${bouncer.uuid}`"
			:key="bouncer.uuid"
			class="setting-section"
		>
			<h2 class="setting-section-title bouncer-title">
				<span>{{ bouncer.name }}</span>
				<span :class="['bouncer-status', `status-${bouncer.status}`]">
					{{ statusLabel(bouncer.status) }}
				</span>
				<router-link
					class="btn btn-small btn-go"
					:to="{name: 'BouncerEdit', params: {uuid: bouncer.uuid}}"
				>
					Manage
				</router-link>
			</h2>
			<div class="setting-section-body">
				<div v-if="bouncer.error" class="setting-row bouncer-error">
					{{ bouncer.error }}
				</div>
				<div class="setting-row">
					<div class="setting-row-text">
						<label :for="`bouncer-auto-${bouncer.uuid}`" class="setting-row-label"
							>Add new networks automatically</label
						>
					</div>
					<div class="setting-toggle">
						<input
							:id="`bouncer-auto-${bouncer.uuid}`"
							:checked="bouncer.syncMode !== 'manual'"
							type="checkbox"
							@change="setAutoAdd(bouncer, $event)"
						/>
						<div class="toggle-track"><div class="toggle-thumb" /></div>
					</div>
				</div>
			</div>
			<div class="bouncer-subtitle" role="heading" aria-level="3">Networks</div>
			<div class="setting-section-body">
				<div v-for="net in bouncer.discoveredNetworks" :key="net.netId" class="setting-row">
					<div class="setting-row-text">
						<label
							:for="`bouncer-net-${bouncer.uuid}-${net.netId}`"
							class="setting-row-label"
							>{{ net.name }}</label
						>
						<div
							v-if="net.host && net.host.toLowerCase() !== net.name.toLowerCase()"
							class="setting-row-description"
						>
							{{ net.host }}
						</div>
					</div>
					<router-link
						v-if="bouncer.status === 'connected'"
						class="btn btn-small btn-go bouncer-net-edit"
						:aria-label="`Edit ${net.name}`"
						:to="{
							name: 'BouncerNetworkEdit',
							params: {bouncer: bouncer.uuid, netId: net.netId},
						}"
					>
						Edit
					</router-link>
					<div class="setting-toggle">
						<input
							:id="`bouncer-net-${bouncer.uuid}-${net.netId}`"
							:checked="net.added"
							type="checkbox"
							@change="setNetworkAdded(bouncer, net.netId, $event)"
						/>
						<div class="toggle-track"><div class="toggle-thumb" /></div>
					</div>
				</div>
				<div v-if="bouncer.discoveredNetworks.length === 0" class="setting-section-intro">
					No networks yet
				</div>
			</div>
		</section>

		<p v-if="bouncers.length === 0" class="bouncer-empty">No bouncers yet</p>
		<router-link class="btn btn-small btn-go" :to="{name: 'BouncerAdd'}">
			Add bouncer
		</router-link>
	</div>
</template>

<style>
#bouncer-settings .bouncer-title {
	display: flex;
	align-items: center;
	gap: 10px;
}

#bouncer-settings .bouncer-title .btn {
	margin: 0 0 0 auto;
}

#bouncer-settings .bouncer-status {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	font-weight: 500;
	color: var(--body-color-muted);
}

#bouncer-settings .bouncer-status::before {
	content: "";
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: currentcolor;
}

#bouncer-settings .bouncer-status.status-connected::before {
	background: #46a046;
}

#bouncer-settings .bouncer-status.status-error {
	color: var(--error-color, #e05252);
}

#bouncer-settings .bouncer-subtitle {
	font-size: 11px;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--body-color-muted);
	margin: 20px 0 8px;
}

#bouncer-settings .bouncer-error {
	font-size: 13px;
	color: var(--error-color, #e05252);
}

#bouncer-settings .bouncer-net-edit {
	margin: 0 -12px 0 0;
}

#bouncer-settings .bouncer-empty {
	margin: 0 0 16px;
	color: var(--body-color-muted);
}
</style>

<script lang="ts">
import {computed, defineComponent, nextTick, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import eventbus from "../../js/eventbus";
import socket from "../../js/socket";
import {useStore} from "../../js/store";
import type {BouncerStatus, SharedBouncer} from "../../../shared/types/bouncer";

export default defineComponent({
	name: "BouncerSettings",
	setup() {
		const route = useRoute();
		const router = useRouter();
		const store = useStore();
		const bouncers = computed(() => store.state.bouncers);

		const applyQuery = () => {
			const q = route.query;

			// Older links: adding and managing a bouncer have their own screens now
			if (typeof q.edit === "string") {
				void router.replace({name: "BouncerEdit", params: {uuid: q.edit}});
				return;
			}

			if (typeof q.host === "string") {
				void router.replace({name: "BouncerAdd", query: q});
				return;
			}

			// From a breadcrumb: bring that bouncer's card into view
			if (typeof q.show === "string") {
				const id = `bouncer-${q.show}`;
				void nextTick(() =>
					document
						.getElementById(id)
						?.scrollIntoView({block: "start", behavior: "smooth"})
				);
			}
		};

		watch(() => route.query, applyQuery, {immediate: true});

		const statusLabel = (status: BouncerStatus) => {
			switch (status) {
				case "connected":
					return "Connected";
				case "connecting":
					return "Connecting";
				case "error":
					return "Error";
				default:
					return "Disconnected";
			}
		};

		const setNetworkAdded = (bouncer: SharedBouncer, netId: string, event: Event) => {
			const input = event.target as HTMLInputElement;
			const emit = () =>
				socket.emit(input.checked ? "bouncer:attach-network" : "bouncer:detach-network", {
					bouncerUuid: bouncer.uuid,
					netId,
				});
			const network = store.state.networks.find(
				(n) => n.bouncerUuid === bouncer.uuid && n.bouncerNetId === netId
			);

			// Switching off a network you're connected to closes it here
			if (input.checked || !network?.status.connected) {
				emit();
				return;
			}

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Remove network",
					text: `You're connected to ${network.name}. Remove it here? Nothing is deleted on the bouncer.`,
					button: "Remove network",
				},
				(result: boolean) => {
					if (result) {
						emit();
					} else {
						input.checked = true;
					}
				}
			);
		};

		const setAutoAdd = (bouncer: SharedBouncer, event: Event) => {
			const auto = (event.target as HTMLInputElement).checked;
			socket.emit("bouncer:edit", {uuid: bouncer.uuid, syncMode: auto ? "auto" : "manual"});
		};

		return {
			bouncers,
			statusLabel,
			setNetworkAdded,
			setAutoAdd,
		};
	},
});
</script>

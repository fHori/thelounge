<template>
	<div id="connect" class="window user-action-window" role="tabpanel" aria-label="User action">
		<div class="header settings-header">
			<SidebarToggle />
			<SettingsCrumbs :crumbs="crumbs" />
		</div>
		<div class="settings-shell">
			<nav class="settings-nav network-menu" aria-label="Action sections">
				<ul>
					<li class="settings-nav-group" aria-hidden="true">Action</li>
					<li v-for="section in sections" :key="section.id">
						<button
							type="button"
							:class="[
								'network-section-' + section.icon,
								{active: activeSection === section.id},
							]"
							:aria-current="activeSection === section.id ? 'true' : undefined"
							@click="jumpTo(section.id)"
						>
							{{ section.name }}
						</button>
					</li>
				</ul>
			</nav>
			<div ref="windowEl" class="settings-page">
				<form
					v-if="draft"
					class="settings-page-inner network-form"
					method="post"
					action=""
					@submit.prevent="onSubmit"
				>
					<h1 class="title settings-page-title">
						{{ isNew ? "Add action" : `Edit ${title}` }}
					</h1>
					<UserActionForm
						:key="draft.id"
						ref="formEl"
						:draft="draft"
						:networks="networks"
						@cancel="backToList"
					/>

					<div v-if="errorMessage" class="error">{{ errorMessage }}</div>
					<div
						class="network-form-actions user-action-form-actions"
						:class="{'with-remove': !isNew}"
					>
						<button
							v-if="!isNew"
							type="button"
							class="btn btn-danger user-action-remove"
							@click="confirmRemove"
						>
							Delete action
						</button>
						<button type="button" class="btn" @click="backToList">Cancel</button>
						<button type="submit" class="btn">{{ isNew ? "Add" : "Save" }}</button>
					</div>
				</form>
				<div v-else class="settings-page-inner network-form">
					<h1 class="title settings-page-title">User action</h1>
					<p>This action doesn't exist anymore.</p>
				</div>
			</div>
		</div>
	</div>
</template>

<style>
/* The section icons; NetworkForm.vue has the same rule, but may not be loaded */
#connect .user-action-window .network-menu button::before {
	font: normal normal 900 13px/1 "Font Awesome 7 Pro";
}

#connect .network-section-ua-action::before {
	content: "\f0e7"; /* bolt */
}

#connect .network-section-ua-steps::before {
	content: "\f03a"; /* list */
}

#connect .user-action-form-actions {
	gap: 10px;
	margin-top: 26px;
}

/* Destructive, so red and on its own at the left */
#connect .network-form-actions .user-action-remove {
	margin-right: auto;
}

/* Phones: full-width buttons, Save on top and Delete at the bottom */
@media screen and (width <= 768px) {
	#connect .user-action-form-actions.with-remove {
		flex-direction: column-reverse;
		align-items: stretch;
		gap: 18px;
	}

	#connect .network-form-actions .user-action-remove {
		margin: 0;
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {useRoute, useRouter} from "vue-router";
import SidebarToggle from "../SidebarToggle.vue";
import SettingsCrumbs, {type Crumb} from "../SettingsCrumbs.vue";
import UserActionForm from "../Settings/UserActionForm.vue";
import eventbus from "../../js/eventbus";
import {useStore} from "../../js/store";
import {
	newActionId,
	parseUserActions,
	serializeUserActions,
	templateLabel,
} from "../../js/userActions";
import {isValidUserActions, type UserAction} from "../../../shared/userActions";

const sections = [
	{id: "action", name: "Action", icon: "ua-action"},
	{id: "steps", name: "Steps", icon: "ua-steps"},
];

// Add or edit one user action, like the bouncer and network windows
export default defineComponent({
	name: "UserActionEdit",
	components: {SidebarToggle, SettingsCrumbs, UserActionForm},
	setup() {
		const route = useRoute();
		const router = useRouter();
		const store = useStore();

		const isNew = computed(() => route.name === "UserActionAdd");
		const data = computed(() => parseUserActions(store.state.settings.userActions));

		const blank = (): UserAction => ({
			id: newActionId(),
			label: "",
			networks: [],
			steps: [{kind: "send", to: "", text: ""}],
		});

		// A new action gets one id for as long as this screen is open
		const newDraft = blank();
		// Kept when another device deletes the action meanwhile, so the edit
		// isn't lost: saving adds it back
		let lastFound: UserAction | null = null;
		const draft = computed<UserAction | null>(() => {
			if (isNew.value) {
				return newDraft;
			}

			const id = String(route.params.id);
			const found = data.value.actions.find((a) => a.id === id);

			if (found) {
				lastFound = found;
			}

			return found ?? (lastFound?.id === id ? lastFound : null);
		});

		const title = computed(() => (draft.value ? templateLabel(draft.value) : ""));
		const crumbs = computed<Crumb[]>(() => [
			{label: "User actions", to: {name: "User actions"}},
			{label: isNew.value ? "New action" : title.value || "Action"},
		]);

		const networks = computed(() =>
			store.state.networks.map((network) => ({uuid: network.uuid, name: network.name}))
		);

		const formEl = ref<{result: () => UserAction} | null>(null);
		const windowEl = ref<HTMLElement | null>(null);
		const activeSection = ref("action");
		const errorMessage = ref("");

		const jumpTo = (id: string) => {
			activeSection.value = id;
			const el = document.getElementById("section-" + id);
			const root = windowEl.value;

			if (el && root) {
				root.scrollTo({top: el.offsetTop - root.offsetTop - 16, behavior: "smooth"});
			}
		};

		const backToList = () => {
			void router.push({name: "User actions"});
		};

		// Saved against the list as it is now, which another device may have changed
		const write = (list: UserAction[]) => {
			const value = serializeUserActions({...data.value, actions: list});

			if (!isValidUserActions(value)) {
				errorMessage.value = "Too large to save";
				return false;
			}

			void store.dispatch("settings/update", {name: "userActions", value, sync: true});
			return true;
		};

		const onSubmit = () => {
			const action = formEl.value?.result();

			if (!action) {
				return;
			}

			const saved = data.value.actions;
			// An action another device deleted meanwhile is added back
			const list = saved.some((a) => a.id === action.id)
				? saved.map((a) => (a.id === action.id ? action : a))
				: [...saved, action];

			if (write(list)) {
				backToList();
			}
		};

		const confirmRemove = () => {
			const action = draft.value;

			if (!action) {
				return;
			}

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Delete action",
					text: `Delete "${title.value}"?`,
					button: "Delete",
				},
				(result: boolean) => {
					if (result && write(data.value.actions.filter((a) => a.id !== action.id))) {
						backToList();
					}
				}
			);
		};

		return {
			activeSection,
			backToList,
			confirmRemove,
			crumbs,
			draft,
			errorMessage,
			formEl,
			isNew,
			jumpTo,
			networks,
			onSubmit,
			sections,
			title,
			windowEl,
		};
	},
});
</script>

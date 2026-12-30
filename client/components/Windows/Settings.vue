<template>
	<div id="settings" class="window" role="tabpanel" aria-label="Settings">
		<div class="header settings-header" :class="{'on-page': !showMenu}">
			<SidebarToggle />
			<button
				type="button"
				class="settings-back"
				aria-label="All settings"
				@click="showMenu = true"
			>
				‹
			</button>
			<span class="title">Settings</span>
			<div class="settings-search">
				<input
					ref="searchInput"
					v-model="query"
					type="search"
					placeholder="Find a setting"
					aria-label="Find a setting"
					@keydown.esc="query = ''"
					@keydown.enter.prevent="openResult(results[0])"
				/>
				<kbd v-if="!query" aria-hidden="true">/</kbd>
			</div>
		</div>
		<ThemeSlot name="settings.top" />
		<div class="settings-shell" :class="{'show-menu': showMenu && !query}">
			<MenuUser @navigate="onNavigate" />
			<Navigation
				:pages="pages"
				base="/settings"
				label="Settings pages"
				:sections="query ? [] : sections"
				:current-section="currentSection"
				@navigate="onNavigate"
				@section="showSection"
			>
				<template v-if="canLogOut" v-slot:items>
					<li>
						<button type="button" class="icon-log-out" @click="logOut">Log out</button>
					</li>
				</template>
				<MenuFoot />
			</Navigation>
			<div ref="pageEl" class="settings-page">
				<div class="settings-page-inner">
					<div v-if="query">
						<h1 class="settings-page-title">Results</h1>
						<div class="setting-section-body settings-results">
							<ul v-if="results.length" class="setting-results-list">
								<li v-for="entry in results" :key="entry.page + entry.label">
									<button type="button" @click="openResult(entry)">
										<div class="setting-row-label">{{ entry.label }}</div>
										<div class="setting-row-description">
											{{ pageNameOf(entry.page) }}
										</div>
									</button>
								</li>
							</ul>
							<p v-else class="setting-section-intro">No settings match.</p>
						</div>
					</div>
					<form
						v-show="!query"
						ref="settingsForm"
						autocomplete="off"
						@change="onChange"
						@submit.prevent
					>
						<router-view></router-view>
					</form>
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import SidebarToggle from "../SidebarToggle.vue";
import Navigation from "../Settings/Navigation.vue";
import MenuFoot from "../Settings/MenuFoot.vue";
import MenuUser from "../Settings/MenuUser.vue";
import Auth from "../../js/auth";
import eventbus from "../../js/eventbus";
import socket from "../../js/socket";
import {useStore} from "../../js/store";
import ThemeSlot from "../ThemeSlot.vue";
import {usePageSections} from "../../js/hooks/use-page-sections";
import {searchSettings, settingsPages, type SettingsEntry} from "../../js/helpers/settingsPages";

export default defineComponent({
	name: "Settings",
	components: {
		SidebarToggle,
		Navigation,
		MenuFoot,
		MenuUser,
		ThemeSlot,
	},
	setup() {
		const store = useStore();
		const route = useRoute();
		const router = useRouter();

		const query = ref("");
		const searchInput = ref<HTMLInputElement | null>(null);
		const pageEl = ref<HTMLElement | null>(null);
		const {sections, currentSection, showSection} = usePageSections(pageEl);

		const currentPath = () => (route.path.split("/settings")[1] ?? "").replace(/^\/|\/$/g, "");

		// On a phone the menu is a page of its own: shown when opening
		// /settings itself, hidden once a page is picked
		const showMenu = ref(currentPath() === "");

		const pageNameOf = (path: string) =>
			settingsPages().find((p) => p.path === path)?.name ?? "Settings";

		const results = computed(() => searchSettings(query.value));
		const pages = computed(() => settingsPages());

		// Public mode has no accounts
		const canLogOut = computed(() => !store.state.serverConfiguration?.public);

		const logOut = () => {
			eventbus.emit(
				"confirm-dialog",
				{
					title: "Log out",
					text: "Log out of this browser? Your networks stay connected.",
					button: "Log out",
				},
				(confirmed: boolean) => {
					if (confirmed) {
						socket.emit("sign-out");
						Auth.signout();
					}
				}
			);
		};

		const onNavigate = () => {
			showMenu.value = false;
			query.value = "";
		};

		watch(
			() => route.path,
			() => {
				pageEl.value?.scrollTo(0, 0);
			}
		);

		const openResult = async (entry?: SettingsEntry) => {
			if (!entry) {
				return;
			}

			query.value = "";
			showMenu.value = false;
			await router.push("/settings/" + entry.page);
			await nextTick();

			if (!entry.setting) {
				return;
			}

			const row = pageEl.value?.querySelector<HTMLElement>(
				`[data-setting="${entry.setting}"]`
			);

			if (row) {
				row.scrollIntoView({block: "center"});
				row.classList.remove("setting-flash");
				void row.offsetWidth;
				row.classList.add("setting-flash");
				row.querySelector<HTMLElement>("input, select, textarea")?.focus({
					preventScroll: true,
				});
			}
		};

		// "/" jumps to the search box, unless typing somewhere already
		const onKeydown = (e: KeyboardEvent) => {
			const target = e.target as HTMLElement;

			if (
				e.key === "/" &&
				!e.ctrlKey &&
				!e.metaKey &&
				!e.altKey &&
				!target.closest("input, textarea, select, [contenteditable]")
			) {
				e.preventDefault();
				searchInput.value?.focus();
			}
		};

		onMounted(() => document.addEventListener("keydown", onKeydown));
		onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown));

		const onChange = (event: Event) => {
			const ignore = ["old_password", "new_password", "verify_password"];

			const name = (event.target as HTMLInputElement).name;

			if (!name || ignore.includes(name)) {
				return;
			}

			let value: boolean | string;

			if ((event.target as HTMLInputElement).type === "checkbox") {
				value = (event.target as HTMLInputElement).checked;
			} else {
				value = (event.target as HTMLInputElement).value;
			}

			void store.dispatch("settings/update", {name, value, sync: true});
		};

		return {
			query,
			searchInput,
			pageEl,
			showMenu,
			sections,
			currentSection,
			showSection,
			pageNameOf,
			pages,
			results,
			canLogOut,
			logOut,
			onNavigate,
			openResult,
			onChange,
		};
	},
});
</script>

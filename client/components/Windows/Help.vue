<template>
	<div id="help" class="window" role="tabpanel" aria-label="Help">
		<div class="header settings-header" :class="{'on-page': !showMenu}">
			<SidebarToggle />
			<button
				type="button"
				class="settings-back"
				aria-label="All help pages"
				@click="showMenu = true"
			>
				‹
			</button>
			<span class="title">Help</span>
		</div>
		<ThemeSlot name="help.top" />
		<div class="settings-shell" :class="{'show-menu': showMenu}">
			<Navigation
				:pages="pages"
				base="/help"
				label="Help pages"
				:sections="sections"
				:current-section="currentSection"
				@navigate="showMenu = false"
				@section="showSection"
			/>
			<div ref="pageEl" class="settings-page">
				<div class="settings-page-inner">
					<router-view></router-view>
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import {useRoute} from "vue-router";
import SidebarToggle from "../SidebarToggle.vue";
import Navigation from "../Settings/Navigation.vue";
import {helpPages} from "../../js/helpers/helpPages";
import ThemeSlot from "../ThemeSlot.vue";
import {usePageSections} from "../../js/hooks/use-page-sections";

export default defineComponent({
	name: "Help",
	components: {
		SidebarToggle,
		Navigation,
		ThemeSlot,
	},
	setup() {
		const route = useRoute();
		const pageEl = ref<HTMLElement | null>(null);
		const {sections, currentSection, showSection} = usePageSections(pageEl);
		const pages = computed(() => helpPages());

		// On a phone the menu is a page of its own, as in Settings
		const showMenu = ref((route.path.split("/help")[1] ?? "").replace(/^\/|\/$/g, "") === "");

		watch(
			() => route.path,
			() => {
				pageEl.value?.scrollTo(0, 0);
			}
		);

		return {pageEl, pages, showMenu, sections, currentSection, showSection};
	},
});
</script>

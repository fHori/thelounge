<template>
	<nav class="settings-nav" aria-label="Settings pages">
		<ul>
			<template v-for="(page, i) in pages" :key="page.path">
				<li
					v-if="i === 0 || pages[i - 1].group !== page.group"
					class="settings-nav-group"
					aria-hidden="true"
				>
					{{ page.group }}
				</li>
				<li>
					<button
						type="button"
						:class="['icon-' + page.icon, {active: isActive(page.path)}]"
						:aria-current="isActive(page.path) ? 'page' : undefined"
						@click="open(page.path)"
					>
						{{ page.name }}
						<span class="chevron" aria-hidden="true">›</span>
					</button>
				</li>
			</template>
		</ul>
	</nav>
</template>

<script lang="ts">
import {computed, defineComponent} from "vue";
import {useRoute, useRouter} from "vue-router";
import {settingsPages} from "../../js/helpers/settingsPages";

export default defineComponent({
	name: "SettingsNavigation",
	emits: ["navigate"],
	setup(props, {emit}) {
		const route = useRoute();
		const router = useRouter();
		const pages = computed(() => settingsPages());

		const current = computed(() =>
			(route.path.split("/settings")[1] ?? "").replace(/^\/|\/$/g, "")
		);

		const isActive = (path: string) => current.value === path;

		const open = (path: string) => {
			emit("navigate");
			void router.push("/settings/" + path);
		};

		return {pages, isActive, open};
	},
});
</script>

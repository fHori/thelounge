<template>
	<nav class="settings-nav" :aria-label="label">
		<ul>
			<template v-for="(page, i) in pages" :key="page.path">
				<template v-if="i === 0 || pages[i - 1].group !== page.group">
					<li v-if="page.group" class="settings-nav-group" aria-hidden="true">
						{{ page.group }}
					</li>
					<li v-else class="settings-nav-divider" aria-hidden="true"></li>
				</template>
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
					<Transition name="settings-nav-unfold">
						<div
							v-if="sections.length > 1 && isActive(page.path)"
							class="settings-nav-unfold"
						>
							<ul class="settings-nav-sections">
								<li v-for="(section, index) in sections" :key="index">
									<button
										type="button"
										:class="{active: index === currentSection}"
										:aria-current="
											index === currentSection ? 'location' : undefined
										"
										@click="$emit('section', index)"
									>
										{{ section.title }}
									</button>
								</li>
							</ul>
						</div>
					</Transition>
				</li>
			</template>
			<slot name="items" />
		</ul>
		<slot />
	</nav>
</template>

<script lang="ts">
import {computed, defineComponent, type PropType} from "vue";
import {useRoute, useRouter} from "vue-router";
import type {SettingsPage} from "../../js/helpers/settingsPages";

export default defineComponent({
	name: "SettingsNavigation",
	// Also Help's menu: the pages, and the route they live under
	props: {
		pages: {type: Array as PropType<SettingsPage[]>, required: true},
		base: {type: String, required: true},
		label: {type: String, required: true},
		// The open page's sections, listed under it
		sections: {type: Array as PropType<{title: string}[]>, default: () => []},
		currentSection: {type: Number, default: 0},
	},
	emits: ["navigate", "section"],
	setup(props, {emit}) {
		const route = useRoute();
		const router = useRouter();

		const current = computed(() =>
			(route.path.split(props.base)[1] ?? "").replace(/^\/|\/$/g, "")
		);

		const isActive = (path: string) => current.value === path;

		const open = (path: string) => {
			emit("navigate");
			void router.push(props.base + "/" + path);
		};

		return {isActive, open};
	},
});
</script>

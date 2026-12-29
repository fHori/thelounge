<template>
	<div>
		<h1 class="settings-page-title">Plugins and themes</h1>

		<p v-if="updates.length > 0" class="help-package-updates">
			Run <code>thelounge upgrade</code> on the server to update.
		</p>

		<template v-for="group in groups" :key="group.title">
			<h2>{{ group.title }}</h2>
			<ul class="help-packages">
				<li v-for="item in group.items" :key="item.name" class="help-package">
					<span
						v-if="item.palette"
						class="help-package-icon theme-preview"
						aria-hidden="true"
					>
						<b :style="{background: item.palette.side}" />
						<i :style="{background: item.palette.window}">
							<u :style="{width: '80%', background: item.palette.line}" />
							<u :style="{width: '60%', background: item.palette.line}" />
							<u :style="{width: '40%', background: item.palette.accent}" />
						</i>
					</span>
					<span
						v-else
						:class="['help-package-icon', {'is-command': item.commands.length > 0}]"
						aria-hidden="true"
					/>
					<div class="help-package-body">
						<div class="help-package-title">
							<span class="help-package-name" :title="item.name">{{
								item.title
							}}</span>
							<span v-if="item.active" class="help-package-tag is-active"
								>In use</span
							>
							<span v-if="item.updatable" class="help-package-tag is-update"
								>Update available</span
							>
							<template v-if="item.upstream">
								<span class="help-package-tag">4.x</span>
								<SettingHelp
									:text="upstreamHelp"
									:open="openHelp === item.name"
									@toggle="openHelp = openHelp === item.name ? '' : item.name"
								/>
							</template>
						</div>
						<p v-if="openHelp === item.name" class="help-package-note">
							{{ upstreamHelp }}
						</p>
						<p v-if="item.description" class="help-package-description">
							{{ item.description }}
						</p>
						<p v-if="item.commands.length > 0" class="help-package-commands">
							<code v-for="command in item.commands" :key="command"
								>/{{ command }}</code
							>
						</p>
						<p class="help-package-meta">
							<span>{{ item.version }}</span>
							<span v-if="item.author">by {{ item.author }}</span>
							<a
								v-if="item.url"
								:href="item.url"
								target="_blank"
								rel="noopener noreferrer"
								>{{ item.site }}</a
							>
						</p>
					</div>
				</li>
			</ul>
		</template>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onMounted, ref} from "vue";
import socket from "../../js/socket";
import {useStore} from "../../js/store";
import {packageThemes, packageTitle} from "../../js/helpers/installedPackages";
import {themePalette} from "../../js/helpers/themePalette";
import SettingHelp from "../Settings/SettingHelp.vue";

const siteNames: Record<string, string> = {
	"github.com": "GitHub",
	"gitlab.com": "GitLab",
	"bitbucket.org": "Bitbucket",
	"codeberg.org": "Codeberg",
};

const siteOf = (url: string | undefined) => {
	const host = url ? new URL(url).hostname.replace(/^www\./, "") : "";
	return siteNames[host] ?? host;
};

export default defineComponent({
	name: "HelpPlugins",
	components: {SettingHelp},
	setup() {
		const store = useStore();
		const openHelp = ref("");
		const upstreamHelp = "Made for The Lounge 4.x. May not work as expected.";
		const updates = computed(() => store.state.versionData?.packageUpdates ?? []);

		const themes = computed(() =>
			packageThemes().map((theme) => {
				const name = decodeURIComponent(theme.name);
				return {
					name,
					title: theme.displayName,
					version: theme.version,
					description: theme.description,
					author: theme.author,
					url: theme.repositoryUrl,
					site: siteOf(theme.repositoryUrl),
					palette: themePalette(theme),
					active: store.state.settings.theme === theme.name,
					updatable: updates.value.includes(name),
					upstream: false,
					commands: [] as string[],
				};
			})
		);

		const plugins = computed(() =>
			(store.state.serverConfiguration?.plugins ?? []).map((plugin) => ({
				name: plugin.name,
				title: packageTitle(plugin.name, plugin.displayName),
				version: plugin.version,
				description: plugin.description,
				author: plugin.author,
				url: plugin.repositoryUrl,
				site: siteOf(plugin.repositoryUrl),
				palette: undefined,
				active: false,
				updatable: updates.value.includes(plugin.name),
				upstream: plugin.upstream,
				commands: plugin.commands ?? [],
			}))
		);

		const groups = computed(() =>
			[
				{title: "Plugins", items: plugins.value},
				{title: "Themes", items: themes.value},
			].filter((group) => group.items.length > 0)
		);

		// The About page asks for the same, once
		onMounted(() => {
			if (!store.state.versionData) {
				store.commit("versionStatus", "loading");
				socket.emit("changelog");
			}
		});

		return {groups, updates, openHelp, upstreamHelp};
	},
});
</script>

<template>
	<div>
		<h1 class="settings-page-title help-version-title">
			<span>About Horizon Lounge</span>
			<small>
				v{{ store.state.serverConfiguration?.version }} (<router-link
					id="view-changelog"
					to="/changelog"
					>release notes</router-link
				>)
			</small>
		</h1>

		<div class="about">
			<VersionChecker />

			<template v-if="store.state.serverConfiguration?.gitCommit">
				<p>
					Horizon Lounge is running from source (<a
						:href="`https://github.com/fHori/thelounge/tree/${store.state.serverConfiguration?.gitCommit}`"
						target="_blank"
						rel="noopener"
						>commit <code>{{ store.state.serverConfiguration?.gitCommit }}</code></a
					>).
				</p>

				<ul>
					<li>
						Compare
						<a
							:href="`https://github.com/fHori/thelounge/compare/${store.state.serverConfiguration?.gitCommit}...master`"
							target="_blank"
							rel="noopener"
							>between
							<code>{{ store.state.serverConfiguration?.gitCommit }}</code> and
							<code>master</code></a
						>
						to see what you are missing
					</li>
					<li>
						Compare
						<a
							:href="`https://github.com/fHori/thelounge/compare/${store.state.serverConfiguration?.version}...${store.state.serverConfiguration?.gitCommit}`"
							target="_blank"
							rel="noopener"
							>between <code>{{ store.state.serverConfiguration?.version }}</code> and
							<code>{{ store.state.serverConfiguration?.gitCommit }}</code></a
						>
						to see your local changes
					</li>
				</ul>
			</template>

			<p>
				<a
					href="https://github.com/fHori/thelounge"
					target="_blank"
					rel="noopener"
					class="website-link"
					>Website</a
				>
			</p>
			<p>
				<a
					href="https://fhori.github.io/thelounge/"
					target="_blank"
					rel="noopener"
					class="documentation-link"
					>Documentation</a
				>
			</p>
			<p>
				<a
					href="https://github.com/fHori/thelounge/issues/new/choose"
					target="_blank"
					rel="noopener"
					class="report-issue-link"
					>Report an issue…</a
				>
			</p>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {useStore} from "../../js/store";
import VersionChecker from "../VersionChecker.vue";

export default defineComponent({
	name: "HelpAbout",
	components: {VersionChecker},
	setup() {
		const store = useStore();
		return {store};
	},
});
</script>

<template>
	<div id="chat-container" class="window">
		<div id="chat">
			<div
				v-if="network && channel"
				:id="`chan-${channel.id}`"
				class="chat-view conversation-details"
				:class="{'details-plain': plain}"
				data-type="details"
				role="tabpanel"
				aria-label="Conversation details"
			>
				<div class="header details-header">
					<button
						type="button"
						class="details-back"
						aria-label="Back to the conversation"
						@click="back"
					/>
					<template v-if="plain">
						<span class="title">{{ channel.name }}</span>
						<span class="details-network">{{ network.name }}</span>
					</template>
					<span class="details-header-space" />
					<button
						type="button"
						class="details-action details-search"
						aria-label="Search this conversation"
						title="Search"
						@click="searchHere"
					/>
					<button
						type="button"
						class="details-action details-mute"
						:class="{muted: channel.muted}"
						:aria-pressed="channel.muted ? 'true' : 'false'"
						:aria-label="channel.muted ? 'Unmute' : 'Mute'"
						:title="channel.muted ? 'Unmute' : 'Mute'"
						@click="toggleMute"
					/>
				</div>
				<div class="details-scroll">
					<ProfileCard
						v-if="isQuery"
						:network="network"
						:channel="channel"
						:nick="channel.name"
						class="details-profile"
					/>
					<p v-else-if="plain && channel.topic" class="details-topic">
						<ParsedMessage :network="network" :text="channel.topic" />
					</p>
					<div v-else-if="!plain" class="details-channel">
						<div class="details-channel-head">
							<span class="details-channel-icon" aria-hidden="true">#</span>
							<span class="details-channel-names">
								<span class="details-channel-name">{{
									channel.name.replace(/^#/, "")
								}}</span>
								<span class="details-channel-sub"
									>Channel on {{ network.name }}</span
								>
							</span>
						</div>
						<p v-if="channel.topic" class="details-channel-topic">
							<ParsedMessage :network="network" :text="channel.topic" />
						</p>
					</div>

					<nav class="details-tabs" role="tablist">
						<button
							v-for="t in tabs"
							:key="t.id"
							type="button"
							role="tab"
							class="details-tab"
							:aria-selected="tab === t.id ? 'true' : 'false'"
							@click="tab = t.id"
						>
							{{ t.label }}
						</button>
					</nav>

					<DetailsMembers
						v-if="tab === 'members'"
						:key="channel.id"
						:network="network"
						:channel="channel"
					/>

					<!-- Media -->
					<div v-else-if="tab === 'media'" class="details-media">
						<a
							v-for="item in media"
							:key="item.url"
							:href="item.url"
							target="_blank"
							rel="noopener"
							class="details-media-item"
							:title="
								mediaState(item) === 'unavailable'
									? `Unavailable: ${item.url}`
									: item.url
							"
						>
							<img
								v-if="mediaState(item) === 'thumb'"
								:src="thumbOf(item)"
								alt=""
								loading="lazy"
								@error="broken.add(thumbOf(item))"
							/>
							<span
								v-else-if="mediaState(item) === 'loading'"
								class="loading-block"
							/>
							<span
								v-else
								class="details-media-placeholder"
								:class="mediaState(item)"
							/>
						</a>
					</div>

					<!-- Links and files -->
					<div v-else class="details-links">
						<a
							v-for="item in tab === 'files' ? files : links"
							:key="item.url"
							:href="item.url"
							target="_blank"
							rel="noopener"
							class="details-link"
						>
							<span class="details-link-thumb">
								<img
									v-if="thumbOf(item)"
									:src="thumbOf(item)"
									alt=""
									loading="lazy"
									@error="broken.add(thumbOf(item))"
								/>
								<span
									v-else
									class="details-link-icon"
									:class="tab === 'files' ? 'file' : 'link'"
								/>
							</span>
							<span class="details-link-title">{{ titleOf(item) }}</span>
							<span class="details-link-url">{{
								tab === "files" ? sizeOf(item) : item.url
							}}</span>
							<span class="details-link-from">
								<span
									class="user details-link-avatar"
									:class="colorOf(item.from)"
									:data-name="item.from"
									:style="avatarStyle(network?.uuid, item.from)"
									aria-hidden="true"
								/>
								{{ item.from || "someone" }}
							</span>
						</a>
					</div>

					<div
						v-if="tab !== 'members' && loading"
						:class="tab === 'media' ? 'details-media' : 'details-links'"
						role="status"
						aria-label="Loading"
					>
						<span v-for="i in 8" :key="i" class="loading-block" />
					</div>
					<p
						v-else-if="tab !== 'members' && currentList.length === 0"
						class="details-empty"
					>
						{{ emptyText }}
					</p>
					<button
						v-if="tab !== 'members' && more && !loading"
						type="button"
						class="btn details-more"
						@click="load(true)"
					>
						Load older
					</button>
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, reactive, ref, watch} from "vue";
import {useRoute} from "vue-router";
import {useStore} from "../../js/store";
import socket from "../../js/socket";
import {useConnectionBack} from "../../js/hooks/use-connection-lost";
import {switchToChannel} from "../../js/router";
import {avatarStyle} from "../../js/avatars";
import {themeLaysOut} from "../../js/features";
import colorClass from "../../js/helpers/colorClass";
import {ChanType} from "../../../shared/types/chan";
import type {ConversationLink} from "../../../shared/types/profile";
import type {LinkPreview} from "../../../shared/types/msg";
import ProfileCard from "../ProfileCard.vue";
import DetailsMembers from "../DetailsMembers.vue";
import ParsedMessage from "../ParsedMessage.vue";

type Tab = "members" | "media" | "links" | "files";

const imageExt = /\.(png|jpe?g|gif|webp|avif|bmp)(\?|#|$)/i;
const videoExt = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;
// Files uploaded through The Lounge: /uploads/<id>/<name>
const uploadPath = /\/uploads\/[a-z0-9]+\/[^/?#]+/i;

export default defineComponent({
	name: "ConversationDetails",
	components: {ProfileCard, DetailsMembers, ParsedMessage},
	setup() {
		const store = useStore();
		const route = useRoute();

		const found = computed(() => store.getters.findChannel(Number(route.params.id)));
		const network = computed(() => found.value?.network);
		const channel = computed(() => found.value?.channel);
		const isQuery = computed(() => channel.value?.type === ChanType.QUERY);

		// The page looks like the conversation's own, unless the theme has a layout for it
		const plain = computed(() => !themeLaysOut("conversationDetails"));

		const tab = ref<Tab>("members");
		const tabs = [
			{id: "members", label: "Members"},
			{id: "media", label: "Media"},
			{id: "links", label: "Links"},
			{id: "files", label: "Files"},
		] as const;

		const items = ref<ConversationLink[]>([]);
		const previews = reactive(new Map<string, LinkPreview | null>());
		// Thumbnails that failed to load
		const broken = reactive(new Set<string>());
		const loading = ref(false);
		const more = ref(false);
		let offset = 0;
		let autoPages = 0;
		const minItems = 30;
		const maxAutoPages = 10;

		const previewOf = (item: ConversationLink) =>
			item.preview || previews.get(item.url) || null;
		const isUpload = (item: ConversationLink) => uploadPath.test(item.url);

		const isMedia = (item: ConversationLink) => {
			const p = previewOf(item);
			return (
				p?.type === "image" ||
				p?.type === "video" ||
				imageExt.test(item.url) ||
				videoExt.test(item.url)
			);
		};

		const media = computed(() => items.value.filter((i) => isMedia(i)));
		const files = computed(() => items.value.filter((i) => isUpload(i)));
		const links = computed(() => items.value.filter((i) => !isMedia(i) && !isUpload(i)));
		const currentList = computed(() =>
			tab.value === "media" ? media.value : tab.value === "files" ? files.value : links.value
		);

		const thumbOf = (item: ConversationLink) => {
			const p = previewOf(item);
			const thumb = p && (p.type === "image" || p.type === "link") ? p.thumb || "" : "";
			return broken.has(thumb) ? "" : thumb;
		};

		const mediaState = (item: ConversationLink) => {
			if (thumbOf(item)) {
				return "thumb";
			}

			const p = previewOf(item);

			if (!p && previews.has(item.url) && previews.get(item.url) === undefined) {
				return "loading";
			}

			// Only the server can tell what's gone, and only when it fetches previews.
			const isThere =
				p?.type === "video" ||
				p?.error === "image-too-big" ||
				!store.state.serverConfiguration?.prefetch;

			if (!isThere) {
				return "unavailable";
			}

			return p?.type === "video" || videoExt.test(item.url) ? "video" : "image";
		};

		const titleOf = (item: ConversationLink) => {
			const p = previewOf(item);

			if (isUpload(item) || !p?.head) {
				try {
					const url = new URL(item.url);
					return isUpload(item)
						? decodeURIComponent(url.pathname.split("/").pop() || item.url)
						: url.hostname + url.pathname.replace(/\/$/, "");
				} catch {
					return item.url;
				}
			}

			return p.head;
		};

		const sizeOf = (item: ConversationLink) => {
			const size = previewOf(item)?.size ?? -1;

			if (size < 0) {
				return item.url;
			}

			const units = ["B", "KB", "MB", "GB"];
			let n = size;
			let u = 0;

			while (n >= 1024 && u < units.length - 1) {
				n /= 1024;
				u++;
			}

			return `${n.toFixed(u ? 2 : 0)} ${units[u]}`;
		};

		const colorOf = (nick: string) => colorClass(nick || "");

		const toggleMute = () => {
			if (channel.value) {
				socket.emit("mute:change", {
					target: channel.value.id,
					setMutedTo: !channel.value.muted,
				});
			}
		};

		// Back to the conversation with its search box open
		const searchHere = () => {
			if (!channel.value) {
				return;
			}

			switchToChannel(channel.value);
			setTimeout(() => {
				const input = document.querySelector<HTMLInputElement>(
					"#chat .header form.message-search input"
				);
				const toggle = document.querySelector<HTMLButtonElement>(
					"#chat .header form.message-search button.search"
				);

				if (toggle && toggle.offsetParent) {
					toggle.dispatchEvent(new MouseEvent("mousedown", {bubbles: true}));
				}

				input?.focus();
			}, 300);
		};

		const emptyText = computed(
			() =>
				({
					media: "No images or videos here yet.",
					links: "No links here yet.",
					files: "No uploaded files here yet.",
				})[tab.value as "media" | "links" | "files"]
		);

		// Previews for links from older history, a few at a time
		const queue: string[] = [];
		const asked = new Set<string>();
		let retryTimer: ReturnType<typeof setTimeout> | undefined;

		const pump = () => {
			while (channel.value && !retryTimer && asked.size < 3 && queue.length) {
				const url = queue.shift()!;
				asked.add(url);
				socket.emit("details:preview", {target: channel.value.id, url});
			}
		};

		const onPreview = (data: {
			target: number;
			url: string;
			preview: LinkPreview | null;
			busy?: boolean;
		}) => {
			asked.delete(data.url);

			if (data.target === channel.value?.id) {
				if (data.busy) {
					queue.unshift(data.url);
					retryTimer ??= setTimeout(() => {
						retryTimer = undefined;
						pump();
					}, 10000);
				} else if (!previews.get(data.url)) {
					previews.set(data.url, data.preview);
				}
			}

			pump();
		};

		const onLinks = (data: {
			target: number;
			offset: number;
			items: ConversationLink[];
			more: boolean;
		}) => {
			if (data.target !== channel.value?.id || data.offset !== offset) {
				return;
			}

			loading.value = false;
			more.value = data.more;
			const seen = new Set(items.value.map((i) => i.url));
			const fresh = data.items.filter((i) => !seen.has(i.url));
			items.value = [...items.value, ...fresh];

			for (const item of fresh) {
				if (!item.preview && !previews.has(item.url)) {
					previews.set(item.url, undefined as unknown as null);
					queue.push(item.url);
				}
			}

			pump();

			// Busy channels repeat the same links: keep reading back until there's
			// a screenful, within a few pages per load
			if (data.more && items.value.length < minItems && autoPages < maxAutoPages) {
				autoPages++;
				load(true, true);
			}
		};

		socket.on("details:links", onLinks);
		socket.on("details:preview", onPreview);

		function load(older = false, auto = false) {
			if (!channel.value) {
				return;
			}

			if (!auto) {
				autoPages = 0;
			}

			if (older) {
				offset += 100;
			} else {
				offset = 0;
				items.value = [];
				// Another conversation's
				queue.length = 0;
				previews.clear();
			}

			loading.value = true;
			socket.emit("details:links", {target: channel.value.id, offset});
		}

		// Asks again for what was cut off by a dropped connection
		useConnectionBack(() => {
			queue.unshift(...asked);
			asked.clear();
			pump();

			if (loading.value && channel.value) {
				socket.emit("details:links", {target: channel.value.id, offset});
			}
		});

		watch(
			() => channel.value?.id,
			(id) => {
				if (id !== undefined) {
					tab.value = "members";
					load();

					// The member list is only fetched when a channel is opened
					if (channel.value?.usersOutdated) {
						channel.value.usersOutdated = false;
						socket.emit("names", {target: id});
					}
				}
			},
			{immediate: true}
		);

		const back = () => {
			if (channel.value) {
				switchToChannel(channel.value);
			}
		};

		onBeforeUnmount(() => {
			socket.off("details:links", onLinks);
			socket.off("details:preview", onPreview);
			clearTimeout(retryTimer);
		});

		return {
			avatarStyle,
			network,
			channel,
			isQuery,
			tab,
			tabs,
			toggleMute,
			searchHere,
			media,
			files,
			links,
			currentList,
			loading,
			more,
			load,
			thumbOf,
			mediaState,
			broken,
			plain,
			titleOf,
			sizeOf,
			colorOf,
			emptyText,
			back,
		};
	},
});
</script>

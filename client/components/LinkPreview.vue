<template>
	<div
		v-if="link.shown"
		v-show="link.sourceLoaded || link.type === 'link'"
		ref="container"
		:class="['preview', 'preview-type-' + link.type]"
		dir="ltr"
	>
		<div
			ref="content"
			:class="[
				'toggle-content',
				'toggle-type-' + link.type,
				{
					opened: isContentShown,
					playing: isPlaying,
					vertical: isPlaying && link.embed?.vertical,
					resizing: isResizing,
				},
			]"
			:style="isPlaying ? {width: playerWidthCss} : undefined"
		>
			<template v-if="link.type === 'link'">
				<div v-if="isPlaying" class="toggle-player">
					<iframe
						:src="playerUrl"
						:title="link.head"
						allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
						allowfullscreen
						referrerpolicy="strict-origin-when-cross-origin"
					/>
				</div>
				<span
					v-if="isPlaying"
					class="player-resize"
					role="separator"
					aria-orientation="vertical"
					aria-label="Resize player"
					title="Drag to resize, double-click to reset"
					tabindex="0"
					@pointerdown="onResizeStart"
					@dblclick="resetPlayerWidth"
					@keydown="onResizeKey"
				/>
				<a
					v-else-if="link.thumb"
					v-show="link.sourceLoaded"
					:href="link.link"
					:class="['toggle-thumbnail', {playable: canPlay}]"
					:aria-label="canPlay ? 'Play video' : undefined"
					target="_blank"
					rel="noopener"
					@click="onThumbnailClick"
				>
					<img
						:src="link.thumb"
						decoding="async"
						alt=""
						class="thumb"
						@error="onThumbnailError"
						@abort="onThumbnailError"
						@load="onPreviewReady"
					/>
					<span v-if="canPlay" class="play-button" aria-hidden="true" />
				</a>
				<button v-else-if="canPlay" type="button" class="btn" @click="playVideo">
					Play video
				</button>
				<div class="toggle-text" dir="auto">
					<div class="head">
						<div class="overflowable">
							<a
								:href="link.link"
								:title="link.head"
								target="_blank"
								rel="noopener"
								>{{ link.head }}</a
							>
						</div>

						<button
							v-if="showMoreButton"
							:aria-expanded="isContentShown"
							:aria-label="moreButtonLabel"
							dir="auto"
							class="more"
							@click="onMoreClick"
						>
							<span class="more-caret" />
						</button>
					</div>

					<div class="body overflowable">
						<a :href="link.link" :title="link.body" target="_blank" rel="noopener">{{
							link.body
						}}</a>
					</div>
				</div>
			</template>
			<template v-else-if="link.type === 'image'">
				<a
					:href="link.link"
					class="toggle-thumbnail"
					target="_blank"
					rel="noopener"
					@click="onThumbnailClick"
				>
					<img
						v-show="link.sourceLoaded"
						:src="link.thumb"
						decoding="async"
						alt=""
						@load="onPreviewReady"
						@error="onImageError"
					/>
				</a>
			</template>
			<template v-else-if="link.type === 'video'">
				<video
					v-show="link.sourceLoaded"
					preload="metadata"
					controls
					@canplay="onPreviewReady"
				>
					<source :src="link.media" :type="link.mediaType" />
				</video>
			</template>
			<template v-else-if="link.type === 'audio'">
				<audio
					v-show="link.sourceLoaded"
					controls
					preload="metadata"
					@canplay="onPreviewReady"
				>
					<source :src="link.media" :type="link.mediaType" />
				</audio>
			</template>
			<template v-else-if="link.type === 'error'">
				<em v-if="link.error === 'image-too-big'">
					This image is larger than {{ imageMaxSize }} and cannot be previewed.
					<a :href="link.link" target="_blank" rel="noopener">Click here</a>
					to open it in a new window.
				</em>
				<em v-else-if="link.error === 'image-load-failed'">
					This image could not be loaded.
					<a :href="link.link" target="_blank" rel="noopener">Click here</a>
					to open it in a new window.
				</em>
				<template v-else-if="link.error === 'message'">
					<div>
						<em>
							A preview could not be loaded.
							<a :href="link.link" target="_blank" rel="noopener">Click here</a>
							to open it in a new window.
						</em>
						<br />
						<pre class="prefetch-error">{{ link.message }}</pre>
					</div>

					<button
						:aria-expanded="isContentShown"
						:aria-label="moreButtonLabel"
						class="more"
						@click="onMoreClick"
					>
						<span class="more-caret" />
					</button>
				</template>
			</template>
		</div>
	</div>
</template>

<script lang="ts">
import {
	computed,
	defineComponent,
	inject,
	nextTick,
	onBeforeUnmount,
	onMounted,
	onUnmounted,
	PropType,
	ref,
	watch,
} from "vue";
import {onBeforeRouteUpdate} from "vue-router";
import eventbus from "../js/eventbus";
import friendlysize from "../js/helpers/friendlysize";
import {useStore} from "../js/store";
import type {ClientChan, ClientLinkPreview} from "../js/types";
import {imageViewerKey} from "./App.vue";
import storage from "../js/localStorage";

// One player width for every preview, kept per browser. Vertical videos use
// 9/16 of it so a resized pair keeps the same height.
const PLAYER_WIDTH_KEY = "thelounge.youtubePlayerWidth";
const PLAYER_WIDTH_DEFAULT = 480;
const PLAYER_WIDTH_MIN = 240;
const PLAYER_WIDTH_MAX = 1920;

const clampPlayerWidth = (width: number) =>
	Math.round(Math.min(PLAYER_WIDTH_MAX, Math.max(PLAYER_WIDTH_MIN, width)));

const storedWidth = Number(storage.get(PLAYER_WIDTH_KEY));
const playerWidth = ref(
	Number.isFinite(storedWidth) && storedWidth > 0
		? clampPlayerWidth(storedWidth)
		: PLAYER_WIDTH_DEFAULT
);

const savePlayerWidth = (width: number) => {
	playerWidth.value = clampPlayerWidth(width);

	if (playerWidth.value === PLAYER_WIDTH_DEFAULT) {
		storage.remove(PLAYER_WIDTH_KEY);
	} else {
		storage.set(PLAYER_WIDTH_KEY, String(playerWidth.value));
	}
};

export default defineComponent({
	name: "LinkPreview",
	props: {
		link: {
			type: Object as PropType<ClientLinkPreview>,
			required: true,
		},
		keepScrollPosition: {
			type: Function as PropType<() => void>,
			required: true,
		},
		channel: {type: Object as PropType<ClientChan>, required: true},
	},
	setup(props) {
		const store = useStore();

		const showMoreButton = ref(false);
		const isContentShown = ref(false);
		const imageViewer = inject(imageViewerKey);

		onBeforeRouteUpdate((to, from, next) => {
			// cancel the navigation if the user is trying to close the image viewer
			if (imageViewer?.value?.link) {
				imageViewer.value.closeViewer();
				return next(false);
			}

			next();
		});

		const content = ref<HTMLDivElement | null>(null);
		const container = ref<HTMLDivElement | null>(null);

		const moreButtonLabel = computed(() => {
			return isContentShown.value ? "Less" : "More";
		});

		const imageMaxSize = computed(() => {
			if (!props.link.maxSize) {
				return;
			}

			return friendlysize(props.link.maxSize);
		});

		const handleResize = () => {
			nextTick(() => {
				if (!content.value || !container.value) {
					return;
				}

				showMoreButton.value = content.value.offsetWidth >= container.value.offsetWidth;
			}).catch((e) => {
				// eslint-disable-next-line no-console
				console.error("Error in LinkPreview.handleResize", e);
			});
		};

		const onPreviewReady = () => {
			props.link.sourceLoaded = true;

			props.keepScrollPosition();

			if (props.link.type === "link") {
				handleResize();
			}
		};

		const onPreviewUpdate = () => {
			// Don't display previews while they are loading on the server
			if (props.link.type === "loading") {
				return;
			}

			// Error does not have any media to render
			if (props.link.type === "error") {
				onPreviewReady();
			}

			// If link doesn't have a thumbnail, render it
			if (props.link.type === "link") {
				handleResize();
				props.keepScrollPosition();
			}
		};

		const onThumbnailError = () => {
			// If thumbnail fails to load, hide it and show the preview without it
			props.link.thumb = "";
			onPreviewReady();
		};

		// The host refused the image (e.g. hotlink protection serving HTML instead)
		const onImageError = () => {
			props.link.type = "error";
			props.link.error = "image-load-failed";
		};

		// Only YouTube's no-cookie player, the one origin the page may frame
		const playerUrl = computed(() => {
			const url = props.link.embed?.url;

			return url?.startsWith("https://www.youtube-nocookie.com/embed/")
				? `${url}?autoplay=1`
				: "";
		});

		const canPlay = computed(
			() =>
				!!playerUrl.value &&
				store.state.settings.youtubePlayer &&
				!!store.state.serverConfiguration?.youtubeEmbed
		);

		const isPlaying = ref(false);

		watch(canPlay, (allowed) => {
			if (!allowed && isPlaying.value) {
				isPlaying.value = false;
				props.keepScrollPosition();
			}
		});

		const playVideo = () => {
			isPlaying.value = true;
			props.keepScrollPosition();
		};

		const isVertical = computed(() => !!props.link.embed?.vertical);
		const widthScale = computed(() => (isVertical.value ? 9 / 16 : 1));
		const playerWidthCss = computed(() => `${playerWidth.value * widthScale.value}px`);
		const isResizing = ref(false);

		const onResizeStart = (e: PointerEvent) => {
			if (e.button !== 0 || !content.value) {
				return;
			}

			e.preventDefault();
			const grip = e.currentTarget as HTMLElement;
			grip.setPointerCapture(e.pointerId);

			const startX = e.clientX;
			// Start from the drawn width, which max-width may have capped
			const startWidth = content.value.getBoundingClientRect().width / widthScale.value;
			// No dead zone when dragging back after going past the chat's width
			const maxWidth = (container.value?.clientWidth ?? Infinity) / widthScale.value;
			isResizing.value = true;

			const onMove = (ev: PointerEvent) => {
				const width = startWidth + (ev.clientX - startX) / widthScale.value;
				savePlayerWidth(Math.min(width, maxWidth));
				props.keepScrollPosition();
			};

			const onEnd = () => {
				isResizing.value = false;
				grip.removeEventListener("pointermove", onMove);
				grip.removeEventListener("pointerup", onEnd);
				grip.removeEventListener("pointercancel", onEnd);
			};

			grip.addEventListener("pointermove", onMove);
			grip.addEventListener("pointerup", onEnd);
			grip.addEventListener("pointercancel", onEnd);
		};

		const resetPlayerWidth = () => {
			savePlayerWidth(PLAYER_WIDTH_DEFAULT);
			props.keepScrollPosition();
		};

		const onResizeKey = (e: KeyboardEvent) => {
			const step = e.key === "ArrowRight" ? 40 : e.key === "ArrowLeft" ? -40 : 0;

			if (!step || !content.value) {
				return;
			}

			e.preventDefault();
			const drawn = content.value.getBoundingClientRect().width / widthScale.value;
			savePlayerWidth(drawn + step);
			props.keepScrollPosition();
		};

		const onThumbnailClick = (e: MouseEvent) => {
			e.preventDefault();

			if (canPlay.value) {
				playVideo();
				return;
			}

			if (!imageViewer?.value) {
				return;
			}

			imageViewer.value.channel = props.channel;
			imageViewer.value.link = props.link;
		};

		const onMoreClick = () => {
			isContentShown.value = !isContentShown.value;
			props.keepScrollPosition();
		};

		const updateShownState = () => {
			// User has manually toggled the preview, do not apply default
			if (props.link.shown !== null) {
				return;
			}

			let defaultState = false;

			switch (props.link.type) {
				case "error":
					// Collapse all errors by default unless its a message about image being too big
					if (props.link.error === "image-too-big") {
						defaultState = store.state.settings.media;
					}

					break;

				case "link":
					defaultState = store.state.settings.links;
					break;

				default:
					defaultState = store.state.settings.media;
			}

			props.link.shown = defaultState;
		};

		updateShownState();

		watch(
			() => props.link.type,
			() => {
				updateShownState();
				onPreviewUpdate();
			}
		);

		onMounted(() => {
			eventbus.on("resize", handleResize);

			onPreviewUpdate();
		});

		onBeforeUnmount(() => {
			eventbus.off("resize", handleResize);
		});

		onUnmounted(() => {
			// Let this preview go through load/canplay events again,
			// Otherwise the browser can cause a resize on video elements
			props.link.sourceLoaded = false;
		});

		return {
			playVideo,
			canPlay,
			isPlaying,
			playerUrl,
			playerWidthCss,
			isResizing,
			onResizeStart,
			onResizeKey,
			resetPlayerWidth,
			moreButtonLabel,
			imageMaxSize,
			onThumbnailClick,
			onThumbnailError,
			onImageError,
			onMoreClick,
			onPreviewReady,
			onPreviewUpdate,
			showMoreButton,
			isContentShown,
			content,
			container,
		};
	},
});
</script>

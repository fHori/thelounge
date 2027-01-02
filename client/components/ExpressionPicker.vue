<template>
	<span v-if="enabledTabs.length > 0" class="expression-picker-wrap">
		<span
			v-if="gifsEnabled && !oneButton"
			class="tooltipped tooltipped-w tooltipped-no-touch"
			data-tooltip="GIF"
		>
			<button
				id="gif"
				type="button"
				aria-label="Pick a GIF"
				:aria-expanded="open && tab === 'gifs' ? 'true' : 'false'"
				@click="toggle('gifs')"
			/>
		</span>
		<!-- The face opens emoji (or stickers without emoji), or with one button, any tab -->
		<span
			v-if="oneButton || faceTab"
			class="tooltipped tooltipped-w tooltipped-no-touch"
			:data-tooltip="!oneButton && faceTab === 'stickers' ? 'Stickers' : 'Emoji'"
		>
			<button
				id="emoji"
				type="button"
				:aria-label="oneButton ? 'Pick an emoji, sticker or GIF' : 'Pick an emoji'"
				:aria-expanded="open && (oneButton || tab === faceTab) ? 'true' : 'false'"
				@click="oneButton ? toggleAny() : toggle(faceTab!)"
			/>
		</span>
		<div
			v-if="open"
			ref="panel"
			class="expression-picker"
			role="dialog"
			aria-label="GIFs, stickers and emoji"
			@keydown.esc.stop.prevent="close(true)"
			@touchstart.passive.stop="onTouchStart"
			@touchmove="onTouchMove"
			@touchend.passive="onTouchEnd"
		>
			<nav class="expression-picker-tabs" role="tablist">
				<button
					v-if="gifsEnabled"
					type="button"
					role="tab"
					class="expression-picker-tab"
					:aria-selected="tab === 'gifs' ? 'true' : 'false'"
					@click="switchTab('gifs')"
				>
					GIFs
				</button>
				<button
					v-if="stickersEnabled"
					type="button"
					role="tab"
					class="expression-picker-tab"
					:aria-selected="tab === 'stickers' ? 'true' : 'false'"
					@click="switchTab('stickers')"
				>
					Stickers
				</button>
				<button
					v-if="emojiEnabled"
					type="button"
					role="tab"
					class="expression-picker-tab"
					:aria-selected="tab === 'emoji' ? 'true' : 'false'"
					@click="switchTab('emoji')"
				>
					Emoji
				</button>
			</nav>

			<!-- Emoji -->
			<template v-if="tab === 'emoji'">
				<div class="emoji-picker-top">
					<input
						ref="searchInput"
						v-model="emojiSearch"
						type="search"
						class="expression-picker-search input"
						placeholder="Find the perfect emoji"
						aria-label="Search emoji"
						@keydown.enter.prevent="pickFirstEmoji"
					/>
					<span class="emoji-picker-big" aria-hidden="true">{{
						hovered ? hovered.emoji : "😀"
					}}</span>
				</div>
				<div class="emoji-picker-body">
					<nav
						v-if="!emojiSearch"
						class="emoji-picker-rail"
						aria-label="Emoji categories"
					>
						<button
							v-for="group in emojiGroups"
							:key="group.id"
							type="button"
							class="emoji-picker-rail-item"
							:title="group.label"
							:aria-label="group.label"
							@click="scrollToGroup(group.id)"
						>
							{{ group.icon }}
						</button>
					</nav>
					<div ref="emojiGrid" class="emoji-picker-grid">
						<section
							v-for="group in renderedEmojiGroups"
							:key="group.id"
							class="emoji-picker-section"
						>
							<button
								type="button"
								class="emoji-picker-group"
								:data-group="group.id"
								:aria-expanded="collapsed.has(group.id) ? 'false' : 'true'"
								@click="toggleGroup(group.id)"
							>
								<span class="emoji-picker-group-icon">{{ group.icon }}</span>
								{{ group.label }}
								<span class="emoji-picker-caret" aria-hidden="true" />
							</button>
							<div v-if="!collapsed.has(group.id)" class="emoji-picker-items">
								<button
									v-for="item in group.items"
									:key="group.id + item.name"
									type="button"
									class="emoji-picker-item"
									:aria-label="item.name.replace(/_/g, ' ')"
									@mouseenter="hovered = item"
									@focus="hovered = item"
									@click="pickEmoji(item, $event)"
								>
									{{ item.emoji }}
								</button>
							</div>
						</section>
						<p v-if="shownEmojiGroups.length === 0" class="expression-picker-empty">
							No emoji match “{{ emojiSearch }}”.
						</p>
					</div>
				</div>
				<div class="emoji-picker-footer">
					<template v-if="hovered">
						<span class="emoji-picker-preview">{{ hovered.emoji }}</span>
						<span class="emoji-picker-name">:{{ hovered.name }}:</span>
					</template>
					<span v-else class="emoji-picker-hint">Shift-click to pick several</span>
				</div>
			</template>

			<!-- Stickers -->
			<template v-else-if="tab === 'stickers'">
				<div class="gif-picker-top">
					<input
						ref="searchInput"
						v-model="stickerQuery"
						type="search"
						class="expression-picker-search input"
						:placeholder="`Search ${stickerProviderName}`"
						aria-label="Search stickers"
						@input="onStickerInput"
					/>
				</div>
				<div ref="stickerGrid" class="sticker-picker-grid" @scroll="onStickerScroll">
					<template v-if="!stickerQuery.trim() && stickerRecent.length > 0">
						<h3 class="sticker-picker-heading">Recently used</h3>
						<div class="sticker-picker-items">
							<button
								v-for="sticker in stickerRecent"
								:key="'r' + sticker.url"
								type="button"
								class="sticker-picker-item"
								:title="sticker.title || 'Send sticker'"
								:aria-label="`Send ${sticker.title || 'sticker'}`"
								@click="sendSticker(sticker, $event)"
							>
								<img
									:src="sticker.preview.url"
									:alt="sticker.title"
									loading="lazy"
								/>
							</button>
						</div>
					</template>
					<h3 v-if="!stickerQuery.trim()" class="sticker-picker-heading">Trending</h3>
					<div class="sticker-picker-items">
						<button
							v-for="sticker in stickers"
							:key="sticker.id || sticker.url"
							type="button"
							class="sticker-picker-item"
							:title="sticker.title || 'Send sticker'"
							:aria-label="`Send ${sticker.title || 'sticker'}`"
							@click="sendSticker(sticker, $event)"
						>
							<img :src="sticker.preview.url" :alt="sticker.title" loading="lazy" />
						</button>
					</div>
					<p v-if="stickerError" class="expression-picker-empty">{{ stickerError }}</p>
					<p
						v-else-if="!stickerLoading && stickers.length === 0"
						class="expression-picker-empty"
					>
						No stickers found.
					</p>
					<div
						v-if="stickerLoading"
						class="sticker-picker-items picker-loading"
						role="status"
						aria-label="Loading stickers"
					>
						<span v-for="i in 12" :key="i" class="sticker-picker-item loading-block" />
					</div>
				</div>
				<div class="gif-picker-footer">
					{{
						stickerProviderName === "Tenor"
							? "Via Tenor"
							: `Powered by ${stickerProviderName}`
					}}
				</div>
			</template>

			<!-- GIFs -->
			<template v-else>
				<div class="gif-picker-top">
					<button
						v-if="gifView !== 'home'"
						type="button"
						class="gif-picker-back"
						aria-label="Back"
						@click="goHome"
					/>
					<input
						ref="searchInput"
						v-model="gifQuery"
						type="search"
						class="expression-picker-search input"
						:placeholder="`Search ${providerName}`"
						aria-label="Search GIFs"
						@input="onGifInput"
					/>
				</div>
				<div ref="gifGrid" class="gif-picker-grid" @scroll="onGifScroll">
					<div v-if="gifView === 'home'" class="gif-picker-tiles">
						<button
							type="button"
							class="gif-picker-tile favorites"
							:class="{'has-picture': favorites.length > 0}"
							:style="
								favorites.length > 0
									? {
											backgroundImage: `url(${JSON.stringify(favorites[0].preview.url)})`,
										}
									: {}
							"
							@click="showFavorites"
						>
							<span>Favorites</span>
						</button>
						<button
							v-for="tile in tiles"
							:key="tile.q"
							type="button"
							class="gif-picker-tile"
							:style="
								tile.image
									? {backgroundImage: `url(${JSON.stringify(tile.image)})`}
									: {}
							"
							@click="openTile(tile.q)"
						>
							<span :class="{trending: tile.q === ''}">{{ tile.label }}</span>
						</button>
					</div>
					<template v-else>
						<div class="gif-picker-results">
							<div
								v-for="gif in gifView === 'favorites' ? favorites : gifs"
								:key="gif.id || gif.url"
								class="gif-picker-item"
								:style="{
									aspectRatio: `${gif.preview.width || 1} / ${gif.preview.height || 1}`,
								}"
							>
								<button
									type="button"
									class="gif-picker-send"
									:title="gif.title || 'Send GIF'"
									:aria-label="`Send ${gif.title || 'GIF'}`"
									@click="sendGif(gif, $event)"
								>
									<video
										v-if="gif.preview.mp4"
										:src="gif.preview.mp4"
										autoplay
										loop
										muted
										playsinline
									/>
									<img
										v-else
										:src="gif.preview.url"
										:alt="gif.title"
										loading="lazy"
									/>
								</button>
								<button
									type="button"
									class="gif-picker-star"
									:class="{starred: isFavorite(gif)}"
									:aria-label="
										isFavorite(gif)
											? 'Remove from favorites'
											: 'Add to favorites'
									"
									:title="
										isFavorite(gif)
											? 'Remove from favorites'
											: 'Add to favorites'
									"
									@click.stop="toggleFavorite(gif)"
								/>
							</div>
						</div>
						<p v-if="gifError" class="expression-picker-empty">{{ gifError }}</p>
						<p
							v-else-if="
								!gifLoading && gifView === 'favorites' && favorites.length === 0
							"
							class="expression-picker-empty"
						>
							Star GIFs to keep them here.
						</p>
						<p
							v-else-if="!gifLoading && gifView === 'results' && gifs.length === 0"
							class="expression-picker-empty"
						>
							No GIFs found.
						</p>
						<div
							v-if="gifLoading"
							class="gif-picker-results picker-loading"
							role="status"
							aria-label="Loading GIFs"
						>
							<span
								v-for="(ratio, i) in [
									'4 / 3',
									'1',
									'16 / 9',
									'1',
									'16 / 9',
									'4 / 3',
								]"
								:key="i"
								class="loading-block"
								:style="{aspectRatio: ratio}"
							/>
						</div>
					</template>
				</div>
				<div class="gif-picker-footer">
					{{ provider === "tenor" ? "Via Tenor" : `Powered by ${providerName}` }}
				</div>
			</template>
		</div>
	</span>
</template>

<script lang="ts">
import {
	computed,
	defineComponent,
	nextTick,
	onBeforeUnmount,
	reactive,
	ref,
	shallowRef,
	watch,
} from "vue";
import storage from "../js/localStorage";
import socket from "../js/socket";
import {useStore} from "../js/store";
import constants from "../js/constants";
import {gifLink, gifProviderNames, stickerProviderFor, type Gif} from "../../shared/types/gifs";

type Item = {name: string; emoji: string};
type Tab = "gifs" | "stickers" | "emoji";

// Left to right, as the tabs are shown
const tabOrder: Tab[] = ["gifs", "stickers", "emoji"];

// simplemap.json follows Unicode's emoji order, so categories start at these
const categories = [
	{id: "people", label: "Smileys & People", start: "grinning", icon: "😀"},
	{id: "nature", label: "Animals & Nature", start: "monkey_face", icon: "🐵"},
	{id: "food", label: "Food & Drink", start: "grapes", icon: "🍇"},
	{id: "travel", label: "Travel & Places", start: "earth_africa", icon: "🌍"},
	{id: "activities", label: "Activities", start: "jack_o_lantern", icon: "🎃"},
	{id: "objects", label: "Objects", start: "eyeglasses", icon: "👓"},
	{id: "symbols", label: "Symbols", start: "atm", icon: "🏧"},
	{id: "flags", label: "Flags", start: "checkered_flag", icon: "🏁"},
];

type EmojiData = {
	map: Record<string, string>;
	names: string[];
	groups: {id: string; label: string; icon: string; items: Item[]}[];
};

function buildEmojiData(map: Record<string, string>): EmojiData {
	const names = Object.keys(map);

	const allGroups = categories.map((cat, i) => {
		const from = names.indexOf(cat.start);
		const next = categories[i + 1];
		const to = next ? names.indexOf(next.start) : names.length;
		return {...cat, names: names.slice(from, to)};
	});
	// Anything before the first category (e.g. :100:) is a symbol
	allGroups[6].names.unshift(...names.slice(0, names.indexOf(categories[0].start)));

	// One entry per emoji (the map has aliases)
	const seen = new Set<string>();
	const groups = allGroups.map((g) => ({
		id: g.id,
		label: g.label,
		icon: g.icon,
		items: g.names
			.filter((n) => !seen.has(map[n]) && seen.add(map[n]))
			.map((name) => ({name, emoji: map[name]})),
	}));

	return {map, names, groups};
}

// The emoji map is big: fetched the first time the picker opens, not with the page
const emoji = shallowRef<EmojiData | null>(null);
let emojiLoad: Promise<void> | undefined;

function loadEmoji() {
	emojiLoad ??= import("../js/helpers/simplemap.json").then(
		(module: {default: Record<string, string>}) => {
			emoji.value = buildEmojiData(module.default);
		},
		(err: unknown) => {
			// Offline, or replaced by a new build: the next open tries again
			emojiLoad = undefined;
			// eslint-disable-next-line no-console
			console.error(err);
		}
	);

	return emojiLoad;
}

// The GIF home screen: a tile per search, with that search's first GIF behind it
const tileQueries = [
	{q: "", label: "Trending GIFs"},
	{q: "hello", label: "hello"},
	{q: "lol", label: "lol"},
	{q: "love", label: "love"},
	{q: "happy birthday", label: "happy birthday"},
	{q: "thank you", label: "thank you"},
	{q: "wow", label: "wow"},
];

function readList<T>(key: string, valid: (v: unknown) => v is T): T[] {
	try {
		const parsed: unknown = JSON.parse(storage.get(key) || "[]");
		return Array.isArray(parsed) ? parsed.filter(valid) : [];
	} catch {
		return [];
	}
}

const isGif = (v: unknown): v is Gif =>
	!!v &&
	typeof v === "object" &&
	typeof (v as Gif).url === "string" &&
	(v as Gif).url.startsWith("https://") &&
	typeof (v as Gif).preview?.url === "string";

let requestCounter = 0;

export default defineComponent({
	name: "ExpressionPicker",
	emits: ["pick", "send-gif", "insert-gif"],
	setup(_props, {emit}) {
		const store = useStore();
		const open = ref(false);
		const tab = ref<Tab>("emoji");
		const panel = ref<HTMLElement | null>(null);
		const searchInput = ref<HTMLInputElement | null>(null);

		// Both are off until the user turns them on; GIFs also need GIF search on the server
		const gifProviders = computed(() =>
			store.state.settings.gifPicker ? store.state.serverConfiguration?.gifs || [] : []
		);
		const gifsEnabled = computed(() => gifProviders.value.length > 0);
		// The user's pick if this server offers it, otherwise the server's default
		const provider = computed(
			() =>
				gifProviders.value.find((p) => p === store.state.settings.gifProvider) ||
				gifProviders.value[0] ||
				null
		);

		// KLIPY asks for "Search KLIPY" in the search box
		const providerName = computed(() => gifProviderNames[provider.value || "giphy"]);
		const emojiEnabled = computed(() => store.state.settings.emojiPicker);

		// One button for both (tabs inside) or a button each; "auto" is one on phones
		const narrowQuery = window.matchMedia(`(max-width: ${constants.mobileViewportPixels}px)`);
		const narrow = ref(narrowQuery.matches);
		const onNarrowChange = () => (narrow.value = narrowQuery.matches);
		narrowQuery.addEventListener("change", onNarrowChange);
		// Stickers come from the user's GIF provider if it has them, else another offered one
		const stickerProvider = computed(() =>
			store.state.settings.stickerPicker
				? stickerProviderFor(store.state.serverConfiguration?.gifs || [], provider.value)
				: null
		);
		const stickersEnabled = computed(() => !!stickerProvider.value);
		const stickerProviderName = computed(
			() => gifProviderNames[stickerProvider.value || "giphy"]
		);

		const enabledTabs = computed(() =>
			tabOrder.filter((t) =>
				t === "gifs"
					? gifsEnabled.value
					: t === "stickers"
						? stickersEnabled.value
						: emojiEnabled.value
			)
		);
		// With separate buttons the face opens emoji, or stickers when emoji is off
		const faceTab = computed<Tab | null>(() =>
			emojiEnabled.value ? "emoji" : stickersEnabled.value ? "stickers" : null
		);

		const oneButton = computed(() => {
			const mode = store.state.settings.pickerButtons;
			return (
				enabledTabs.value.length > 1 &&
				(mode === "one" || (mode !== "separate" && narrow.value))
			);
		});

		// No search focus (and on-screen keyboard) on touch screens
		const touchScreen = window.matchMedia("(hover: none)");

		// --- Emoji ---

		const emojiSearch = ref("");
		const hovered = ref<Item | null>(null);
		const collapsed = reactive(new Set<string>());
		const emojiGrid = ref<HTMLElement | null>(null);
		const recent = ref<string[]>(
			readList("emojiRecent", (n): n is string => typeof n === "string")
		);

		const emojiGroups = computed(() => {
			if (!emoji.value) {
				return [];
			}

			const {map, groups} = emoji.value;
			const recentNames = recent.value.filter((n) => n in map);

			return [
				...(recentNames.length
					? [
							{
								id: "recent",
								label: "Frequently Used",
								icon: "🕘",
								items: recentNames.map((name) => ({name, emoji: map[name]})),
							},
						]
					: []),
				...groups,
			];
		});

		const shownEmojiGroups = computed(() => {
			const needle = emojiSearch.value.trim().toLowerCase().replace(/^:|:$/g, "");

			if (!needle || !emoji.value) {
				return emojiGroups.value;
			}

			const {map, names} = emoji.value;

			const unique = new Map<string, Item>();

			for (const name of names
				.filter((n) => n.includes(needle))
				.sort((a, b) => Number(!a.startsWith(needle)) - Number(!b.startsWith(needle)))) {
				if (!unique.has(map[name])) {
					unique.set(map[name], {name, emoji: map[name]});
				}
			}

			return unique.size
				? [{id: "search", label: "Results", icon: "🔎", items: [...unique.values()]}]
				: [];
		});

		// Drawing every emoji at once is slow (each is a colour glyph): the first
		// sections show right away, the rest a frame at a time after
		const renderedCount = ref(2);
		let renderTimer = 0;

		const renderedEmojiGroups = computed(() =>
			emojiSearch.value
				? shownEmojiGroups.value
				: emojiGroups.value.slice(0, renderedCount.value)
		);

		const renderRest = () => {
			cancelAnimationFrame(renderTimer);

			const step = () => {
				if (renderedCount.value < emojiGroups.value.length) {
					renderedCount.value++;
					renderTimer = requestAnimationFrame(step);
				}
			};

			renderTimer = requestAnimationFrame(() => (renderTimer = requestAnimationFrame(step)));
		};

		const pickEmoji = (item: Item, e?: MouseEvent) => {
			recent.value = [item.name, ...recent.value.filter((n) => n !== item.name)].slice(0, 27);
			storage.set("emojiRecent", JSON.stringify(recent.value));
			emit("pick", item.emoji);

			if (!e?.shiftKey) {
				close(true);
			}
		};

		const pickFirstEmoji = () => {
			const first = shownEmojiGroups.value[0]?.items[0];

			if (first) {
				pickEmoji(first);
			}
		};

		const toggleGroup = (id: string) => {
			if (collapsed.has(id)) {
				collapsed.delete(id);
			} else {
				collapsed.add(id);
			}
		};

		const scrollToGroup = (id: string) => {
			collapsed.delete(id);
			renderedCount.value = emojiGroups.value.length;

			// Sections not drawn yet only have an estimated height: scroll again once
			// the ones passed over have been laid out
			const jump = (times: number) => {
				const header = emojiGrid.value?.querySelector<HTMLElement>(`[data-group="${id}"]`);

				if (header && emojiGrid.value) {
					emojiGrid.value.scrollTop = header.parentElement!.offsetTop;
				}

				if (times > 1) {
					requestAnimationFrame(() => jump(times - 1));
				}
			};

			void nextTick(() => jump(3));
		};

		// --- GIFs ---

		const gifQuery = ref("");
		const gifView = ref<"home" | "results" | "favorites">("home");
		const gifs = ref<Gif[]>([]);
		const gifNext = ref<string | null>(null);
		const gifLoading = ref(false);
		const gifError = ref("");
		const gifGrid = ref<HTMLElement | null>(null);
		const favorites = ref<Gif[]>(readList("gifFavorites", isGif));
		const tiles = ref(tileQueries.map((t) => ({...t, image: ""})));
		const pending = new Map<
			string,
			(r: {items: Gif[]; next: string | null; error?: string}) => void
		>();
		let activeRequest = "";
		let debounce: ReturnType<typeof setTimeout> | undefined;

		const onResults = (r: {id: string; items: Gif[]; next: string | null; error?: string}) => {
			pending.get(r.id)?.(r);
			pending.delete(r.id);
		};

		socket.on("gifs:results", onResults);

		const request = (q: string, pos: string | null, kind: "gifs" | "stickers" = "gifs") =>
			new Promise<{items: Gif[]; next: string | null; error?: string}>((resolve) => {
				const id = `g${++requestCounter}`;
				pending.set(id, resolve);
				socket.emit("gifs:search", {
					id,
					q,
					pos,
					provider: provider.value || undefined,
					kind,
				});
				setTimeout(() => {
					if (pending.has(id)) {
						pending.delete(id);
						resolve({items: [], next: null, error: "GIF search timed out"});
					}
				}, 15000);
			});

		const loadTiles = async () => {
			for (const tile of tiles.value) {
				if (!tile.image) {
					const r = await request(tile.q, null);
					tile.image = r.items[0]?.preview.url || "";
				}
			}
		};

		const runSearch = async (q: string, more = false) => {
			const id = `${q}\n${more ? gifNext.value : ""}`;
			activeRequest = id;
			gifLoading.value = true;
			gifError.value = "";
			const r = await request(q, more ? gifNext.value : null);

			if (activeRequest !== id) {
				return;
			}

			gifLoading.value = false;
			gifError.value = r.error || "";
			gifs.value = more ? [...gifs.value, ...r.items] : r.items;
			gifNext.value = r.next;
		};

		const onGifInput = () => {
			clearTimeout(debounce);
			const q = gifQuery.value.trim();

			if (!q) {
				gifView.value = "home";
				return;
			}

			gifView.value = "results";
			debounce = setTimeout(() => void runSearch(q), 350);
		};

		const openTile = (q: string) => {
			gifQuery.value = q;
			gifView.value = "results";
			gifs.value = [];
			void runSearch(q);
		};

		const showFavorites = () => {
			gifView.value = "favorites";
		};

		const goHome = () => {
			gifQuery.value = "";
			gifView.value = "home";
		};

		const clearGifSearch = () => {
			if (gifView.value !== "results") {
				return;
			}

			clearTimeout(debounce);
			activeRequest = ""; // An answer still on its way is dropped
			gifLoading.value = false;
			gifError.value = "";
			gifs.value = [];
			gifNext.value = null;
			goHome();
		};

		// --- Stickers ---

		const stickerQuery = ref("");
		const stickers = ref<Gif[]>([]);
		const stickerNext = ref<string | null>(null);
		const stickerLoading = ref(false);
		const stickerError = ref("");
		const stickerGrid = ref<HTMLElement | null>(null);
		const stickerRecent = ref<Gif[]>(readList("stickerRecent", isGif));
		let stickerRequest = "";
		let stickerDebounce: ReturnType<typeof setTimeout> | undefined;

		// An empty query lists trending stickers
		const runStickerSearch = async (more = false) => {
			const q = stickerQuery.value.trim();
			const key = `${q}\n${more ? stickerNext.value : ""}`;
			stickerRequest = key;
			stickerLoading.value = true;
			stickerError.value = "";

			const r = await request(q, more ? stickerNext.value : null, "stickers");

			if (stickerRequest !== key) {
				return;
			}

			stickerLoading.value = false;
			stickerError.value = r.error || "";
			stickers.value = more ? [...stickers.value, ...r.items] : r.items;
			stickerNext.value = r.next;
		};

		const onStickerInput = () => {
			clearTimeout(stickerDebounce);
			stickers.value = [];
			stickerDebounce = setTimeout(() => void runStickerSearch(), 350);
		};

		// Back to the trending ones, which load on opening
		const clearStickerSearch = () => {
			if (!stickerQuery.value) {
				return;
			}

			clearTimeout(stickerDebounce);
			stickerRequest = "";
			stickerQuery.value = "";
			stickerLoading.value = false;
			stickerError.value = "";
			stickers.value = [];
			stickerNext.value = null;
		};

		const onStickerScroll = () => {
			const el = stickerGrid.value;

			if (
				el &&
				stickerNext.value &&
				!stickerLoading.value &&
				el.scrollTop + el.clientHeight > el.scrollHeight - 300
			) {
				void runStickerSearch(true);
			}
		};

		// A click sends the link; shift-click puts it in the text box instead
		const emitGif = (gif: Gif, e: MouseEvent) => {
			const link = gifLink(gif, store.state.settings.gifWebp);

			if (e.shiftKey) {
				emit("insert-gif", link);
			} else {
				emit("send-gif", link);
			}

			close(true);
		};

		const sendSticker = (sticker: Gif, e: MouseEvent) => {
			stickerRecent.value = [
				sticker,
				...stickerRecent.value.filter((s) => s.url !== sticker.url),
			].slice(0, 16);
			storage.set("stickerRecent", JSON.stringify(stickerRecent.value));
			emitGif(sticker, e);
		};

		watch(stickerProvider, () => {
			stickers.value = [];

			if (open.value && tab.value === "stickers") {
				void runStickerSearch();
			}
		});

		// Another provider: its own tile images and results (favorites stay)
		watch(provider, () => {
			tiles.value = tileQueries.map((t) => ({...t, image: ""}));
			gifs.value = [];

			if (gifView.value === "results") {
				goHome();
			}

			if (open.value && tab.value === "gifs") {
				void loadTiles();
			}
		});

		const onGifScroll = () => {
			const el = gifGrid.value;

			if (
				el &&
				gifView.value === "results" &&
				gifNext.value &&
				!gifLoading.value &&
				el.scrollTop + el.clientHeight > el.scrollHeight - 300
			) {
				void runSearch(gifQuery.value.trim(), true);
			}
		};

		const isFavorite = (gif: Gif) => favorites.value.some((f) => f.url === gif.url);

		const toggleFavorite = (gif: Gif) => {
			favorites.value = isFavorite(gif)
				? favorites.value.filter((f) => f.url !== gif.url)
				: [gif, ...favorites.value].slice(0, 100);
			storage.set("gifFavorites", JSON.stringify(favorites.value));
		};

		// --- Open / close ---

		function close(refocus: boolean) {
			open.value = false;
			emojiSearch.value = "";
			clearGifSearch();
			clearStickerSearch();
			document.removeEventListener("mousedown", onOutside, true);

			if (refocus) {
				document.getElementById("input")?.focus();
			}
		}

		function onOutside(e: MouseEvent) {
			const target = e.target as HTMLElement;

			if (!panel.value?.contains(target) && !target.closest?.("#gif, #emoji")) {
				close(false);
			}
		}

		const switchTab = (next: Tab) => {
			tab.value = next;

			if (!touchScreen.matches) {
				void nextTick(() => searchInput.value?.focus());
			}

			if (next === "gifs") {
				void loadTiles();
			} else if (next === "stickers") {
				if (stickers.value.length === 0 && !stickerLoading.value) {
					void runStickerSearch();
				}
			} else {
				renderedCount.value = 2;
				renderRest();
			}
		};

		const toggle = (next: Tab) => {
			if (open.value && tab.value === next) {
				close(true);
				return;
			}

			if (!emoji.value) {
				// Drawn a section at a time once it's here
				void loadEmoji().then(() => {
					if (open.value && tab.value === "emoji") {
						renderRest();
					}
				});
			}

			if (!open.value) {
				open.value = true;
				document.addEventListener("mousedown", onOutside, true);
			}

			switchTab(next);
		};

		// The single button opens the tab used last
		const toggleAny = () => {
			if (open.value) {
				close(true);
				return;
			}

			toggle(enabledTabs.value.includes(tab.value) ? tab.value : enabledTabs.value[0]);
		};

		// Swiping sideways switches between GIFs and Emoji (the sidebar doesn't get the swipe)
		let touchStart: {x: number; y: number} | null = null;

		const onTouchStart = (e: TouchEvent) => {
			const t = e.touches[0];
			touchStart = e.touches.length === 1 ? {x: t.clientX, y: t.clientY} : null;
		};

		// A sideways drag is ours: keep the browser from treating it as "back"
		const onTouchMove = (e: TouchEvent) => {
			const t = e.touches[0];

			if (
				touchStart &&
				t &&
				e.cancelable &&
				Math.abs(t.clientX - touchStart.x) > Math.abs(t.clientY - touchStart.y)
			) {
				e.preventDefault();
			}
		};

		const onTouchEnd = (e: TouchEvent) => {
			const t = e.changedTouches[0];

			if (!touchStart || !t || enabledTabs.value.length < 2) {
				return;
			}

			const dx = t.clientX - touchStart.x;
			const dy = t.clientY - touchStart.y;
			touchStart = null;

			if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) {
				return;
			}

			// Swipe left for the tab to the right, and back
			const tabs = enabledTabs.value;
			const next = tabs[tabs.indexOf(tab.value) + (dx < 0 ? 1 : -1)];

			if (next) {
				toggle(next);
			}
		};

		onBeforeUnmount(() => {
			narrowQuery.removeEventListener("change", onNarrowChange);
			document.removeEventListener("mousedown", onOutside, true);
			socket.off("gifs:results", onResults);
			cancelAnimationFrame(renderTimer);
			clearTimeout(debounce);
			clearTimeout(stickerDebounce);
		});

		return {
			open,
			tab,
			panel,
			searchInput,
			gifsEnabled,
			provider,
			providerName,
			stickersEnabled,
			stickerProviderName,
			enabledTabs,
			faceTab,
			stickerQuery,
			stickers,
			stickerLoading,
			stickerError,
			stickerGrid,
			stickerRecent,
			onStickerInput,
			onStickerScroll,
			sendSticker,
			emojiEnabled,
			emojiSearch,
			hovered,
			collapsed,
			emojiGrid,
			emojiGroups,
			shownEmojiGroups,
			renderedEmojiGroups,
			pickEmoji,
			pickFirstEmoji,
			toggleGroup,
			scrollToGroup,
			gifQuery,
			gifView,
			gifs,
			gifLoading,
			gifError,
			gifGrid,
			favorites,
			tiles,
			onGifInput,
			openTile,
			showFavorites,
			goHome,
			onGifScroll,
			isFavorite,
			toggleFavorite,
			sendGif: emitGif,
			toggle,
			toggleAny,
			oneButton,
			onTouchStart,
			onTouchMove,
			onTouchEnd,
			switchTab,
			close,
		};
	},
});
</script>

<template>
	<form :class="['message-search', {opened: searchOpened}]" @submit.prevent="searchMessages">
		<div class="input-wrapper">
			<div class="search-box input" @mousedown.self.prevent="searchInputField?.focus()">
				<span
					v-for="(filter, i) in filters"
					:key="filter.key"
					class="search-chip"
					:data-key="filter.key"
				>
					<span class="search-chip-key">{{ filter.key }}:</span>{{ filter.value
					}}<button
						type="button"
						class="search-chip-remove"
						:aria-label="'Remove ' + filter.key + ' filter'"
						@mousedown.prevent="removeFilter(i)"
					>
						×
					</button>
				</span>
				<input
					ref="searchInputField"
					v-model="text"
					type="search"
					name="search"
					autocomplete="off"
					:placeholder="filters.length ? '' : 'Search messages…'"
					role="combobox"
					aria-autocomplete="list"
					:aria-expanded="suggestions.length > 0"
					aria-controls="search-suggestions"
					@focus="focused = true"
					@blur="onBlur"
					@keydown="onKeydown"
					@input="onInput"
					@keyup.esc="closeSearch"
				/>
			</div>
			<SearchDatePicker
				v-if="dateKey"
				:active-day="calendarDay"
				@pick="pickDate"
				@hover="calendarDay = $event"
			/>
			<ul
				v-else-if="suggestions.length"
				id="search-suggestions"
				class="search-suggestions"
				role="listbox"
			>
				<li
					v-for="(item, i) in suggestions"
					:key="item.label"
					role="option"
					:aria-selected="i === highlighted"
					:class="{active: i === highlighted}"
					@mousedown.prevent="pick(item)"
					@mousemove="highlighted = i"
				>
					<span class="search-suggestion-label">{{ item.label }}</span>
					<span v-if="item.hint" class="search-suggestion-hint">{{ item.hint }}</span>
				</li>
			</ul>
		</div>
		<button
			v-if="!onSearchPage"
			class="search"
			type="button"
			aria-label="Search messages in this channel"
			@mousedown.prevent="toggleSearch"
		/>
	</form>
</template>

<style>
form.message-search {
	display: flex;
}

form.message-search .input-wrapper {
	display: flex;
}

form.message-search .search-box {
	display: flex;
	align-items: center;
	flex-wrap: nowrap;
	gap: 4px;
	width: 100%;
	height: auto !important;
	margin: 7px 0;
	padding: 0 8px;
	border: 0;
	color: var(--body-color);
	/* From the theme's colours, so dark themes get a dark box */
	background-color: color-mix(in srgb, var(--body-color) 4%, var(--window-bg-color));
	cursor: text;
	overflow: hidden;
}

/* #chat outranks themes written for the old white search box, which set its
   text black ("form.message-search .input-wrapper input"); the box now takes
   the theme's own colours, so its text has to as well */
#chat form.message-search .search-box input {
	flex: 1;
	min-width: 60px;
	height: 100%;
	margin: 0;
	padding: 0;
	border: 0;
	outline: 0;
	color: inherit;
	background: transparent;
	font: inherit;
	appearance: none;
}

#chat form.message-search .search-box input::placeholder {
	color: var(--body-color-muted);
	opacity: 1;
}

/* A filter, kept apart from the search words: "from: carol" */
form.message-search .search-chip {
	display: inline-flex;
	align-items: center;
	flex: none;
	gap: 3px;
	max-width: 60%;
	padding: 0 2px 0 7px;
	border-radius: calc(var(--border-radius) + 1px);
	background: color-mix(in srgb, var(--link-color) 20%, transparent);
	color: var(--body-color);
	font-size: 13px;
	line-height: 22px;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

form.message-search .search-chip-key {
	color: var(--body-color-muted);
	font-weight: 600;
}

form.message-search .search-chip-remove {
	width: 18px;
	color: var(--body-color-muted);
	font-size: 14px;
	line-height: 1;
}

form.message-search .search-chip-remove:hover {
	color: var(--body-color);
}

form.message-search .search-suggestions {
	position: absolute;
	top: 46px;
	left: 7px;
	right: 7px;
	max-width: 360px;
	margin: 0;
	padding: 4px;
	list-style: none;
	background: var(--window-bg-color);
	border: 1px solid color-mix(in srgb, var(--body-color) 15%, var(--window-bg-color));
	border-radius: 6px;
	box-shadow: 0 4px 12px color-mix(in srgb, var(--shadow-color) 15%, transparent);
	z-index: 2;
}

form.message-search .search-suggestions li {
	display: flex;
	align-items: baseline;
	gap: 8px;
	padding: 5px 8px;
	border-radius: calc(var(--border-radius) + 1px);
	font-size: 13px;
	line-height: 1.4;
	cursor: pointer;
}

form.message-search .search-suggestions li.active {
	background: color-mix(in srgb, var(--link-color) 15%, transparent);
}

form.message-search .search-suggestion-label {
	font-weight: 600;
}

form.message-search .search-suggestion-hint {
	color: var(--body-color-muted);
}

@media (min-width: 480px) {
	form.message-search .search-box {
		min-width: 140px;
	}

	form.message-search .search-box:focus-within {
		min-width: 260px;
	}
}

form.message-search .input-wrapper {
	position: absolute;
	top: 45px;
	left: 0;
	right: 0;
	z-index: 1;
	height: 0;
	overflow: hidden;
	background: var(--window-bg-color);
}

form.message-search .input-wrapper .search-box {
	margin: 7px;
}

form.message-search.opened .input-wrapper {
	height: 50px;
	overflow: visible;
}

#chat form.message-search button {
	display: flex;
	color: var(--icon-color);
}
</style>

<script lang="ts">
import {computed, defineComponent, onMounted, PropType, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import eventbus from "../js/eventbus";
import {ClientNetwork, ClientChan} from "../js/types";
import {ChanType} from "../../shared/types/chan";
import {
	filterFromWord,
	formatDay,
	hasValues,
	parseSearch,
	serializeSearch,
	type SearchFilter,
	type SearchFilterKey,
} from "../js/helpers/searchQuery";
import {endsInQuote} from "../../shared/searchTerms";
import SearchDatePicker from "./SearchDatePicker.vue";

type Suggestion =
	| {kind: "key"; key: SearchFilterKey; label: string; hint: string}
	| {kind: "value"; key: SearchFilterKey; value: string; label: string; hint?: string};

const keyHints: Record<SearchFilterKey, string> = {
	from: "a person",
	has: "a link",
	before: "a date",
	after: "a date",
	on: "a date",
};

const keyOrder: SearchFilterKey[] = ["from", "has", "before", "after", "on"];

export default defineComponent({
	name: "MessageSearchForm",
	components: {SearchDatePicker},
	props: {
		network: {type: Object as PropType<ClientNetwork>, required: true},
		channel: {type: Object as PropType<ClientChan>, required: true},
	},
	setup(props) {
		const searchOpened = ref(false);
		const filters = ref<SearchFilter[]>([]);
		const text = ref("");
		const focused = ref(false);
		const highlighted = ref(-1);
		const router = useRouter();
		const route = useRoute();

		const searchInputField = ref<HTMLInputElement | null>(null);

		// The query as the server reads it: filters first, then the words
		const searchInput = computed(() => {
			const parsed = parseSearch(text.value);
			const merged = [...filters.value];

			for (const f of parsed.filters) {
				if (!merged.some((m) => m.key === f.key)) {
					merged.push(f);
				}
			}

			return serializeSearch(merged, parsed.text);
		});

		const setQuery = (query: string) => {
			const parsed = parseSearch(query);
			filters.value = parsed.filters;
			text.value = parsed.text;
		};

		const onSearchPage = computed(() => {
			return route.name === "SearchResults";
		});

		watch(route, (newValue) => {
			if (newValue.query.q) {
				setQuery(String(newValue.query.q));
			}
		});

		onMounted(() => {
			setQuery(String(route.query.q || ""));
			searchOpened.value = onSearchPage.value;

			if (searchInputField.value && !searchInput.value && searchOpened.value) {
				searchInputField.value.focus();
			}
		});

		// The word being typed: the text after the last space
		const currentWord = computed(() => text.value.slice(text.value.lastIndexOf(" ") + 1));

		const nicks = computed(() => {
			if (props.channel.type === ChanType.QUERY) {
				return [...new Set([props.channel.name, props.network.nick])];
			}

			return props.channel.users.map((u) => u.nick);
		});

		// Typing a date filter's value shows the calendar
		const dateKey = computed(() => {
			const typed = /^(before|after|on):/i.exec(currentWord.value);
			return focused.value && typed ? (typed[1].toLowerCase() as SearchFilterKey) : null;
		});

		const calendarDay = ref(formatDay(new Date()));

		watch(dateKey, (key, before) => {
			if (key && !before) {
				calendarDay.value = formatDay(new Date());
			}
		});

		const suggestions = computed<Suggestion[]>(() => {
			if (!focused.value || dateKey.value) {
				return [];
			}

			const word = currentWord.value;
			const typed = /^(from|has):("?)(.*)$/i.exec(word);

			if (typed) {
				const key = typed[1].toLowerCase() as SearchFilterKey;
				const partial = typed[3].toLowerCase();

				if (key === "has") {
					return hasValues
						.filter((v) => v.startsWith(partial))
						.map((v) => ({
							kind: "value",
							key,
							value: v,
							label: v,
							hint: "messages with a link",
						}));
				}

				return nicks.value
					.filter((n) => n.toLowerCase().startsWith(partial))
					.sort((a, b) => a.localeCompare(b))
					.slice(0, 8)
					.map((n) => ({kind: "value", key, value: n, label: n}));
			}

			// Filters that could start here: all of them in an empty box,
			// or the ones the word is the start of
			const used = new Set(filters.value.map((f) => f.key));
			const lower = word.toLowerCase();

			return keyOrder
				.filter((key) => !used.has(key) && (lower === "" || key.startsWith(lower)))
				.filter(() => lower !== "" || text.value === "")
				.map((key) => ({kind: "key", key, label: key + ":", hint: keyHints[key]}));
		});

		watch(suggestions, (list) => {
			// Pick the first one with Enter while typing a filter's value;
			// in an empty box Enter still searches
			highlighted.value = list.length && list[0].kind === "value" ? 0 : -1;
		});

		const addFilter = (filter: SearchFilter) => {
			filters.value = [...filters.value.filter((f) => f.key !== filter.key), filter];
		};

		const replaceCurrentWord = (replacement: string) => {
			text.value = text.value.slice(0, text.value.lastIndexOf(" ") + 1) + replacement;
		};

		const pick = (item: Suggestion) => {
			if (item.kind === "key") {
				replaceCurrentWord(item.key + ":");
			} else {
				addFilter({key: item.key, value: item.value});
				replaceCurrentWord("");
				text.value = text.value.trimEnd();
			}

			searchInputField.value?.focus();
		};

		// A finished "from:carol " turns into a chip
		const onInput = () => {
			// A space inside quotes is part of the phrase
			if (!text.value.endsWith(" ") || endsInQuote(text.value)) {
				return;
			}

			const words = text.value.trimEnd().split(" ");
			const filter = filterFromWord(words[words.length - 1]);

			if (filter) {
				addFilter(filter);
				words.pop();
				text.value = words.join(" ") + (words.length ? " " : "");
			}
		};

		const pickDate = (day: string) => {
			if (!dateKey.value) {
				return;
			}

			addFilter({key: dateKey.value, value: day});
			replaceCurrentWord("");
			text.value = text.value.trimEnd();
			searchInputField.value?.focus();
		};

		const moveDay = (by: number) => {
			const [y, m, d] = calendarDay.value.split("-").map(Number);
			calendarDay.value = formatDay(new Date(y, m - 1, d + by));
		};

		const removeFilter = (index: number) => {
			filters.value = filters.value.filter((_, i) => i !== index);
			searchInputField.value?.focus();
		};

		const onKeydown = (event: KeyboardEvent) => {
			const list = suggestions.value;

			if (dateKey.value) {
				const moves: Record<string, number> = {
					ArrowLeft: -1,
					ArrowRight: 1,
					ArrowUp: -7,
					ArrowDown: 7,
				};

				if (event.key in moves) {
					event.preventDefault();
					moveDay(moves[event.key]);
					return;
				}

				if (event.key === "Enter" || event.key === "Tab") {
					event.preventDefault();
					// A date typed in full wins over the calendar's
					const typed = filterFromWord(currentWord.value);
					pickDate(typed ? typed.value : calendarDay.value);
					return;
				}
			}

			if (event.key === "ArrowDown" && list.length) {
				event.preventDefault();
				highlighted.value = (highlighted.value + 1) % list.length;
			} else if (event.key === "ArrowUp" && list.length) {
				event.preventDefault();
				highlighted.value = (highlighted.value - 1 + list.length) % list.length;
			} else if (
				(event.key === "Enter" || event.key === "Tab") &&
				list.length &&
				(highlighted.value >= 0 || event.key === "Tab")
			) {
				event.preventDefault();
				pick(list[Math.max(highlighted.value, 0)]);
			} else if (event.key === "Backspace" && text.value === "" && filters.value.length) {
				// Back into the last chip, as text to edit
				event.preventDefault();
				const last = filters.value[filters.value.length - 1];
				filters.value = filters.value.slice(0, -1);
				text.value = `${last.key}:${last.value}`;
			}
		};

		const closeSearch = () => {
			if (!onSearchPage.value) {
				filters.value = [];
				text.value = "";
				searchOpened.value = false;
			}
		};

		const onBlur = () => {
			focused.value = false;
			closeSearch();
		};

		const toggleSearch = () => {
			if (searchOpened.value) {
				searchInputField.value?.blur();
				return;
			}

			searchOpened.value = true;
			searchInputField.value?.focus();
		};

		const searchMessages = (event: Event) => {
			event.preventDefault();

			if (!searchInput.value) {
				return;
			}

			setQuery(searchInput.value);

			router
				.push({
					name: "SearchResults",
					params: {
						id: props.channel.id,
					},
					query: {
						q: searchInput.value,
					},
				})
				.catch((err) => {
					if (err.name === "NavigationDuplicated") {
						// Search for the same query again
						eventbus.emit("re-search");
					}
				});
		};

		return {
			searchOpened,
			filters,
			text,
			focused,
			highlighted,
			suggestions,
			dateKey,
			calendarDay,
			searchInputField,
			pick,
			pickDate,
			onInput,
			onKeydown,
			onBlur,
			removeFilter,
			closeSearch,
			toggleSearch,
			searchMessages,
			onSearchPage,
		};
	},
});
</script>

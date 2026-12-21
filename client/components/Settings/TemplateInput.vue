<template>
	<div :class="['template-input', {multiline}]">
		<div
			ref="backdrop"
			:class="['template-input-backdrop', 'template-text', 'input', fieldClass]"
			aria-hidden="true"
		>
			<span v-for="(token, index) in tokens" :key="index" :class="`template-${token.kind}`">{{
				token.text
			}}</span>{{ "\n" }}
		</div>
		<textarea
			v-if="multiline"
			:id="id"
			ref="field"
			:value="modelValue"
			:class="['template-input-field', 'input', fieldClass]"
			:rows="rows"
			:placeholder="placeholder"
			spellcheck="false"
			@input="onInput"
			@scroll="syncScroll"
			@focus="$emit('focus')"
			@keydown="onKeydown"
			@keyup.left.right.home.end="updateSuggest"
			@click="updateSuggest"
			@blur="closeSuggest"
		/>
		<input
			v-else
			:id="id"
			ref="field"
			:value="modelValue"
			type="text"
			:class="['template-input-field', 'input', fieldClass]"
			:placeholder="placeholder"
			autocomplete="off"
			spellcheck="false"
			@input="onInput"
			@scroll="syncScroll"
			@focus="$emit('focus')"
			@keydown="onKeydown"
			@keyup.left.right.home.end="updateSuggest"
			@click="updateSuggest"
			@blur="closeSuggest"
		/>
		<div
			v-if="suggest"
			ref="mirror"
			:class="['template-input-backdrop', 'template-input-mirror', 'input', fieldClass]"
			aria-hidden="true"
		>
			{{ suggest.before }}<span ref="marker">​</span>
		</div>
		<ul
			v-if="suggest && matches.length > 0"
			class="textcomplete-menu template-suggest"
			role="listbox"
			:style="{left: `${suggestPos.left}px`, top: `${suggestPos.top}px`}"
		>
			<li
				v-for="(match, index) in matches"
				:key="match.name"
				:class="['textcomplete-item', {active: index === suggestIndex}]"
				role="option"
				:aria-selected="index === suggestIndex"
				@mousedown.prevent="accept(match)"
			>
				<code class="template-suggest-name">{{ match.name }}</code>
				<span class="template-suggest-title">{{ match.title }}</span>
			</li>
		</ul>
	</div>
</template>

<style>
.template-input {
	position: relative;
}

.template-input .template-input-backdrop {
	position: absolute;
	inset: 0;
	margin: 0 !important;
	overflow: hidden;
	white-space: pre;
	pointer-events: none;
	border-color: transparent;
	color: var(--body-color);
}

.template-input.multiline .template-input-backdrop {
	white-space: pre-wrap;
	overflow-wrap: break-word;
}

/* Both layers must lay text out the same way: .input's line height is for
   a one-line box, textarea.input sets its own, so set both here */
.template-input.multiline .template-input-backdrop,
.template-input.multiline .template-input-field {
	padding: 6px 10px;
	line-height: 1.5;
}

/* The real field only shows its caret and border: its text is drawn by the
   copy below. Listed under the settings and edit-window input rules too,
   which set a background and text colour with more weight. */
.template-input .template-input-field,
.setting-section .template-input .template-input-field,
#connect .network-form .template-input .template-input-field {
	position: relative;
	display: block;
	background: transparent;
	color: transparent;
	caret-color: var(--body-color);
}

.template-input .template-input-field::placeholder {
	color: var(--ui-text-muted);
}

.template-input .template-input-field::selection {
	color: transparent;
	background: color-mix(in srgb, var(--accent-color) 35%, transparent);
}

.template-input textarea.template-input-field {
	height: auto;
	resize: none;
	overflow-y: auto;
}

/* The shared .input height is for one line */
.template-input.multiline .template-input-backdrop {
	height: auto;
}

/* Highlighting, also used outside the field (template-text). Pills keep the
   text's width, so the caret stays in line with the copy below. */
.template-text .template-placeholder {
	border-radius: 4px;
	background: var(--ui-surface-active);
	box-shadow: 0 0 0 2px var(--ui-surface-active);
	color: var(--ui-surface-active-text);
}

.template-text .template-unknown {
	text-decoration: wavy underline var(--ui-danger);
	text-underline-offset: 3px;
}

.template-text .template-command {
	color: var(--accent-color);
}

.template-input .template-input-mirror {
	visibility: hidden;
	height: auto;
}

.template-input .template-suggest {
	z-index: 10;
	min-width: 240px;
	max-width: 360px;
}

.template-input .template-suggest .textcomplete-item {
	display: flex;
	align-items: baseline;
	gap: 10px;
}

.template-input .template-suggest-name {
	flex: none;
	font-family: var(--font-family-mono);
	font-size: 13px;
	background: none;
	padding: 0;
}

.template-input .template-suggest-title {
	overflow: hidden;
	text-overflow: ellipsis;
	color: var(--ui-text-muted);
	font-size: 13px;
}

.template-text .template-escape {
	color: var(--ui-text-muted);
}
</style>

<script lang="ts">
import {computed, defineComponent, nextTick, type PropType, ref} from "vue";
import {templateTokens} from "../../js/userActions";

// A text field that highlights {placeholders} and, for lines, /commands.
// The real field is transparent over a highlighted copy of its text.
export default defineComponent({
	name: "TemplateInput",
	props: {
		modelValue: {type: String, default: ""},
		id: {type: String, default: undefined},
		placeholder: {type: String, default: ""},
		multiline: {type: Boolean, default: false},
		// Extra class on both layers, so fonts match (e.g. monospace)
		fieldClass: {type: String, default: ""},
		// Offered after typing "{"
		suggestions: {
			type: Array as PropType<{name: string; title: string}[]>,
			default: () => [],
		},
	},
	emits: {
		"update:modelValue": (value: string) => typeof value === "string",
		focus: () => true,
	},
	setup(props, {emit, expose}) {
		const field = ref<HTMLInputElement | HTMLTextAreaElement | null>(null);
		const backdrop = ref<HTMLElement | null>(null);

		const tokens = computed(() => templateTokens(props.modelValue, props.multiline));
		const rows = computed(() => Math.max(3, props.modelValue.split("\n").length + 1));

		// "{" autocomplete: the text before the caret, while it ends in "{word"
		const mirror = ref<HTMLElement | null>(null);
		const marker = ref<HTMLElement | null>(null);
		const suggest = ref<{before: string; query: string} | null>(null);
		const suggestIndex = ref(0);
		const suggestPos = ref({left: 0, top: 0});

		const matches = computed(() =>
			suggest.value
				? props.suggestions.filter((s) =>
						s.name.slice(1).startsWith(suggest.value!.query.toLowerCase())
					)
				: []
		);

		const closeSuggest = () => {
			suggest.value = null;
		};

		const updateSuggest = () => {
			const el = field.value;

			if (!el || props.suggestions.length === 0 || el.selectionStart !== el.selectionEnd) {
				closeSuggest();
				return;
			}

			const before = el.value.slice(0, el.selectionStart ?? 0);
			// Not after "{{", which is a literal brace
			const found = /(?<!\{)\{(\w*)$/.exec(before);

			if (!found) {
				closeSuggest();
				return;
			}

			if (suggest.value?.query !== found[1]) {
				suggestIndex.value = 0;
			}

			suggest.value = {before, query: found[1]};

			// Under the caret, from a hidden copy of the text up to it
			void nextTick(() => {
				if (!marker.value || !field.value) {
					return;
				}

				suggestPos.value = {
					left: Math.min(
						marker.value.offsetLeft - field.value.scrollLeft,
						field.value.offsetWidth - 240
					),
					top:
						marker.value.offsetTop -
						field.value.scrollTop +
						marker.value.offsetHeight +
						4,
				};
			});
		};

		const accept = (match: {name: string}) => {
			const el = field.value;

			if (!el || !suggest.value) {
				return;
			}

			const end = el.selectionStart ?? el.value.length;
			el.setRangeText(match.name, end - suggest.value.query.length - 1, end, "end");
			emit("update:modelValue", el.value);
			closeSuggest();
		};

		const onKeydown = (event: KeyboardEvent) => {
			// The caret may have moved since the list opened (arrow keys, Home)
			if (suggest.value) {
				updateSuggest();
			}

			if (!suggest.value || matches.value.length === 0) {
				return;
			}

			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				const by = event.key === "ArrowDown" ? 1 : -1;
				suggestIndex.value =
					(suggestIndex.value + by + matches.value.length) % matches.value.length;
			} else if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				accept(matches.value[suggestIndex.value]);
			} else if (event.key === "Escape") {
				// Close the list, not the editor around it
				event.preventDefault();
				event.stopPropagation();
				closeSuggest();
			}
		};

		const syncScroll = () => {
			if (field.value && backdrop.value) {
				backdrop.value.scrollTop = field.value.scrollTop;
				backdrop.value.scrollLeft = field.value.scrollLeft;
			}
		};

		const onInput = (event: Event) => {
			emit("update:modelValue", (event.target as HTMLInputElement).value);
			syncScroll();
			updateSuggest();
		};

		// Put text at the caret (or over the selection), as if typed
		const insert = (text: string) => {
			const el = field.value;

			if (!el) {
				return;
			}

			el.focus();
			el.setRangeText(
				text,
				el.selectionStart ?? el.value.length,
				el.selectionEnd ?? el.value.length,
				"end"
			);
			emit("update:modelValue", el.value);
		};

		expose({insert});

		return {
			accept,
			backdrop,
			closeSuggest,
			field,
			marker,
			matches,
			mirror,
			onInput,
			onKeydown,
			rows,
			suggest,
			suggestIndex,
			suggestPos,
			syncScroll,
			tokens,
			updateSuggest,
		};
	},
});
</script>

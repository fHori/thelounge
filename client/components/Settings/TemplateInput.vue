<template>
	<div :class="['template-input', {multiline}]">
		<div
			ref="backdrop"
			:class="['template-input-backdrop', 'input', fieldClass]"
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
		/>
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

.template-input .template-input-field {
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

/* Pills keep the text's width, so the caret stays in line with the copy below */
.template-input .template-placeholder {
	border-radius: 4px;
	background: var(--ui-surface-active);
	box-shadow: 0 0 0 2px var(--ui-surface-active);
	color: var(--ui-surface-active-text);
}

.template-input .template-unknown {
	text-decoration: wavy underline var(--ui-danger);
	text-underline-offset: 3px;
}

.template-input .template-command {
	color: var(--accent-color);
}

.template-input .template-escape {
	color: var(--ui-text-muted);
}
</style>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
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

		const syncScroll = () => {
			if (field.value && backdrop.value) {
				backdrop.value.scrollTop = field.value.scrollTop;
				backdrop.value.scrollLeft = field.value.scrollLeft;
			}
		};

		const onInput = (event: Event) => {
			emit("update:modelValue", (event.target as HTMLInputElement).value);
			syncScroll();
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

		return {backdrop, field, onInput, rows, syncScroll, tokens};
	},
});
</script>

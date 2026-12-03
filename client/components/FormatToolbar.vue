<template>
	<div
		v-if="visible"
		class="format-toolbar"
		role="toolbar"
		aria-label="Formatting"
		@mousedown.prevent
	>
		<template v-for="(group, i) in groups" :key="i">
			<span v-if="i > 0" class="format-toolbar-divider" />
			<button
				v-for="button in group"
				:key="button.name"
				type="button"
				:class="[
					'format-button',
					`format-${button.name}`,
					'tooltipped tooltipped-n tooltipped-no-touch',
				]"
				:aria-label="button.label"
				:aria-pressed="button.toggle ? active.includes(button.name) : undefined"
				@touchend.prevent="run(button.name)"
				@click="run(button.name)"
			>
				<span class="format-icon" aria-hidden="true" />
			</button>
		</template>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onMounted, onUnmounted, PropType, ref, watch} from "vue";
import {
	applyEdit,
	clearSelection,
	FormatName,
	formats,
	isFormatted,
	rainbowSelection,
	toggleFormat,
} from "../js/helpers/formatSelection";
import {useStore} from "../js/store";
import constants from "../js/constants";

type ButtonName = FormatName | "rainbow" | "clear";

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

export default defineComponent({
	name: "FormatToolbar",
	props: {
		input: {type: Object as PropType<HTMLTextAreaElement>, required: false},
	},
	setup(props) {
		const store = useStore();
		const visible = ref(false);
		const active = ref<string[]>([]);

		const groups = computed(
			() =>
				[
					[
						{name: "bold", label: `Bold (${mod}B)`, toggle: true},
						{name: "italic", label: `Italic (${mod}I)`, toggle: true},
						{name: "underline", label: `Underline (${mod}U)`, toggle: true},
						{name: "strikethrough", label: `Strikethrough (${mod}S)`, toggle: true},
					],
					[
						{name: "monospace", label: `Code (${mod}M)`, toggle: true},
						{name: "spoiler", label: "Spoiler", toggle: true},
					],
					[
						{
							name: "rainbow",
							label:
								store.state.settings.enableRainbowHotkey === false
									? "Rainbow"
									: `Rainbow (${mod}R)`,
							toggle: false,
						},
						{name: "clear", label: "Clear formatting", toggle: false},
					],
				] as {name: ButtonName; label: string; toggle: boolean}[][]
		);

		const update = () => {
			const input = props.input;

			// Desktop only: phones have their own text menu
			if (
				window.innerWidth <= constants.mobileViewportPixels ||
				!input ||
				document.activeElement !== input ||
				input.selectionStart === input.selectionEnd
			) {
				visible.value = false;
				return;
			}

			const {value, selectionStart: start, selectionEnd: end} = input;
			visible.value = true;
			active.value = (Object.keys(formats) as FormatName[]).filter((name) =>
				isFormatted(value, start, end, name)
			);
		};

		const run = (name: ButtonName) => {
			const input = props.input;

			if (!input) {
				return;
			}

			const {value, selectionStart: start, selectionEnd: end} = input;

			if (start === end) {
				return;
			}

			const edit =
				name === "rainbow"
					? rainbowSelection(value, start, end)
					: name === "clear"
						? clearSelection(value, start, end)
						: toggleFormat(value, start, end, name);

			applyEdit(input, edit);
			update();
		};

		const hide = () => {
			visible.value = false;
		};

		const bind = (input?: HTMLTextAreaElement, old?: HTMLTextAreaElement) => {
			old?.removeEventListener("blur", hide);
			old?.removeEventListener("select", update);
			input?.addEventListener("blur", hide);
			input?.addEventListener("select", update);
		};

		watch(() => props.input, bind);

		onMounted(() => {
			// Fires for textarea selections too, in every current browser
			document.addEventListener("selectionchange", update);
			bind(props.input);
		});

		onUnmounted(() => {
			document.removeEventListener("selectionchange", update);
			bind(undefined, props.input);
		});

		return {visible, active, groups, run};
	},
});
</script>

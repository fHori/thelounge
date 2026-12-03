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
				:aria-pressed="
					button.name === 'color'
						? paletteOpen
						: button.toggle
							? active.includes(button.name)
							: undefined
				"
				@touchend.prevent="run(button.name)"
				@click="run(button.name)"
			>
				<span class="format-icon" aria-hidden="true" />
			</button>
		</template>
		<div v-if="paletteOpen" class="format-palette">
			<div class="format-palette-layers">
				<button
					v-for="option in layers"
					:key="option.layer"
					type="button"
					:aria-pressed="layer === option.layer"
					@touchend.prevent="layer = option.layer"
					@click="layer = option.layer"
				>
					{{ option.label }}
				</button>
			</div>
			<div class="format-palette-swatches">
				<button
					v-for="(colorName, n) in colorNames"
					:key="n"
					type="button"
					:class="[
						'format-swatch',
						`irc-bg${n}`,
						'tooltipped tooltipped-n tooltipped-no-touch',
					]"
					:aria-label="colorName"
					:aria-pressed="current === n"
					@touchend.prevent="pick(n)"
					@click="pick(n)"
				/>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onMounted, onUnmounted, PropType, ref, watch} from "vue";
import {
	applyEdit,
	clearSelection,
	colorNames,
	Colors,
	colorSelection,
	FormatName,
	formats,
	isFormatted,
	rainbowSelection,
	selectionColors,
	toggleFormat,
} from "../js/helpers/formatSelection";
import {useStore} from "../js/store";
import constants from "../js/constants";

type ButtonName = FormatName | "color" | "rainbow" | "clear";
type Layer = "fg" | "bg";

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

export default defineComponent({
	name: "FormatToolbar",
	props: {
		input: {type: Object as PropType<HTMLTextAreaElement>, required: false},
	},
	emits: ["edit"],
	setup(props, {emit}) {
		const store = useStore();
		const visible = ref(false);
		const active = ref<string[]>([]);
		const colors = ref<Colors | null>(null);
		const paletteOpen = ref(false);
		const layer = ref<Layer>("fg");
		const layers: {layer: Layer; label: string}[] = [
			{layer: "fg", label: "Text"},
			{layer: "bg", label: "Background"},
		];
		const current = computed(() =>
			layer.value === "fg" ? colors.value?.fg : colors.value?.bg
		);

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
						{name: "color", label: "Colour", toggle: false},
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
				paletteOpen.value = false;
				return;
			}

			const {value, selectionStart: start, selectionEnd: end} = input;
			visible.value = true;
			active.value = (Object.keys(formats) as FormatName[]).filter((name) =>
				isFormatted(value, start, end, name)
			);
			colors.value = selectionColors(value, start, end);
		};

		const run = (name: ButtonName) => {
			const input = props.input;

			if (name === "color") {
				paletteOpen.value = !paletteOpen.value;
				return;
			}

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
			emit("edit");
			update();
		};

		const pick = (n: number) => {
			const input = props.input;

			if (!input || input.selectionStart === input.selectionEnd) {
				return;
			}

			const {value, selectionStart: start, selectionEnd: end} = input;
			applyEdit(input, colorSelection(value, start, end, {[layer.value]: n}));
			emit("edit");
			update();
		};

		const hide = () => {
			visible.value = false;
			paletteOpen.value = false;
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

		return {
			visible,
			active,
			groups,
			run,
			paletteOpen,
			layer,
			layers,
			current,
			colorNames,
			pick,
		};
	},
});
</script>

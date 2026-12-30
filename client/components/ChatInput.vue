<template>
	<form id="form" method="post" action="" @submit.prevent="onSubmit" @mousedown="focusFromBox">
		<div v-if="channel.replyingTo" class="reply-bar">
			<span class="reply-bar-text">
				Replying to <strong>{{ channel.replyingTo.nick }}</strong><span
					v-if="channel.replyingTo.text"
					class="reply-bar-snippet"
					>"{{ channel.replyingTo.text }}"</span
				>
			</span>
			<button
				class="reply-bar-close"
				type="button"
				aria-label="Cancel reply"
				@click="cancelReply"
			>
				&times;
			</button>
		</div>
		<FormatToolbar :input="input" @edit="hideAutocomplete" />
		<div v-if="showPreview" class="format-preview" aria-hidden="true">
			<ParsedMessage :text="channel.pendingMessage" :network="network" />
		</div>
		<!-- upload.ts sizes it over the message box while uploading -->
		<svg id="upload-progressbar" width="0" height="0" aria-hidden="true">
			<rect class="upload-progress-ring" pathLength="100" />
			<g class="upload-progress-tail">
				<rect v-for="i in 24" :key="i" pathLength="100" :style="{'--fade': (i - 1) / 24}" />
			</g>
			<rect class="upload-progress-head" pathLength="100" />
		</svg>
		<span v-if="store.state.settings.showInputNick" id="nick">{{ network.nick }}</span>
		<label for="input" class="sr-only">Message input</label>
		<textarea
			id="input"
			ref="input"
			dir="auto"
			class="mousetrap"
			enterkeyhint="send"
			autocomplete="off"
			:value="channel.pendingMessage"
			:placeholder="getInputPlaceholder(channel)"
			@input="setPendingMessage"
			@keypress.enter.exact.prevent="onEnter"
			@blur="onBlur"
		/>
		<span
			v-if="store.state.serverConfiguration?.fileUpload"
			id="upload-tooltip"
			class="tooltipped tooltipped-w tooltipped-no-touch"
			aria-label="Upload file"
			@click="openFileUpload"
		>
			<input
				id="upload-input"
				ref="uploadInput"
				type="file"
				aria-labelledby="upload"
				multiple
				@change="onUploadInputChange"
			/>
			<button
				id="upload"
				type="button"
				aria-label="Upload file"
				:disabled="!store.state.isConnected"
			/>
		</span>
		<ExpressionPicker @pick="insertText" @send-gif="sendGif" @insert-gif="insertGif" />
		<span
			id="submit-tooltip"
			class="tooltipped tooltipped-w tooltipped-no-touch"
			data-tooltip="Send message"
		>
			<button
				id="submit"
				type="submit"
				aria-label="Send message"
				:disabled="!store.state.isConnected"
			/>
		</span>
	</form>
</template>

<script lang="ts">
import {codeAsMonospace} from "../js/helpers/codeAsMonospace";
import Mousetrap from "mousetrap";
import {wrapCursor} from "undate";
import autocompletion from "../js/autocompletion";
import {commands} from "../js/commands/index";
import socket from "../js/socket";
import upload from "../js/upload";

type GifFileEvent = {
	id: string;
	data?: ArrayBuffer | Uint8Array;
	type?: string;
	error?: string;
};
import eventbus from "../js/eventbus";
import {
	computed,
	watch,
	defineComponent,
	nextTick,
	onMounted,
	PropType,
	ref,
	onUnmounted,
} from "vue";
import type {ClientNetwork, ClientChan} from "../js/types";
import {useStore} from "../js/store";
import ExpressionPicker from "./ExpressionPicker.vue";
import {ChanType} from "../../shared/types/chan";
import {feature} from "../js/features";
import {replyPreviewText} from "../../shared/irc";
import {startsWithNick} from "../js/helpers/quoteReply";
import type {TypingStatus} from "../../shared/types/typing";

const TYPING_THROTTLE_MS = 3000;
import drafts from "../js/drafts";
import FormatToolbar from "./FormatToolbar.vue";
import ParsedMessage from "./ParsedMessage.vue";
import {
	applyEdit,
	FormatName,
	hasFormatting,
	rainbowSelection,
	toggleFormat,
} from "../js/helpers/formatSelection";

const formattingHotkeys = {
	"mod+k": "\x03",
	"mod+b": "\x02",
	"mod+u": "\x1F",
	"mod+i": "\x1D",
	"mod+o": "\x0F",
	"mod+s": "\x1e",
	"mod+m": "\x11",
	"mod+r": "/rainbow",
};

// With text selected, these toggle the format on it
const selectionHotkeys: Record<string, FormatName> = {
	"mod+b": "bold",
	"mod+u": "underline",
	"mod+i": "italic",
	"mod+s": "strikethrough",
	"mod+m": "monospace",
};

// Autocomplete bracket and quote characters like in a modern IDE
// For example, select `text`, press `[` key, and it becomes `[text]`
const bracketWraps = {
	'"': '"',
	"'": "'",
	"(": ")",
	"<": ">",
	"[": "]",
	"{": "}",
	"*": "*",
	"`": "`",
	"~": "~",
	_: "_",
};

export default defineComponent({
	name: "ChatInput",
	components: {ExpressionPicker, FormatToolbar, ParsedMessage},
	props: {
		network: {type: Object as PropType<ClientNetwork>, required: true},
		channel: {type: Object as PropType<ClientChan>, required: true},
	},
	setup(props) {
		const store = useStore();
		const input = ref<HTMLTextAreaElement>();
		const uploadInput = ref<HTMLInputElement>();
		const autocompletionRef = ref<ReturnType<typeof autocompletion>>();
		let lastTypingSent = 0;
		let typingPauseTimeout: ReturnType<typeof setTimeout> | null = null;

		const clearTypingPauseTimeout = () => {
			if (typingPauseTimeout !== null) {
				clearTimeout(typingPauseTimeout);
				typingPauseTimeout = null;
			}
		};

		onUnmounted(() => {
			clearTypingPauseTimeout();
		});

		const setInputSize = () => {
			void nextTick(() => {
				if (!input.value) {
					return;
				}

				const style = window.getComputedStyle(input.value);
				const lineHeight = parseFloat(style.lineHeight) || 1;

				// Start by resetting height before computing as scrollHeight does not
				// decrease when deleting characters
				input.value.style.height = "";

				// Use scrollHeight to calculate how many lines there are in input, and ceil the value
				// because some browsers tend to incorrently round the values when using high density
				// displays or using page zoom feature
				input.value.style.height = `${
					Math.ceil(input.value.scrollHeight / lineHeight) * lineHeight
				}px`;
			});
		};

		const sendTypingStatus = (status: TypingStatus, channel: ClientChan = props.channel) => {
			if (store.state.settings.typing !== "on" || !store.state.isConnected) {
				return;
			}

			if (channel.type !== ChanType.CHANNEL && channel.type !== ChanType.QUERY) {
				return;
			}

			const now = Date.now();

			if (status === "active" && now - lastTypingSent < TYPING_THROTTLE_MS) {
				return;
			}

			if (status === "active") {
				lastTypingSent = now;
			}

			socket.emit("typing", {target: channel.id, status});
		};

		const setPendingMessage = (e: Event) => {
			const text = (e.target as HTMLInputElement).value;
			props.channel.pendingMessage = text;
			props.channel.inputHistoryPosition = 0;
			setInputSize();

			// No need to send typing indicators for / commands
			if (text.length > 0 && text[0] !== "/") {
				sendTypingStatus("active");

				if (typingPauseTimeout) {
					clearTimeout(typingPauseTimeout);
				}

				typingPauseTimeout = setTimeout(() => {
					typingPauseTimeout = null;
					sendTypingStatus("paused");
				}, TYPING_THROTTLE_MS);
			} else if (text.length === 0) {
				if (typingPauseTimeout) {
					clearTimeout(typingPauseTimeout);
					typingPauseTimeout = null;
				}

				sendTypingStatus("done");
			}
		};

		// The input can't show formatting, so a line above it does
		const showPreview = computed(() => hasFormatting(props.channel.pendingMessage));

		// Hands over the link for a picked GIF: the provider's, or with rehosting on,
		// one from the user's file host (the server fetches the GIF)
		const withGifLink = (url: string, then: (link: string) => void) => {
			if (!store.state.settings.gifRehost || !store.state.serverConfiguration?.fileUpload) {
				then(url);
				return;
			}

			const id = Math.random().toString(36).slice(2);

			const onFile = (data: GifFileEvent) => {
				if (data.id !== id) {
					return;
				}

				socket.off("gifs:file", onFile);

				if (data.error || !data.data) {
					store.commit(
						"currentUserVisibleError",
						data.error || "The GIF couldn't be rehosted"
					);
					return;
				}

				const ext =
					data.type === "video/mp4" ? "mp4" : data.type === "image/webp" ? "webp" : "gif";
				const file = new File([data.data as BlobPart], `${id}.${ext}`, {
					type: data.type || "image/gif",
				});
				upload.uploadThen(file, then);
			};

			socket.on("gifs:file", onFile);
			socket.emit("gifs:fetch", {id, url});

			// No answer (e.g. disconnected): stop waiting
			setTimeout(() => socket.off("gifs:file", onFile), 60000);
		};

		// Puts text (e.g. an emoji from the picker) at the cursor, replacing any selection
		const insertText = (text: string) => {
			const el = input.value;
			const value = props.channel.pendingMessage || "";
			const start = el ? el.selectionStart : value.length;
			const end = el ? el.selectionEnd : value.length;

			props.channel.pendingMessage = value.slice(0, start) + text + value.slice(end);
			props.channel.inputHistoryPosition = 0;
			setInputSize();

			void nextTick(() => {
				if (el) {
					el.focus();
					el.selectionStart = el.selectionEnd = start + text.length;
				}
			});
		};

		// A GIF from the picker goes out right away
		const sendGif = (url: string) => {
			const target = props.channel.id;
			withGifLink(url, (link) => socket.emit("input", {target, text: link}));
		};

		// Or, shift-clicked, its link goes in the text box, spaced from the text around it
		const insertGif = (url: string) => {
			const channel = props.channel;

			withGifLink(url, (link) => {
				const value = channel.pendingMessage || "";

				// Rehosting takes a moment: the user may be in another channel by now
				if (props.channel !== channel || !input.value) {
					channel.pendingMessage = value + (/\S$/.test(value) ? " " : "") + link + " ";
					return;
				}

				const before = value.slice(0, input.value.selectionStart);
				const after = value.slice(input.value.selectionEnd);
				insertText((/\S$/.test(before) ? " " : "") + link + (/^\s/.test(after) ? "" : " "));
			});
		};

		const getInputPlaceholder = (channel: ClientChan) => {
			if (channel.type === ChanType.CHANNEL || channel.type === ChanType.QUERY) {
				return `Write to ${channel.name}`;
			}

			return "";
		};

		const onSubmit = () => {
			if (!input.value) {
				return;
			}

			// Triggering click event opens the virtual keyboard on mobile
			// This can only be called from another interactive event (e.g. button click)
			input.value.click();
			input.value.focus();

			if (!store.state.isConnected) {
				return false;
			}

			const target = props.channel.id;
			const text = props.channel.pendingMessage;

			if (text.length === 0) {
				return false;
			}

			if (autocompletionRef.value) {
				autocompletionRef.value.hide();
			}

			props.channel.inputHistoryPosition = 0;
			props.channel.pendingMessage = "";
			input.value.value = "";
			setInputSize();

			// Store new message in history if last message isn't already equal
			if (props.channel.inputHistory[1] !== text) {
				props.channel.inputHistory.splice(1, 0, text);
			}

			// Limit input history to a 100 entries
			if (props.channel.inputHistory.length > 100) {
				props.channel.inputHistory.pop();
			}

			const replyTo = props.channel.replyingTo?.msgid;
			const replyNick = props.channel.replyingTo?.nick;
			const quote = props.channel.replyingTo?.quote;
			props.channel.replyingTo = null;

			if (text[0] === "/") {
				const args = text.substring(1).split(" ");
				const cmd = args.shift()?.toLowerCase();

				if (!cmd) {
					return false;
				}

				if (Object.prototype.hasOwnProperty.call(commands, cmd) && commands[cmd](args)) {
					return false;
				}
			}

			// Commands are sent as typed; "//text" is a message
			const isMessage = text[0] !== "/" || text[1] === "/";
			let sent =
				isMessage && store.state.settings.codeAsMonospace ? codeAsMonospace(text) : text;

			// A reply on a server without +reply quotes the message it answers
			if (quote && isMessage) {
				sent = quote + (sent.startsWith("//") ? sent.slice(1) : sent);
			} else if (quote && /^\/me /i.test(text)) {
				// An action is a message too: the quote goes in front of its text
				const action = text.slice(4);
				sent =
					"/me " +
					quote +
					(store.state.settings.codeAsMonospace ? codeAsMonospace(action) : action);
			}

			// A threaded reply in a channel names who it answers, for clients
			// without +reply. Not your own message, and not in front of a code
			// block, which has to start its line.
			if (
				replyTo &&
				replyNick &&
				isMessage &&
				props.channel.type === ChanType.CHANNEL &&
				replyNick.toLowerCase() !== props.network.nick.toLowerCase() &&
				!text.startsWith("```") &&
				!startsWithNick(text, replyNick)
			) {
				sent = replyNick + ": " + (sent.startsWith("//") ? sent.slice(1) : sent);
			}

			socket.emit("input", {target, text: sent, ...(replyTo && {replyTo})});

			if (typingPauseTimeout) {
				clearTimeout(typingPauseTimeout);
				typingPauseTimeout = null;
			}

			sendTypingStatus("done");
			lastTypingSent = 0;
		};

		// The suggestion list takes Enter on keydown, but misses it when the browser
		// reports another key code (229, from input methods): don't send then either
		const onEnter = () => {
			if (!autocompletionRef.value?.pick()) {
				onSubmit();
			}
		};

		const onUploadInputChange = () => {
			if (!uploadInput.value || !uploadInput.value.files) {
				return;
			}

			const files = Array.from(uploadInput.value.files);
			upload.triggerUpload(files);
			uploadInput.value.value = ""; // Reset <input> element so you can upload the same file
		};

		const openFileUpload = () => {
			uploadInput.value?.click();
		};

		const cancelReply = () => {
			props.channel.replyingTo = null;
		};

		const onReplyStart = (data: {
			msgid?: string;
			id?: number;
			nick: string;
			text: string;
			quote?: string;
		}) => {
			if (!data.msgid && !data.quote) {
				return;
			}

			props.channel.replyingTo = {
				msgid: data.msgid,
				id: data.id,
				nick: data.nick || "Unknown",
				text: replyPreviewText(data.text) || "",
				quote: data.quote,
			};

			input.value?.focus();
		};

		// A format ending in a colour code would open the colour list
		const hideAutocomplete = () => {
			autocompletionRef.value?.hide();
		};

		const blurInput = () => {
			input.value?.blur();
		};

		const onEscape = () => {
			cancelReply();
			blurInput();
		};

		const onBlur = (e: FocusEvent) => {
			// Don't hide autocomplete if clicking on the autocomplete menu itself
			// The click event needs to complete before we hide the menu
			const eventTarget = e.target as HTMLElement;

			if (eventTarget.id === "input" && eventTarget.classList.contains("mousetrap")) {
				return;
			}

			if (autocompletionRef.value) {
				autocompletionRef.value.hide();
			}
		};

		watch(
			() => props.channel,
			(_channel, previous) => {
				if (autocompletionRef.value) {
					autocompletionRef.value.hide();
				}

				// The input is shared by all channels: one left mid-message is
				// told the typing stopped, rather than the next one being told
				// it paused
				if (typingPauseTimeout !== null) {
					clearTypingPauseTimeout();
					sendTypingStatus("done", previous);
				}

				lastTypingSent = 0;
			}
		);

		watch(
			() => [props.channel, props.channel.pendingMessage] as const,
			([channel, text], [previousChannel]) => {
				setInputSize();

				if (channel === previousChannel) {
					drafts.save(props.network.uuid, channel, text);
				}
			}
		);

		onMounted(() => {
			eventbus.on("escapekey", onEscape);
			eventbus.on("reply:start", onReplyStart);

			if (store.state.settings.autocomplete) {
				if (!input.value) {
					throw new Error("ChatInput autocomplete: input element is not available");
				}

				autocompletionRef.value = autocompletion(input.value);
			}

			const inputTrap = Mousetrap(input.value);

			let enabledHotkeys = Object.keys(formattingHotkeys);

			// Allow disable /rainbow hotkey
			if (store.state.settings.enableRainbowHotkey === false) {
				enabledHotkeys = enabledHotkeys.filter((k) => k !== "mod+r");
			}

			inputTrap.bind(enabledHotkeys, function (e, key) {
				// With the quick switcher on, Ctrl+K opens it (like Discord)
				if (key === "mod+k" && feature("quickSwitcher")) {
					store.commit("quickSwitcherOpen", true);
					return false;
				}

				const modifier = formattingHotkeys[key];

				if (!e.target) {
					return;
				}

				const target = e.target as HTMLTextAreaElement;
				const {value, selectionStart: start, selectionEnd: end} = target;

				if (start !== end && (key in selectionHotkeys || key === "mod+r")) {
					applyEdit(
						target,
						key === "mod+r"
							? rainbowSelection(value, start, end)
							: toggleFormat(value, start, end, selectionHotkeys[key])
					);
					hideAutocomplete();

					return false;
				}

				// eslint-disable-next-line eqeqeq
				if (modifier === "/rainbow" && input.value != null) {
					if (input.value.value.startsWith(modifier)) {
						return false;
					}

					input.value.value = `${modifier} ${input.value.value}`;
					setPendingMessage(e);

					return false;
				}

				wrapCursor(
					e.target as HTMLTextAreaElement,
					modifier,
					(e.target as HTMLTextAreaElement).selectionStart ===
						(e.target as HTMLTextAreaElement).selectionEnd
						? ""
						: modifier
				);

				return false;
			});

			inputTrap.bind(Object.keys(bracketWraps), function (e, key) {
				if (
					(e.target as HTMLTextAreaElement)?.selectionStart !==
					(e.target as HTMLTextAreaElement).selectionEnd
				) {
					wrapCursor(e.target as HTMLTextAreaElement, key, bracketWraps[key]);

					return false;
				}
			});

			inputTrap.bind(["up", "down"], (e, key) => {
				if (
					store.state.isAutoCompleting ||
					(e.target as HTMLTextAreaElement).selectionStart !==
						(e.target as HTMLTextAreaElement).selectionEnd ||
					!input.value
				) {
					return;
				}

				const onRow = (
					input.value.value.slice(undefined, input.value.selectionStart).match(/\n/g) ||
					[]
				).length;
				const totalRows = (input.value.value.match(/\n/g) || []).length;

				const {channel} = props;

				if (channel.inputHistoryPosition === 0) {
					channel.inputHistory[channel.inputHistoryPosition] = channel.pendingMessage;
				}

				if (key === "up" && onRow === 0) {
					if (channel.inputHistoryPosition < channel.inputHistory.length - 1) {
						channel.inputHistoryPosition++;
					} else {
						return;
					}
				} else if (
					key === "down" &&
					channel.inputHistoryPosition > 0 &&
					onRow === totalRows
				) {
					channel.inputHistoryPosition--;
				} else {
					return;
				}

				channel.pendingMessage = channel.inputHistory[channel.inputHistoryPosition];
				input.value.value = channel.pendingMessage;
				setInputSize();

				return false;
			});

			if (store.state.serverConfiguration?.fileUpload) {
				upload.mounted();
			}
		});

		onUnmounted(() => {
			eventbus.off("escapekey", onEscape);
			eventbus.off("reply:start", onReplyStart);

			if (autocompletionRef.value) {
				autocompletionRef.value.destroy();
				autocompletionRef.value = undefined;
			}

			upload.unmounted();
			upload.abort();
		});

		// Like Discord, a click anywhere in the chat box that isn't a control puts you in the
		// input. mousedown, so focus never leaves it and the caret stays where it was
		const focusFromBox = (event: MouseEvent) => {
			const target = event.target as Element | null;

			if (
				event.button !== 0 ||
				!input.value ||
				target?.closest(
					"textarea, button, input, a, label, .tooltipped, .reply-bar, .format-toolbar, .format-preview, .expression-picker-wrap"
				)
			) {
				return;
			}

			event.preventDefault();
			input.value.focus();
		};

		return {
			store,
			input,
			focusFromBox,
			uploadInput,
			onUploadInputChange,
			openFileUpload,
			blurInput,
			hideAutocomplete,
			onBlur,
			setInputSize,
			upload,
			getInputPlaceholder,
			showPreview,
			onSubmit,
			onEnter,
			setPendingMessage,
			insertText,
			sendGif,
			insertGif,
			cancelReply,
		};
	},
});
</script>

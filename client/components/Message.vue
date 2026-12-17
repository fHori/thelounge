<template>
	<div
		:id="'msg-' + prettyMessage.id"
		:class="[
			'msg',
			{
				self: prettyMessage.self,
				highlight: prettyMessage.highlight,
				'is-focused': isFocused,
				'previous-source': isPreviousSource,
				'is-reply-target': isReplyTarget,
				'blend-continued': blend?.continued,
				'blend-continues': blend?.continues,
				'blend-fence': blend?.fence,
			},
		]"
		:data-type="prettyMessage.type"
		:data-command="prettyMessage.command"
		:data-from="
			prettyMessage.from &&
			(prettyMessage.from.shoutbox
				? prettyMessage.from.original_nick
				: prettyMessage.from.nick)
		"
		:data-bridged="prettyMessage.from?.shoutbox"
		:data-msgid="message.msgid"
		@touchstart.passive="onTouchStart"
		@touchend="onTouchEnd"
		@touchmove="onTouchCancel"
		@touchcancel="onTouchCancel"
	>
		<span
			aria-hidden="true"
			:aria-label="messageTimeLocale"
			class="time tooltipped tooltipped-e"
			>{{ `${messageTime}&#32;` }}
		</span>
		<template v-if="prettyMessage.type === 'unhandled'">
			<span class="from">[{{ prettyMessage.command }}]</span>
			<span class="content">
				<span v-for="(param, id) in prettyMessage.params" :key="id">{{
					`&#32;${param}&#32;`
				}}</span>
			</span>
		</template>
		<template v-else-if="isAction()">
			<span class="from"><span class="only-copy" aria-hidden="true">***&nbsp;</span></span>
			<component :is="messageComponent" :network="network" :message="prettyMessage" />
		</template>
		<template v-else-if="prettyMessage.type === 'action'">
			<span class="from"><span class="only-copy">*&nbsp;</span></span>
			<span class="content" dir="auto">
				<ReplyContext
					v-if="message.replyTo && !sameReplyAsPrevious"
					:message="message"
					:parent-in-history="parentInHistory"
					:parent="replyParent"
					@scroll-to-parent="scrollToParent"
				/>
				<ReplyContext
					v-else-if="quoteReply"
					:message="message"
					:parent-in-history="true"
					:parent="quoteParent"
					:unverified="!quoteFound"
					@scroll-to-parent="scrollToQuoted"
				/>
				<StatusmsgMarker :group="prettyMessage.statusmsgGroup" />
				<MessageBadges :message="message" :network="network" />
				<Username
					:user="prettyMessage.from"
					:network="network"
					:channel="channel"
					dir="auto"
				/>&#32;<ParsedMessage
					:message="shownMessage"
					:no-previews="previewsOff"
					:preview-network="network"
				/>
				<div v-if="shownPreviews.length" class="previews">
					<LinkPreview
						v-for="preview in shownPreviews"
						:key="preview.link"
						:keep-scroll-position="keepScrollPosition"
						:link="preview"
						:channel="channel"
					/>
				</div>
				<MessageReactions
					v-if="message.msgid"
					:message="message"
					:channel="channel"
					:network="network"
				/>
			</span>
		</template>
		<template v-else>
			<span v-if="prettyMessage.type === 'message'" class="from">
				<template v-if="prettyMessage.from && prettyMessage.from.nick">
					<span class="only-copy" aria-hidden="true">&lt;</span>
					<Username :user="prettyMessage.from" :network="network" :channel="channel" />
					<span class="only-copy" aria-hidden="true">&gt;&nbsp;</span>
				</template>
			</span>
			<span v-else-if="prettyMessage.type === 'plugin'" class="from">
				<template v-if="prettyMessage.from && prettyMessage.from.nick">
					<span class="only-copy" aria-hidden="true">[</span>
					{{ prettyMessage.from.nick }}
					<span class="only-copy" aria-hidden="true">]&nbsp;</span>
				</template>
			</span>
			<span v-else class="from">
				<template v-if="prettyMessage.from && prettyMessage.from.nick">
					<span class="only-copy" aria-hidden="true">-</span>
					<Username :user="prettyMessage.from" :network="network" :channel="channel" />
					<span class="only-copy" aria-hidden="true">-&nbsp;</span>
				</template>
			</span>
			<span class="content" dir="auto">
				<ReplyContext
					v-if="message.replyTo && !sameReplyAsPrevious"
					:message="message"
					:parent-in-history="parentInHistory"
					:parent="replyParent"
					@scroll-to-parent="scrollToParent"
				/>
				<ReplyContext
					v-else-if="quoteReply"
					:message="message"
					:parent-in-history="true"
					:parent="quoteParent"
					:unverified="!quoteFound"
					@scroll-to-parent="scrollToQuoted"
				/>
				<span
					v-if="prettyMessage.showInActive"
					aria-label="This message was shown in your active channel"
					class="msg-shown-in-active tooltipped tooltipped-e"
					><span></span
				></span>
				<StatusmsgMarker :group="prettyMessage.statusmsgGroup" />
				<MessageBadges :message="message" :network="network" />
				<span v-if="blend?.code" :class="['blend-code-line', 'blend-code-' + blend.code]"
					><code
						v-if="highlightedLine !== null"
						class="hljs"
						v-html="highlightedLine" /><ParsedMessage
						v-else
						:network="network"
						:message="shownMessage"
						:no-previews="previewsOff"
						:preview-network="network"
				/></span>
				<ParsedMessage
					v-else
					:network="network"
					:message="shownMessage"
					:no-previews="previewsOff"
					:preview-network="network"
				/>
				<div v-if="shownPreviews.length" class="previews">
					<LinkPreview
						v-for="preview in shownPreviews"
						:key="preview.link"
						:keep-scroll-position="keepScrollPosition"
						:link="preview"
						:channel="channel"
					/>
				</div>
				<MessageReactions
					v-if="message.msgid"
					:message="message"
					:channel="channel"
					:network="network"
				/>
			</span>
			<span
				:class="[
					'actions',
					{
						'beside-msg-actions': hasReplyButton || hasReactButton,
						'beside-two-msg-actions': hasReplyButton && hasReactButton,
					},
				]"
			>
				<i
					v-for="(action, id) in messageActions"
					:key="id"
					:class="['msg-action', action.class]"
					@click="action.callback(prettyMessage)"
				></i>
			</span>
		</template>
		<div v-if="hasReplyButton || hasReactButton" class="msg-actions">
			<span
				v-if="hasReactButton"
				class="tooltipped tooltipped-w tooltipped-no-touch"
				aria-label="Add reaction"
				><button
					class="msg-action-react"
					aria-label="Add reaction"
					@click.stop="addReaction"
			/></span>
			<span
				v-if="hasReplyButton"
				class="tooltipped tooltipped-w tooltipped-no-touch"
				aria-label="Reply"
				><button
					class="msg-action-reply"
					aria-label="Reply"
					@click.stop="canQuoteReply ? replyToMessage() : startReply()"
			/></span>
		</div>
	</div>
</template>

<style scoped>
#chat .msg .actions {
	display: inline-flex;
	align-items: center;
	gap: 0.25rem;
	margin-left: auto;
	opacity: 0;
	pointer-events: none;
	position: absolute;
	height: 20px;
	z-index: 1;
	top: 0;
	right: 5px;
}

/* Leave room for the reply icon (.msg-actions) at the right edge */
#chat .msg .actions.beside-msg-actions {
	right: 30px;
}

#chat .msg .actions.beside-two-msg-actions {
	right: 52px;
}

#chat .msg:hover .actions,
#chat .msg:focus-within .actions,
#chat .msg.is-focused .actions {
	opacity: 1;
	pointer-events: auto;
}
</style>

<script lang="ts">
import type {BlendRow} from "../js/helpers/blendLines";
import {computed, defineComponent, onBeforeUnmount, PropType, watch} from "vue";
import dayjs from "dayjs";

import constants from "../js/constants";
import eventbus from "../js/eventbus";
import {localeFormat} from "../js/helpers/localetime";
import Username from "./Username.vue";
import LinkPreview from "./LinkPreview.vue";
import {isChannelPreviewBlocked, isPreviewBlocked} from "../js/previewBlocklist";
import ParsedMessage from "./ParsedMessage.vue";
import ReplyContext from "./ReplyContext.vue";
import {askForParent, lookedUpParent, msgidsOf} from "../js/replyParents";
import {router, switchToChannel} from "../js/router";
import {
	buildQuote,
	findQuoted,
	parseQuoteReply,
	quoteSearchWords,
	withoutQuote,
} from "../js/helpers/quoteReply";
import {serializeSearch} from "../js/helpers/searchQuery";
import {highlight} from "../js/helpers/codeHighlight";
import {cleanIrcMessage, hasIrcFormatting} from "../../shared/irc";
import MessageTypes from "./MessageTypes";
import StatusmsgMarker from "./StatusmsgMarker.vue";
import MessageReactions from "./MessageReactions.vue";
import MessageBadges from "./MessageBadges.vue";
import {canReact, pickReaction} from "../js/reactions";

import type {ClientChan, ClientMessage, ClientNetwork} from "../js/types";
import {MessageType} from "../../shared/types/msg";
import {useStore} from "../js/store";
import {parser as shoutboxParser} from "../js/helpers/shoutbox-bridge/parser";
import {ChanType} from "../../shared/types/chan";

MessageTypes.ParsedMessage = ParsedMessage;
MessageTypes.LinkPreview = LinkPreview;
MessageTypes.Username = Username;

// Rows are mounted again whenever the rendered window moves or the channel is
// opened again, so a message's times are formatted once
const formattedTimes = new WeakMap<ClientMessage, {format: string; time: string; locale: string}>();

function formattedTime(message: ClientMessage, format: string) {
	let cached = formattedTimes.get(message);

	if (!cached || cached.format !== format) {
		const time = dayjs(message.time);
		cached = {format, time: time.format(format), locale: time.format(localeFormat)};
		formattedTimes.set(message, cached);
	}

	return cached;
}

export default defineComponent({
	name: "Message",
	components: {
		...MessageTypes,
		ReplyContext,
		StatusmsgMarker,
		MessageReactions,
		MessageBadges,
	},
	props: {
		message: {type: Object as PropType<ClientMessage>, required: true},
		channel: {type: Object as PropType<ClientChan>, required: false},
		network: {type: Object as PropType<ClientNetwork>, required: true},
		keepScrollPosition: Function as PropType<() => void>,
		isPreviousSource: Boolean,
		sameReplyAsPrevious: Boolean,
		// Set when "Join pasted lines" draws this line as part of a group
		blend: {type: Object as PropType<BlendRow | null>, default: null},
		isFocused: Boolean,
	},
	setup(props) {
		const store = useStore();
		let longPressTimer: ReturnType<typeof setTimeout> | null = null;
		let highlightTimer: ReturnType<typeof setTimeout> | null = null;

		const timeFormat = computed(() => {
			let format: keyof typeof constants.timeFormats;

			if (store.state.settings.use12hClock) {
				format = store.state.settings.showSeconds ? "msg12hWithSeconds" : "msg12h";
			} else {
				format = store.state.settings.showSeconds ? "msgWithSeconds" : "msgDefault";
			}

			return constants.timeFormats[format];
		});

		const formatted = computed(() => formattedTime(props.message, timeFormat.value));
		const messageTime = computed(() => formatted.value.time);
		const messageTimeLocale = computed(() => formatted.value.locale);

		const messageComponent = computed(() => {
			return "message-" + (props.message.type || "invalid"); // TODO: force existence of type in sharedmsg
		});

		// A line of a joined ``` block that names its language, coloured; null
		// shows it as it is (IRC formatting in it, or the highlighter loading)
		const highlightedLine = computed(() => {
			// Monospace is code already ("Send code as IRC monospace" adds it)
			const text = props.message.text?.replace(/\x11/g, "");

			if (
				!props.blend?.language ||
				!store.state.settings.codeFormatting ||
				!store.state.settings.codeHighlighting ||
				!text ||
				hasIrcFormatting(text)
			) {
				return null;
			}

			return highlight(text, props.blend.language);
		});

		const canReply = computed(() => {
			// Quote replies are wanted everywhere, threaded ones aren't sent
			if (
				!props.network.serverOptions.supportsReply ||
				store.state.settings.replyStyle === "quote"
			) {
				return false;
			}

			const t = props.message.type;
			return (
				t === MessageType.MESSAGE || t === MessageType.ACTION || t === MessageType.NOTICE
			);
		});

		const parentLoaded = computed(
			() =>
				!!props.message.replyTo &&
				!!props.channel &&
				msgidsOf(props.channel).has(props.message.replyTo)
		);

		// The parent as the server found it, for one that isn't loaded
		const replyParent = computed(() =>
			props.message.replyTo && props.channel && !parentLoaded.value
				? (lookedUpParent(props.channel.id, props.message.replyTo) ?? null)
				: null
		);

		// Somewhere to jump to
		const parentInHistory = computed(() => parentLoaded.value || replyParent.value !== null);

		watch(
			parentLoaded,
			(loaded) => {
				if (!loaded && props.message.replyTo && props.channel) {
					askForParent(props.channel.id, props.message.replyTo);
				}
			},
			{immediate: true}
		);

		const isAction = () => {
			if (!props.message.type) {
				return false;
			}

			return typeof MessageTypes["message-" + props.message.type] !== "undefined";
		};

		// IRC Bridge formatter
		const prettyMessage = computed(() => {
			if (
				props.channel?.type !== ChanType.CHANNEL ||
				!store.state.settings.beautifyBridgedMessages ||
				(props.message.type !== MessageType.MESSAGE &&
					props.message.type !== MessageType.ACTION)
			) {
				return props.message;
			}

			return shoutboxParser(props.message, props.network, props.channel);
		});

		// A channel listed in the network's settings gets no previews
		const previewsOff = computed(
			() => !!props.channel && isChannelPreviewBlocked(props.network, props.channel.name)
		);

		// Previews of blocked links, senders and channels stay hidden, even
		// ones saved before they were blocked
		const shownPreviews = computed(() =>
			previewsOff.value
				? []
				: (prettyMessage.value.previews || []).filter(
						(preview) =>
							!isPreviewBlocked(prettyMessage.value, preview.link, props.network)
					)
		);

		// A reply made with the quote button: shown with a reply preview like
		// a threaded reply, and the text without the quote
		const quoteReply = computed(() => {
			const t = props.message.type;

			if (props.message.replyTo || (t !== MessageType.MESSAGE && t !== MessageType.ACTION)) {
				return null;
			}

			return parseQuoteReply(prettyMessage.value.text);
		});

		const quoteParent = computed(() =>
			quoteReply.value
				? {
						id: 0,
						time: 0,
						nick: quoteReply.value.nick,
						// The quoted message as it shows here: its own reply, not
						// a quote it carried in turn
						text: cleanIrcMessage(withoutQuote(quoteReply.value.quote)),
					}
				: null
		);

		// Messages as they're shown, which is what the quote button quotes: a
		// shoutbox bridge's message as its user's, without the bridge's prefix
		const shownAs = (message: ClientMessage) =>
			props.channel?.type === ChanType.CHANNEL &&
			store.state.settings.beautifyBridgedMessages &&
			(message.type === MessageType.MESSAGE || message.type === MessageType.ACTION)
				? shoutboxParser(message, props.network, props.channel)
				: message;

		const findQuotedMessage = () =>
			quoteReply.value && props.channel
				? findQuoted(
						props.channel.messages,
						quoteReply.value,
						new Date(props.message.time).getTime(),
						shownAs
					)
				: undefined;

		// Whether the quoted message is in what's loaded, with those words from
		// that person. Anyone can type a quote, so one that isn't is shown as
		// such rather than like a reply the server vouches for.
		const quoteFound = computed(() => findQuotedMessage() !== undefined);

		const shownMessage = computed(() =>
			quoteReply.value
				? {...prettyMessage.value, text: quoteReply.value.rest}
				: prettyMessage.value
		);

		// Quote-style reply button (fork setting), for networks without IRCv3
		// replies. Not mixed with the threaded one: a bouncer that splits a
		// multiline message gives only its first line a msgid, so lines next
		// to each other would get different reply buttons.
		const canQuoteReply = computed(() => {
			if (store.state.settings.enableReplyToMessage === false) {
				return false;
			}

			if (canReply.value) {
				return false;
			}

			return Boolean(prettyMessage.value.from?.nick && props.message.text);
		});

		// One toolbar button for either reply style, so both look and sit the
		// same. The quote button keeps to plain messages, as it always has.
		const hasReplyButton = computed(() => {
			if (canReply.value) {
				return !!props.message.msgid;
			}

			const t = prettyMessage.value.type;
			return (
				canQuoteReply.value &&
				t !== MessageType.UNHANDLED &&
				t !== MessageType.ACTION &&
				!isAction()
			);
		});

		const hasReactButton = computed(() =>
			canReact(
				store.state.settings.experimentalReactions === true,
				props.network,
				props.channel,
				props.message
			)
		);

		const addReaction = () => {
			if (props.message.msgid) {
				pickReaction(props.message.msgid);
			}
		};

		const messageActions = computed(() => {
			return (
				(
					prettyMessage.value as ClientMessage & {
						actions?: Array<{
							class: string;
							callback: (message: ClientMessage) => void;
						}>;
					}
				).actions || []
			);
		});

		const replyToMessage = () => {
			const nick = prettyMessage.value.from?.nick;
			// Quoting a quote reply quotes its reply, not the whole chain
			const content = prettyMessage.value.text && withoutQuote(prettyMessage.value.text);

			if (!nick || !content) {
				return;
			}

			const replyText = buildQuote(
				nick,
				content,
				store.state.settings.replyToMessagePlainText
			);

			// The reply bar shows who and what; the quote is only added when
			// the reply is sent, so the input never shows formatting codes
			eventbus.emit("reply:start", {
				id: props.message.id,
				nick,
				text: content,
				quote: replyText,
			});
		};

		const isReplyTarget = computed(() => {
			const target = props.channel?.replyingTo;

			if (!target) {
				return false;
			}

			return target.msgid
				? target.msgid === props.message.msgid
				: target.id === props.message.id;
		});

		const startReply = () => {
			// prettyMessage: a bridged shoutbox message is addressed to the
			// shoutbox user, not to the bridge bot that relayed it
			eventbus.emit("reply:start", {
				msgid: props.message.msgid,
				nick: prettyMessage.value.from?.nick,
				text: prettyMessage.value.text,
			});
		};

		// Scroll to a message and highlight it for a moment
		const flash = (el: Element) => {
			const wasHighlighted = el.classList.contains("highlight");

			el.scrollIntoView({block: "center", behavior: "smooth"});
			el.classList.add("highlight");

			if (highlightTimer !== null) {
				clearTimeout(highlightTimer);
			}

			highlightTimer = setTimeout(() => {
				highlightTimer = null;

				// We don't want to reset e.g. pings/keyword matches
				if (!wasHighlighted) {
					el.classList.remove("highlight");
				}
			}, 2000);
		};

		// The quoted message, if it's loaded; otherwise a search for it
		const scrollToQuoted = () => {
			const quote = quoteReply.value;

			if (!quote || !props.channel) {
				return;
			}

			const target = findQuotedMessage();

			if (target) {
				const el = document.getElementById("msg-" + target.id);

				if (el) {
					flash(el);
				} else {
					switchToChannel(props.channel, target.id, new Date(target.time).getTime());
				}

				return;
			}

			// Search finds messages by who sent them, which for a shoutbox user
			// is the bridge bot
			const nick = quote.nick.toLowerCase();
			const bridged = props.channel.messages
				.map(shownAs)
				.find((m) => m.from?.shoutbox && m.from.nick?.toLowerCase() === nick);
			const sender = bridged?.from?.original_nick ?? quote.nick;

			void router.push({
				name: "SearchResults",
				params: {id: props.channel.id},
				query: {
					q: serializeSearch(
						[{key: "from", value: sender}],
						quoteSearchWords(quote.quote)
					),
				},
			});
		};

		const scrollToParent = () => {
			if (!props.message.replyTo) {
				return;
			}

			const el = document.querySelector(
				`.msg[data-msgid="${CSS.escape(props.message.replyTo)}"]`
			);

			if (!el) {
				// Not drawn: loaded but out of view, or not loaded at all. The
				// message list jumps to it, fetching it from storage if needed.
				const replyTo = props.message.replyTo;
				const target =
					props.channel?.messages.find((m) => m.msgid === replyTo) ?? replyParent.value;

				if (props.channel && target) {
					switchToChannel(props.channel, target.id, new Date(target.time).getTime());
				}

				return;
			}

			flash(el);
		};

		const onTouchStart = () => {
			if (props.message.msgid && canReply.value) {
				longPressTimer = setTimeout(() => {
					longPressTimer = null;
					startReply();
				}, 500);
			}
		};

		const clearLongPress = () => {
			if (longPressTimer !== null) {
				clearTimeout(longPressTimer);
				longPressTimer = null;
			}
		};

		const onTouchEnd = (e: TouchEvent) => {
			if (longPressTimer === null && props.message.msgid && canReply.value) {
				e.preventDefault();
			}

			clearLongPress();
		};

		const onTouchCancel = () => {
			clearLongPress();
		};

		onBeforeUnmount(() => {
			clearLongPress();

			if (highlightTimer !== null) {
				clearTimeout(highlightTimer);
			}
		});

		return {
			highlightedLine,
			quoteReply,
			quoteParent,
			quoteFound,
			shownMessage,
			scrollToQuoted,
			timeFormat,
			prettyMessage,
			shownPreviews,
			previewsOff,
			messageTime,
			messageTimeLocale,
			messageComponent,
			canReply,
			parentInHistory,
			replyParent,
			isAction,
			canQuoteReply,
			hasReplyButton,
			hasReactButton,
			addReaction,
			isReplyTarget,
			messageActions,
			replyToMessage,
			startReply,
			scrollToParent,
			onTouchStart,
			onTouchEnd,
			onTouchCancel,
		};
	},
});
</script>

import {h as createElement, VNode} from "vue";
import {hasIrcFormatting} from "../../../shared/irc";
import parseStyle from "./ircmessageparser/parseStyle";
import {highlight} from "./codeHighlight";
import {inlineCodeRx} from "./codeAsMonospace";
import findChannels, {ChannelPart} from "./ircmessageparser/findChannels";
import {findLinks, LinkPart} from "../../../shared/linkify";
import findEmoji, {EmojiPart} from "./ircmessageparser/findEmoji";
import findNames, {NamePart} from "./ircmessageparser/findNames";
import merge, {MergedParts} from "./ircmessageparser/merge";
import emojiMap from "./fullnamemap.json" with {type: "json"};
import LinkPreviewToggle from "../../components/LinkPreviewToggle.vue";
import LinkPreviewFetch from "../../components/LinkPreviewFetch.vue";
import LinkPreviewFileSize from "../../components/LinkPreviewFileSize.vue";
import InlineChannel from "../../components/InlineChannel.vue";
import Username from "../../components/Username.vue";
import {ClientMessage, ClientNetwork} from "../types";
import {MessageType} from "../../../shared/types/msg";
import {isPreviewBlocked} from "../previewBlocklist";

const emojiModifiersRegex = /[\u{1f3fb}-\u{1f3ff}]|\u{fe0f}/gu;

export type ParseOptions = {
	// Show `backtick` spans and ``` fenced blocks as code
	code?: boolean;
	// Colour the code in blocks that name their language
	highlight?: boolean;
	// False in a channel with link previews turned off
	previews?: boolean;
	// The network whose lists of links without previews apply
	previewNetwork?: ClientNetwork;
};

type CodePart = {start: number; end: number; ticks: number};

function findCode(text: string): CodePart[] {
	return Array.from(text.matchAll(inlineCodeRx), (match) => ({
		start: match.index,
		end: match.index + match[0].length,
		ticks: match[1].length,
	}));
}

// Only the part of each fragment between start and end
function clip(fragments: FragmentType[], start: number, end: number) {
	return fragments
		.filter((f) => f.end > start && f.start < end)
		.map((f) => ({
			...f,
			start: Math.max(f.start, start),
			end: Math.min(f.end, end),
			text: f.text.slice(Math.max(start - f.start, 0), Math.min(end, f.end) - f.start),
		}));
}

// Backticks stay in the text, hidden, so copying gives back what was sent
const hiddenTicks = (text: string) =>
	createElement("span", {class: "only-copy", "aria-hidden": "true"}, text);

const fence = "```";
const controlCodesRx = /[\u0000-\u0009\u000B-\u001F]/g;

type CodeBlock = {
	end: number;
	// Kept hidden: the opening fence with its language, and the closing one
	open: string;
	close: string;
	lines: string[];
	// What the opening fence names, as in ```sh
	language?: string;
};

// A ``` fenced block starting at lines[start], if it's closed further down:
// "```lang" or "```first line" opens it, a line ending in ``` closes it.
function findBlock(lines: string[], start: number): CodeBlock | null {
	const first = lines[start];
	const opening = first.replace(controlCodesRx, "").trimStart();

	if (!opening.startsWith(fence) || opening.indexOf(fence, 3) !== -1) {
		return null;
	}

	for (let end = start + 1; end < lines.length; end++) {
		const line = lines[end];

		if (!line.replace(controlCodesRx, "").trimEnd().endsWith(fence)) {
			continue;
		}

		const openAt = first.indexOf(fence) + fence.length;
		const rest = first.slice(openAt);
		const isLanguage = /^[\w+#.-]*\s*$/.test(rest.replace(controlCodesRx, ""));
		const closeAt = line.lastIndexOf(fence);
		const last = line.slice(0, closeAt);

		const body = lines.slice(start + 1, end);

		if (!isLanguage) {
			body.unshift(rest);
		}

		if (last.replace(controlCodesRx, "").trim()) {
			body.push(last);
		}

		return {
			end,
			open: first.slice(0, isLanguage ? first.length : openAt) + "\n",
			close: "\n" + (last.replace(controlCodesRx, "").trim() ? line.slice(closeAt) : line),
			lines: body,
			language: isLanguage ? rest.replace(controlCodesRx, "").trim() || undefined : undefined,
		};
	}

	return null;
}

function renderBlock(block: CodeBlock, options: ParseOptions) {
	const children: (VNode | string)[] = [hiddenTicks(block.open)];
	// Monospace is code already ("Send code as IRC monospace" adds it)
	const code = block.lines.join("\n").replace(/\x11/g, "");
	const highlighted =
		options.highlight !== false && !hasIrcFormatting(code)
			? highlight(code, block.language)
			: null;

	if (highlighted !== null) {
		// highlight.js escapes the code; only its own token spans are markup
		children.push(createElement("code", {class: "hljs", innerHTML: highlighted}));
	} else {
		block.lines.forEach((line, i) => {
			if (i > 0) {
				children.push("\n");
			}

			for (const fragment of parseStyle(line)) {
				const node = createFragment(fragment);

				if (node) {
					children.push(node);
				}
			}
		});
	}

	children.push(hiddenTicks(block.close));
	return createElement("pre", {class: "irc-code-block", dir: "auto"}, children);
}

type FragmentType = {
	start: number;
	end: number;
	text: string;
};

// Type guards for proper type narrowing
function isLinkPart(part: {
	fragments: FragmentType[];
	[key: string]: unknown;
}): part is LinkPart & {fragments: FragmentType[]} {
	return "link" in part;
}

function isChannelPart(part: {
	fragments: FragmentType[];
	[key: string]: unknown;
}): part is ChannelPart & {fragments: FragmentType[]} {
	return "channel" in part;
}

function isEmojiPart(part: {
	fragments: FragmentType[];
	[key: string]: unknown;
}): part is EmojiPart & {fragments: FragmentType[]} {
	return "emoji" in part;
}

function isCodePart(part: {
	fragments: FragmentType[];
	[key: string]: unknown;
}): part is CodePart & {fragments: FragmentType[]} {
	return "ticks" in part;
}

function isNamePart(part: {
	fragments: FragmentType[];
	[key: string]: unknown;
}): part is NamePart & {fragments: FragmentType[]} {
	return "nick" in part;
}

type Fragment = {
	class?: string[];
	text?: string;
};

type StyledFragment = Fragment & {
	textColor?: string;
	bgColor?: string;
	hexColor?: string;
	hexBgColor?: string;

	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	monospace?: boolean;
	strikethrough?: boolean;
};

// Create an HTML `span` with styling information for a given fragment
function createFragment(fragment: StyledFragment): VNode | string | undefined {
	const classes: string[] = [];

	if (fragment.bold) {
		classes.push("irc-bold");
	}

	if (fragment.textColor !== undefined) {
		classes.push("irc-fg" + fragment.textColor);
	}

	if (fragment.bgColor !== undefined) {
		classes.push("irc-bg" + fragment.bgColor);
	}

	if (fragment.italic) {
		classes.push("irc-italic");
	}

	if (fragment.underline) {
		classes.push("irc-underline");
	}

	if (fragment.strikethrough) {
		classes.push("irc-strikethrough");
	}

	if (fragment.monospace) {
		classes.push("irc-monospace");
	}

	// Text the same colour as its background is a spoiler: hidden the same way
	// in every theme, shown on hover or tap. Colour 99 means "default", so
	// 99,99 is plain text, not a spoiler
	const spoiler =
		(fragment.textColor !== undefined &&
			Number(fragment.textColor) !== 99 &&
			String(fragment.textColor) === String(fragment.bgColor)) ||
		(!!fragment.hexColor &&
			fragment.hexColor.toLowerCase() === fragment.hexBgColor?.toLowerCase());

	if (spoiler) {
		classes.push("irc-spoiler");
	}

	const data: {
		class?: string[];
		style?: Record<string, string>;
		tabindex?: string;
	} = {
		class: undefined,
		style: undefined,
	};

	if (spoiler) {
		data.tabindex = "0";
	}

	let hasData = false;

	if (classes.length > 0) {
		hasData = true;
		data.class = classes;
	}

	if (fragment.hexColor && !spoiler) {
		hasData = true;
		data.style = {
			color: `#${fragment.hexColor}`,
		};

		if (fragment.hexBgColor) {
			data.style["background-color"] = `#${fragment.hexBgColor}`;
		}
	}

	return hasData ? createElement("span", data, fragment.text) : fragment.text;
}

// Transform an IRC message potentially filled with styling control codes, URLs,
// nicknames, and channels into a string of HTML elements to display on the client.
function parse(
	text: string,
	message?: ClientMessage,
	network?: ClientNetwork,
	options: ParseOptions = {}
) {
	// Each line of a draft/multiline message is its own PRIVMSG on the wire, so
	// parse them separately and join them with a <br>, which keeps per-line
	// styling and lets the text wrap as usual.
	if (text && text.includes("\n")) {
		const lines = text.split("\n");
		const result: (VNode | string | undefined | (VNode | string | undefined)[])[] = [];
		// A code block is a block of its own, so no <br> next to it
		let afterBlock = true;

		for (let i = 0; i < lines.length; i++) {
			const block = options.code !== false ? findBlock(lines, i) : null;

			if (block) {
				result.push(renderBlock(block, options));
				i = block.end;
				afterBlock = true;
				continue;
			}

			if (!afterBlock) {
				result.push(createElement("br"));
			}

			result.push(...parseLine(lines[i], message, network, options));
			afterBlock = false;
		}

		return result;
	}

	return parseLine(text, message, network, options);
}

function parseLine(
	text: string,
	message?: ClientMessage,
	network?: ClientNetwork,
	options: ParseOptions = {}
) {
	const isBridged = message?.from?.shoutbox ?? false;

	// Extract the styling information and get the plain text version from it
	const styleFragments = parseStyle(text, isBridged);
	const cleanText = styleFragments.map((fragment) => fragment.text).join("");

	// On the plain text, find channels and URLs, returned as "parts". Parts are
	// arrays of objects containing start and end markers, as well as metadata
	// depending on what was found (channel or link).
	const channelPrefixes = network ? network.serverOptions.CHANTYPES : ["#", "&"];
	const userModes = network
		? network.serverOptions.PREFIX?.prefix?.map((pref) => pref.symbol)
		: ["!", "@", "%", "+"];
	const channelParts = findChannels(cleanText, channelPrefixes, userModes);
	const linkParts = findLinks(cleanText);
	const emojiParts = findEmoji(cleanText);
	const nameParts = findNames(cleanText, message ? message.users || [] : []);

	// Inside code nothing is a link, channel, emoji or nick
	const codeParts = options.code !== false ? findCode(cleanText) : [];
	const outsideCode = (part: {start: number; end: number}) =>
		!codeParts.some((code) => part.start < code.end && code.start < part.end);

	const parts = (codeParts as unknown as MergedParts).concat(
		(channelParts as MergedParts)
			.concat(linkParts)
			.concat(emojiParts)
			.concat(nameParts)
			.filter(outsideCode)
	);

	// Merge the styling information with the channels / URLs / nicks / text objects and
	// generate HTML strings with the resulting fragments
	return merge(parts, styleFragments, cleanText).map((textPart) => {
		if (isCodePart(textPart)) {
			const innerStart = textPart.start + textPart.ticks;
			const innerEnd = textPart.end - textPart.ticks;
			const ticks = cleanText.slice(textPart.start, innerStart);

			return [
				hiddenTicks(ticks),
				createElement(
					"code",
					{class: "irc-code"},
					clip(textPart.fragments, innerStart, innerEnd).map((f) => createFragment(f))
				),
				hiddenTicks(ticks),
			];
		}

		const fragments = textPart.fragments.map((fragment) => createFragment(fragment));

		// Wrap these potentially styled fragments with links and channel buttons
		if (isLinkPart(textPart)) {
			const blocked =
				options.previews === false ||
				isPreviewBlocked(message, textPart.link, options.previewNetwork || network);
			const preview =
				!blocked &&
				message &&
				message.previews &&
				message.previews.find((p) => p.link === textPart.link);
			const link = createElement(
				"a",
				{
					href: textPart.link,
					dir: preview ? null : "auto",
					target: "_blank",
					rel: "noopener",
				},
				fragments
			);

			if (!preview) {
				// No preview yet, as with history from before a restart: one
				// can be asked for
				if (
					message?.previews &&
					(message.type === MessageType.MESSAGE || message.type === MessageType.ACTION) &&
					!blocked
				) {
					return createElement("span", {dir: "auto"}, [
						link,
						createElement(LinkPreviewFetch, {link: textPart.link, message}),
					]);
				}

				return link;
			}

			const linkEls = [link];

			if (preview.size > 0) {
				linkEls.push(
					createElement(LinkPreviewFileSize, {
						size: preview.size,
					})
				);
			}

			linkEls.push(
				createElement(LinkPreviewToggle, {
					link: preview,
					message: message,
				})
			);

			// We wrap the link, size, and the toggle button into <span dir="auto">
			// to correctly keep the left-to-right order of these elements
			return createElement(
				"span",
				{
					dir: "auto",
				},
				linkEls
			);
		} else if (isChannelPart(textPart)) {
			return createElement(
				InlineChannel,
				{
					channel: textPart.channel,
				},
				{
					default: () => fragments,
				}
			);
		} else if (isEmojiPart(textPart)) {
			const emojiWithoutModifiers = textPart.emoji.replace(emojiModifiersRegex, "");
			const title = emojiMap[emojiWithoutModifiers]
				? `Emoji: ${emojiMap[emojiWithoutModifiers]}`
				: null;

			return createElement(
				"span",
				{
					class: ["emoji"],
					role: "img",
					"aria-label": title,
					title: title,
				},
				fragments
			);
		} else if (isNamePart(textPart)) {
			return createElement(
				Username,
				{
					user: {
						nick: textPart.nick,
					},
					dir: "auto",
				},
				{
					default: () => fragments,
				}
			);
		}

		return fragments;
	});
}

export default parse;

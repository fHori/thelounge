#!/usr/bin/env node
// Rebuilds client/js/helpers/simplemap.json (shortcode -> emoji, for
// autocompletion) and fullnamemap.json (emoji -> name, for titles).
// gemoji supplies the familiar GitHub shortcodes but stops at Emoji 15.0;
// newer emoji come from emojibase with their CLDR shortcodes.
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const GEMOJI = "https://raw.githubusercontent.com/github/gemoji/master/db/emoji.json";
const EMOJIBASE = "https://cdn.jsdelivr.net/npm/emojibase-data@18/en";
// gemoji covers everything up to this Emoji version
const GEMOJI_VERSION = 15;
// Newest Emoji version to include; raise once fonts on common devices catch up
const MAX_VERSION = 17;

// same regex as found in client/js/helpers/parse.ts
const emojiModifiersRegex = /[\u{1f3fb}-\u{1f3ff}]|\u{fe0f}/gu;

async function getJSON(url) {
	const response = await fetch(url);

	if (!response.ok) {
		throw new Error(`${url}: HTTP ${response.status}`);
	}

	return response.json();
}

const [gemoji, emojibase, cldrShortcodes] = await Promise.all([
	getJSON(GEMOJI),
	getJSON(`${EMOJIBASE}/data.json`),
	getJSON(`${EMOJIBASE}/shortcodes/cldr.json`),
]);

const emojiMap = {};
const fullNameEmojiMap = {};

function add(emoji, name, aliases) {
	const cleanEmoji = emoji.replace(emojiModifiersRegex, "");
	fullNameEmojiMap[cleanEmoji] ??= name;

	for (let alias of aliases) {
		if (alias !== "-1") {
			// Replace dashes to underscores except for :-1:
			// This removes autocompletion prompt for :-P
			// prompting for :non-potable_water:
			alias = alias.replace(/-/g, "_");
		}

		emojiMap[alias] ??= emoji;
	}
}

for (const emoji of gemoji) {
	add(emoji.emoji, emoji.description, emoji.aliases);
}

const known = new Set(Object.values(emojiMap).map((e) => e.replace(emojiModifiersRegex, "")));

for (const emoji of emojibase) {
	const shortcodes = cldrShortcodes[emoji.hexcode];

	if (
		!shortcodes ||
		!(emoji.version > GEMOJI_VERSION && emoji.version <= MAX_VERSION) ||
		known.has(emoji.emoji.replace(emojiModifiersRegex, ""))
	) {
		continue;
	}

	add(emoji.emoji, emoji.label, [shortcodes].flat());
}

const helpers = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
	"client",
	"js",
	"helpers"
);

fs.writeFileSync(path.join(helpers, "simplemap.json"), JSON.stringify(emojiMap, null, 2) + "\n");
fs.writeFileSync(
	path.join(helpers, "fullnamemap.json"),
	JSON.stringify(fullNameEmojiMap, null, 2) + "\n"
);

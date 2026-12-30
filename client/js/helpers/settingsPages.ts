import {store} from "../store";
import {themeOwnsSetting} from "../store-settings";
import {selectedTheme, themeWithPage} from "../themeOptions";
import {featureNames, features} from "../../../shared/features";
import {experimentalFeatures} from "../../../shared/experimental";

export type SettingsPage = {
	name: string;
	// Route path under /settings
	path: string;
	// Heading over its pages; an empty one is a divider
	group: string;
	// Menu icon, a class in settings.css
	icon: string;
};

const config = () => store.state.serverConfiguration;

export function settingsPages(): SettingsPage[] {
	const pages: SettingsPage[] = [
		{name: "Appearance", path: "", group: "Look", icon: "appearance"},
	];
	const theme = themeWithPage(store);

	if (theme) {
		pages.push({name: theme.displayName, path: "theme", group: "Look", icon: "theme"});
	}

	pages.push({name: "Messages", path: "messages", group: "Look", icon: "messages"});

	if (config()?.prefetch) {
		pages.push({name: "Link previews", path: "previews", group: "Look", icon: "previews"});
	}

	pages.push(
		{name: "Accessibility", path: "accessibility", group: "Look", icon: "accessibility"},
		{name: "Stylesheets", path: "stylesheets", group: "Look", icon: "stylesheets"},
		{name: "Input and typing", path: "input", group: "Behaviour", icon: "input"},
		{name: "Notifications", path: "notifications", group: "Behaviour", icon: "notifications"},
		{name: "User actions", path: "user-actions", group: "Behaviour", icon: "user-actions"}
	);

	if (!config()?.public) {
		pages.push({
			name: "Highlights",
			path: "highlights",
			group: "Behaviour",
			icon: "highlights",
		});
	}

	if (config()?.fileUpload) {
		pages.push({name: "Uploads", path: "uploads", group: "Behaviour", icon: "uploads"});
	}

	pages.push({name: "Trackers", path: "trackers", group: "Integrations", icon: "trackers"});

	if (!config()?.public) {
		pages.push({name: "Bouncers", path: "bouncers", group: "Integrations", icon: "bouncers"});
		pages.push({name: "Account", path: "account", group: "You", icon: "account"});
		pages.push({
			name: "Experimental",
			path: "experimental",
			group: "",
			icon: "experimental",
		});
	}

	return pages;
}

export type SettingsEntry = {
	label: string;
	// The page's path, and the row's data-setting to scroll to
	page: string;
	setting: string;
	// Other words people might search for
	words?: string;
};

// Every row, for the search box. A row a server option hides (uploads,
// link previews) is left in: its page shows why it's not there.
export const settingsIndex: SettingsEntry[] = [
	{label: "Theme", page: "", setting: "theme", words: "dark light colours"},
	{label: "Accent", page: "", setting: "themeAccent", words: "colour color theme"},
	{
		label: "Theme style",
		page: "",
		setting: "themeStyle",
		words: "font rounded corners glows shadows layout plain theme",
	},
	{
		label: "Custom colours",
		page: "",
		setting: "themeCustomColors",
		words: "colors background sidebar text theme",
	},
	{label: "Compact sidebar", page: "", setting: "compactSidebar"},
	{label: "Show your nick in the input box", page: "", setting: "showInputNick"},
	{label: "Jump to box in the sidebar", page: "", setting: "jumpToEnabled", words: "search"},
	{label: "Filter box for direct messages", page: "", setting: "filterDmsEnabled", words: "dm"},
	{label: "List every direct message", page: "", setting: "showAllDMs", words: "dm query"},
	{label: "Direct message order", page: "", setting: "dmSort", words: "dm query sort recent"},
	{
		label: "Hide unread counts on muted channels",
		page: "",
		setting: "disableMutedUnread",
		words: "badge mute",
	},
	{label: "Enhanced user list", page: "", setting: "enhancedUserListEnabled", words: "nicklist"},
	{
		label: "Enhanced menus for users and channels",
		page: "",
		setting: "enhancedContextMenuEnabled",
		words: "context right click",
	},
	{label: "Coloured nicknames", page: "", setting: "coloredNicks", words: "colored nick"},
	{
		label: "Online status dots",
		page: "",
		setting: "statusDots",
		words: "away presence indicator",
	},
	{label: "Status style", page: "", setting: "statusStyle", words: "away zzz dots presence"},
	{label: "Expand images and videos", page: "previews", setting: "media", words: "preview"},
	{label: "Expand website previews", page: "previews", setting: "links", words: "preview link"},
	{
		label: "Play YouTube videos here",
		page: "previews",
		setting: "youtubePlayer",
		words: "youtube video player embed inline preview",
	},
	{
		label: "Previews per message",
		page: "previews",
		setting: "previewsPerMessage",
		words: "link image preview limit",
	},
	{
		label: "Load history previews",
		page: "previews",
		setting: "historyPreviews",
		words: "link preview history backlog older",
	},
	{
		label: "No previews from sites",
		page: "previews",
		setting: "previewBlockDomains",
		words: "link preview block blacklist blocklist domain",
	},
	{
		label: "No previews from users",
		page: "previews",
		setting: "previewBlockNicks",
		words: "link preview block blacklist blocklist nick user people",
	},
	{
		label: "Message size",
		page: "accessibility",
		setting: "messageSize",
		words: "text font zoom bigger smaller scale accessibility",
	},
	{
		label: "Underline links",
		page: "accessibility",
		setting: "linkUnderline",
		words: "accessibility",
	},
	{
		label: "Saturation",
		page: "accessibility",
		setting: "saturation",
		words: "colour color vivid grey accessibility",
	},
	{
		label: "Reduce motion",
		page: "accessibility",
		setting: "reduceMotion",
		words: "animation transitions accessibility",
	},
	{
		label: "Custom stylesheet",
		page: "stylesheets",
		setting: "userStyles",
		words: "css import refresh",
	},
	{
		label: "Network stylesheets",
		page: "stylesheets",
		setting: "networkStyles",
		words: "css network server per-network",
	},
	{label: "Clock", page: "messages", setting: "use12hClock", words: "12-hour 24-hour time am pm"},
	{label: "Show seconds", page: "messages", setting: "showSeconds", words: "timestamp time"},
	{
		label: "Status messages",
		page: "messages",
		setting: "statusMessages",
		words: "joins parts quits condense hide",
	},
	{label: "Server message of the day", page: "messages", setting: "motd", words: "motd"},
	{
		label: "Show code formatting",
		page: "messages",
		setting: "codeFormatting",
		words: "backtick markdown monospace",
	},
	{
		label: "Colour code blocks",
		page: "messages",
		setting: "codeHighlighting",
		words: "syntax highlighting code colors",
	},
	{
		label: "Join pasted lines",
		page: "messages",
		setting: "blendLines",
		words: "paste multiline code block experimental",
	},
	{
		label: "Show bridged messages as the original sender",
		page: "messages",
		setting: "beautifyBridgedMessages",
		words: "shoutbox bridge",
	},
	{
		label: "Bridged nickname style",
		page: "messages",
		setting: "bridgedMessageNicksStyle",
		words: "shoutbox bridge",
	},
	{label: "Typing indicators", page: "input", setting: "typing"},
	{
		label: "Suggest nicks, channels and commands",
		page: "input",
		setting: "autocomplete",
		words: "autocomplete tab",
	},
	{
		label: "Text after a completed nick",
		page: "input",
		setting: "nickPostfix",
		words: "autocomplete postfix comma",
	},
	{label: "Reply style", page: "input", setting: "replyStyle", words: "reply quote threaded"},
	{label: "Quote-reply button", page: "input", setting: "enableReplyToMessage", words: "reply"},
	{
		label: "Quote without formatting",
		page: "input",
		setting: "replyToMessagePlainText",
		words: "reply plain",
	},
	{
		label: "Send code as IRC monospace",
		page: "input",
		setting: "codeAsMonospace",
		words: "backtick code block monospace other clients",
	},
	{label: "Rainbow text with Ctrl+R", page: "input", setting: "enableRainbowHotkey"},
	{label: "Emoji picker", page: "input", setting: "emojiPicker"},
	{label: "GIF picker", page: "input", setting: "gifPicker"},
	{
		label: "GIF search",
		page: "input",
		setting: "gifProvider",
		words: "giphy tenor klipy provider",
	},
	{label: "Sticker picker", page: "input", setting: "stickerPicker"},
	{
		label: "Send GIFs as WebP",
		page: "input",
		setting: "gifWebp",
		words: "compress compression smaller size",
	},
	{label: "Rehost GIFs", page: "input", setting: "gifRehost", words: "upload file host"},
	{label: "Picker buttons", page: "input", setting: "pickerButtons"},
	{
		label: "Browser notifications",
		page: "notifications",
		setting: "desktopNotifications",
		words: "desktop",
	},
	{label: "Play a sound", page: "notifications", setting: "notification", words: "audio"},
	{label: "Notify for every message", page: "notifications", setting: "notifyAllMessages"},
	{label: "Push notifications", page: "notifications", setting: "pushNotifications"},
	{
		label: "User actions",
		page: "user-actions",
		setting: "userActions",
		words: "nick menu right click context alias script",
	},
	{label: "Also highlight", page: "highlights", setting: "highlights", words: "mention"},
	{
		label: "Never highlight",
		page: "highlights",
		setting: "highlightExceptions",
		words: "mention exception",
	},
	{
		label: "Ignore users",
		page: "highlights",
		setting: "highlightIgnoreNicks",
		words: "mention nick bot block",
	},
	{label: "Strip image metadata", page: "uploads", setting: "uploadCanvas", words: "exif"},
	{label: "Upload to", page: "uploads", setting: "uploadTo", words: "backend host"},
	{label: "Trackers", page: "trackers", setting: "", words: "profile link"},
	{label: "Bouncers", page: "bouncers", setting: "", words: "soju znc bouncer autodiscovery"},
	{label: "Change password", page: "account", setting: "password"},
	{label: "Away message", page: "account", setting: "awayMessage"},
	{
		label: "Same settings on all your devices",
		page: "account",
		setting: "syncSettings",
		words: "sync",
	},
	{label: "Sessions", page: "account", setting: "", words: "devices sign out logout"},
	// Optional features, on Appearance
	...featureNames.map((name) => ({
		label: features[name].label,
		page: "",
		setting: `feature-${name}`,
		words: "feature",
	})),
	...experimentalFeatures.map((feature) => ({
		label: feature.label,
		page: "experimental",
		setting: feature.key,
		words: `experimental labs ${feature.words ?? ""}`.trim(),
	})),
];

// The selected theme's own options, on its page or under Appearance
function themeEntries(): SettingsEntry[] {
	const page = themeWithPage(store) ? "theme" : "";
	return Object.entries(selectedTheme(store)?.options || {}).map(([key, option]) => ({
		label: option.label,
		page,
		setting: `themeOption-${key}`,
		words: `theme ${option.group ?? ""}`,
	}));
}

export function searchSettings(query: string): SettingsEntry[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);

	if (words.length === 0) {
		return [];
	}

	const pages = new Set(settingsPages().map((p) => p.path));

	return [...settingsIndex, ...themeEntries()].filter((entry) => {
		// Set by the theme, so its row is hidden
		if (!pages.has(entry.page) || themeOwnsSetting(entry.setting)) {
			return false;
		}

		const haystack = `${entry.label} ${entry.words ?? ""}`.toLowerCase();
		return words.every((w) => haystack.includes(w));
	});
}

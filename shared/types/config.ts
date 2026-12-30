import type {ThemeOptions} from "../themeOptions";

export type ConfigTheme = {
	displayName: string;
	name: string;
	themeColor: string | null;
	options?: ThemeOptions;
	// Its options are on a settings page of their own instead of under Appearance
	settingsPage?: true;
	features?: import("../features").FeatureValues;
	client?: string;
	recommends?: {name: string; description?: string; install?: string; installed?: boolean}[];
	author?: string;
	repositoryUrl?: string;
	// Themes from packages, for the Help page
	version?: string;
	description?: string;
	// Style groups the theme changes beyond colour, each of which the user can turn off
	styles?: ThemeStyleGroup[];
	// Colours of the theme's tile in Settings
	preview?: ThemePreview;
	// The theme draws profile pictures itself, so core doesn't (see client/js/avatars.ts)
	drawsAvatars?: true;
	// Core colour settings the theme supports; undefined is all of them
	customColors?: import("../themeOptions").ThemeColorKey[];
	// Core settings the theme sets while it's selected
	coreSettings?: import("../themeOptions").ThemeCoreSettings;
};
export type ThemePreview = {side: string; window: string; line: string; accent: string};
export type ThemeStyleGroup = "font" | "rounded" | "glow" | "shadows" | "layout" | "ripples";
// A server plugin, shown on the Help page. upstream: made for The Lounge 4.x, not this fork
export type LoadedPlugin = {
	name: string;
	displayName: string;
	version: string;
	upstream: boolean;
	description?: string;
	author?: string;
	repositoryUrl?: string;
	// Commands it adds, without the slash
	commands?: string[];
};
type SharedConfigurationBase = {
	public: boolean;
	useHexIp: boolean;
	prefetch: boolean;
	// Admin's preview blocklist (config.js prefetchBlocklist)
	prefetchBlocklist?: {domains: string[]; nicks: string[]};
	// Link previews may carry an inline YouTube player
	youtubeEmbed: boolean;
	fileUpload: boolean;
	ldapEnabled: boolean;
	passkeys: boolean;
	passwordSignIn: boolean;
	// Single sign-on, with the name on its button
	oidc?: {name: string};
	isUpdateAvailable: boolean;
	applicationServerKey: string;
	version: string;
	gitCommit: string | null;
	themes: ConfigTheme[];
	// Client modules of non-theme packages (theme modules come with their theme)
	packageModules?: {name: string; client: string}[];
	plugins: LoadedPlugin[];
	defaultTheme: string;
	fileUploadMaxFileSize?: number;
	// GIF providers users can pick from, the default first; empty when GIFs are off
	gifs?: ("giphy" | "tenor" | "klipy")[];
	allowFileUploadBackendSelection?: boolean;
	maskFileHost?: boolean;
	// Changes when the server starts or reloads its config
	generation: number;
};

export type ConfigNetDefaults = {
	name: string;
	host: string;
	port: number;
	password: string;
	tls: boolean;
	rejectUnauthorized: boolean;
	nick: string;
	username: string;
	realname: string;
	join: string;
	leaveMessage: string;
	sasl: string;
	saslAccount: string;
	saslPassword: string;
};
export type LockedConfigNetDefaults = Omit<
	ConfigNetDefaults,
	"host" | "port" | "tls" | "rejectUnauthorized"
>;

export type LockedSharedConfiguration = SharedConfigurationBase & {
	lockNetwork: true;
	defaults: LockedConfigNetDefaults;
};

export type SharedConfiguration = SharedConfigurationBase & {
	lockNetwork: false;
	defaults: ConfigNetDefaults;
};

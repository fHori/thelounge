import type {ThemePreview} from "../../../shared/types/config";

// Colours for the preview tiles. The built-in ones are spelled out, package
// themes can give theirs ("preview"), and the rest show their toolbar colour
// on a light window.
const builtInPalettes: Record<string, ThemePreview> = {
	default: {side: "#415364", window: "#ffffff", line: "#dde2e6", accent: "#84ce88"},
	morning: {side: "#415364", window: "#303e4a", line: "#52616e", accent: "#84ce88"},
	horizon: {side: "#0a0d11", window: "#0e1217", line: "#283342", accent: "#a78bfa"},
	xseek: {side: "#080808", window: "#020202", line: "#262626", accent: "#d93b40"},
	midnight: {side: "#0e0a19", window: "#151024", line: "#2a2040", accent: "#cf9cf7"},
	graphite: {side: "#232428", window: "#2b2d31", line: "#3a3c42", accent: "#f0a64b"},
	daylight: {side: "#f3f4f6", window: "#ffffff", line: "#d8dee4", accent: "#2563eb"},
	// Popular community theme, installed as a package
	"thelounge-theme-zenburn": {
		side: "#2b2b2b",
		window: "#3f3f3f",
		line: "#5f5f5f",
		accent: "#8faf9f",
	},
};

export const themePalette = (theme: {
	name: string;
	themeColor: string | null;
	preview?: ThemePreview;
}): ThemePreview =>
	builtInPalettes[theme.name] ??
	theme.preview ?? {
		side: theme.themeColor || "#415364",
		window: "#ffffff",
		line: "#dde2e6",
		accent: "#84ce88",
	};

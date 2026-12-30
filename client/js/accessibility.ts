import type {TypedStore} from "./store";
import {messageSize, saturation} from "../../shared/settings";

// What Settings > Accessibility changes for every theme, as attributes and
// variables on <html> that style.css reads

const clamp = (value: unknown, range: {min: number; max: number; default: number}) => {
	const number = Number(value);
	return Number.isFinite(number)
		? Math.min(range.max, Math.max(range.min, number))
		: range.default;
};

export function applyAccessibility(store: TypedStore) {
	const root = document.documentElement;
	const settings = store.state.settings;

	root.toggleAttribute("data-reduce-motion", settings.reduceMotion === "on");

	if (settings.linkUnderline === "always" || settings.linkUnderline === "hover") {
		root.dataset.links = settings.linkUnderline;
	} else {
		delete root.dataset.links;
	}

	// Left off at 100%, so nobody pays for a filter over the page they don't use
	const set = (name: string, value: number) =>
		value === 100
			? root.style.removeProperty(name)
			: root.style.setProperty(name, String(value / 100));
	const colour = clamp(settings.saturation, saturation);
	set("--message-zoom", clamp(settings.messageSize, messageSize));
	set("--saturation", colour);
	root.toggleAttribute("data-saturation", colour !== 100);
}

// For motion made in scripts; styles have the attribute and the media query
export function reducedMotion() {
	return (
		document.documentElement.hasAttribute("data-reduce-motion") ||
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

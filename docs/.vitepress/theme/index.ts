import DefaultTheme from "vitepress/theme";
import type {Theme} from "vitepress";
import "./custom.css";

function installImageLightbox() {
	if (typeof window === "undefined") {
		return;
	}

	let overlay: HTMLDivElement | null = null;

	const close = () => {
		if (!overlay) return;
		overlay.remove();
		overlay = null;
		document.body.style.overflow = "";
	};

	const open = (src: string, alt: string) => {
		close();
		overlay = document.createElement("div");
		overlay.className = "vp-lightbox";
		overlay.setAttribute("role", "dialog");
		overlay.setAttribute("aria-modal", "true");
		overlay.setAttribute("aria-label", alt || "Expanded screenshot");

		const img = document.createElement("img");
		img.src = src;
		img.alt = alt;
		overlay.appendChild(img);

		if (alt) {
			const caption = document.createElement("div");
			caption.className = "vp-lightbox-caption";
			caption.textContent = alt;
			overlay.appendChild(caption);
		}

		overlay.addEventListener("click", close);
		document.body.appendChild(overlay);
		document.body.style.overflow = "hidden";
	};

	document.addEventListener("click", (event) => {
		const target = event.target;
		if (!(target instanceof HTMLImageElement)) {
			return;
		}
		if (!target.closest(".vp-doc, .home-showcase")) {
			return;
		}
		// Skip tiny icons or links wrapping images
		if (target.closest("a") || target.naturalWidth < 200) {
			return;
		}
		open(target.currentSrc || target.src, target.alt || "");
	});

	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			close();
		}
	});
}

export default {
	extends: DefaultTheme,
	enhanceApp() {
		installImageLightbox();
	},
} satisfies Theme;

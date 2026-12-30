"use strict";

/*
 * This is a separate file for two reasons:
 * 1. CSP policy does not allow inline javascript
 * 2. It has to be a small javascript executed before all other scripts,
 *    so that the timeout can be triggered while slow JS is loading
 */

(function () {
	const msg = document.getElementById("loading-page-message");

	if (msg) {
		msg.style.display = "";
	}

	document.getElementById("loading-reload")?.addEventListener("click", () => location.reload());

	const displayReload = () => {
		const loadingReload = document.getElementById("loading-reload");

		if (loadingReload) {
			loadingReload.style.visibility = "visible";
		}
	};

	const loadingSlowTimeout = setTimeout(() => {
		const loadingSlow = document.getElementById("loading-slow");

		if (loadingSlow) {
			loadingSlow.style.visibility = "visible";
		}

		displayReload();
	}, 5000);

	/**
	 * @param {ErrorEvent} e
	 **/
	const errorHandler = (e) => {
		if (!msg) {
			return;
		}

		msg.textContent = "An error has occurred that prevented the client from loading correctly.";

		const summary = document.createElement("summary");
		summary.textContent = "More details";

		const data = document.createElement("pre");
		data.textContent = e.message; // e is an ErrorEvent

		const info = document.createElement("p");
		info.textContent = "Open the developer tools of your browser for more information.";

		const details = document.createElement("details");
		details.appendChild(summary);
		details.appendChild(data);
		details.appendChild(info);
		msg.parentNode?.insertBefore(details, msg.nextSibling);

		window.clearTimeout(loadingSlowTimeout);
		displayReload();
	};

	window.addEventListener("error", errorHandler);

	window.g_TheLoungeRemoveLoading = () => {
		delete window.g_TheLoungeRemoveLoading;
		window.clearTimeout(loadingSlowTimeout);
		window.removeEventListener("error", errorHandler);
		document.getElementById("loading")?.remove();
	};

	// Apply user theme as soon as possible, before any other code loads
	// This prevents flash of white while other code loads and socket connects
	try {
		const userSettings = JSON.parse(localStorage.getItem("settings") || "{}");
		const themeEl = document.getElementById("theme");

		if (!themeEl) {
			return;
		}

		if (
			typeof userSettings.theme === "string" &&
			themeEl?.dataset.serverTheme !== userSettings.theme
		) {
			themeEl.setAttribute("href", `themes/${userSettings.theme}.css`);
		}

		// The theme's options and module, as the app last applied them (see
		// themeStartup.ts). The app takes these over once the server has answered.
		const startup = JSON.parse(localStorage.getItem("thelounge.theme") || "null");
		const selected = userSettings.theme || themeEl.dataset.serverTheme;

		if (startup && startup.theme === selected) {
			const root = document.documentElement;
			/** @param {unknown} url */
			const isPackageFile = (url) => typeof url === "string" && url.startsWith("packages/");

			for (const [name, value] of Object.entries(startup.attributes)) {
				if (name.startsWith("data-theme-")) {
					root.setAttribute(name, String(value));
				}
			}

			for (const [name, value] of Object.entries(startup.vars)) {
				root.style.setProperty(name, String(value));
			}

			/** @type {Element} */
			let after = themeEl;

			for (const href of startup.stylesheets.filter(isPackageFile)) {
				const link = document.createElement("link");
				link.rel = "stylesheet";
				link.dataset.themeOption = "";
				link.setAttribute("href", href);
				after.after(link);
				after = link;
			}

			if (isPackageFile(startup.module) && !/[?&]nomodules/.test(window.location.search)) {
				const link = document.createElement("link");
				link.rel = "modulepreload";
				link.setAttribute("href", startup.module);
				document.head.appendChild(link);
			}
		}

		// The user's accent for this theme on the loading screen logo; the app
		// takes over (and removes this) once it starts
		const theme =
			typeof userSettings.theme === "string" ? userSettings.theme : themeEl.dataset.serverTheme;
		const accent =
			typeof userSettings.themeCustom === "string" && userSettings.themeCustom
				? JSON.parse(userSettings.themeCustom)?.[theme || ""]?.accent
				: null;

		if (typeof accent === "string" && /^#[0-9a-f]{6}$/i.test(accent)) {
			document.documentElement.style.setProperty("--logo-accent-color", accent);
		}

		if (
			typeof userSettings.userStyles === "string" &&
			!/[?&]nocss/.test(window.location.search)
		) {
			const userSpecifiedCSSElement = document.getElementById("user-specified-css");

			if (!userSpecifiedCSSElement) {
				return;
			}

			userSpecifiedCSSElement.innerHTML = userSettings.userStyles;
		}
	} catch (e) {
		//
	}

	// Trigger early service worker registration
	if ("serviceWorker" in navigator) {
		navigator.serviceWorker.register("service-worker.js");

		// Handler for messages coming from the service worker

		const messageHandler = (/** @type {MessageEvent} */ event) => {
			if (event.data.type === "fetch-error") {
				// @ts-expect-error Argument of type '{ message: string; }' is not assignable to parameter of type 'ErrorEvent'.
				errorHandler({
					message: `Service worker failed to fetch an url: ${event.data.message}`,
				});

				// Display only one fetch error
				navigator.serviceWorker.removeEventListener("message", messageHandler);
			}
		};

		navigator.serviceWorker.addEventListener("message", messageHandler);
	}
})();

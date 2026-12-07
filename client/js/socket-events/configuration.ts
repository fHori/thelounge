import socket from "../socket";
import upload from "../upload";
import {store} from "../store";

socket.on("configuration", function (data) {
	const first = store.state.serverConfiguration === null;
	store.commit("serverConfiguration", data);

	// Sent again when the server reloads its config, the rest is set up once
	if (!first) {
		return;
	}

	// 'theme' setting depends on serverConfiguration.themes so
	// settings cannot be applied before this point
	void store.dispatch("settings/applyAll");

	// Client modules of packages (themes' load with the theme setting)
	void import("../themeModules").then((m) => m.loadPackageModules());

	if (data.fileUpload) {
		upload.initialize();
	}

	// If localStorage contains a theme that does not exist on this server, switch
	// back to its default theme.
	const currentTheme = data.themes.find((t) => t.name === store.state.settings.theme);

	if (currentTheme === undefined) {
		void store.dispatch("settings/update", {
			name: "theme",
			value: data.defaultTheme,
			sync: true,
		});
	} else if (currentTheme.themeColor) {
		(document.querySelector('meta[name="theme-color"]') as HTMLMetaElement).content =
			currentTheme.themeColor;
	}

	if (document.body.classList.contains("public")) {
		window.addEventListener("beforeunload", (e) => {
			e.preventDefault();
			e.returnValue = "Are you sure you want to navigate away from this page?";
		});
	}
});

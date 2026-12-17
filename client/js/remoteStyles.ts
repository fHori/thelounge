// Keeps the remote CSS that custom stylesheets @import up to date. The service
// worker answers those requests from its own copies and compares them with the
// server when asked to here.
import storage from "./localStorage";
import {reloadImports, stylesUseImports, useLoadedCopies} from "./networkStyles";

const minute = 60 * 1000;
const checkedKey = "thelounge.cssChecked";
const recheckAfter = 15 * minute;
const replyTimeout = 30 * 1000;

type CheckResult = {changed: boolean; failed: boolean};

const worker = () => navigator.serviceWorker?.controller ?? null;

export const canRefreshStyles = () => !!worker() && stylesUseImports();

function askWorker(force: boolean): Promise<CheckResult> {
	storage.set(checkedKey, String(Date.now()));

	return new Promise((resolve) => {
		const {port1, port2} = new MessageChannel();
		const timer = setTimeout(() => resolve({changed: false, failed: true}), replyTimeout);

		port1.onmessage = (event: MessageEvent<CheckResult>) => {
			clearTimeout(timer);
			port1.close();
			resolve(event.data);
		};

		worker()?.postMessage({type: "css-check", force}, [port2]);
	});
}

async function checkIfDue() {
	// The time is shared between tabs, and can be ahead if the clock was changed
	const since = Math.abs(Date.now() - Number(storage.get(checkedKey)));

	// Themes can import remote CSS too, so this doesn't depend on the custom
	// stylesheets. The worker only asks for what it has saved.
	if (document.hidden || since < recheckAfter || !worker()) {
		return;
	}

	if ((await askWorker(false)).changed) {
		await reloadImports();
	}
}

// Downloads everything again and shows it right away
export async function refreshStyles(): Promise<boolean> {
	const {failed} = await askWorker(true);
	return (await reloadImports(true)) && !failed;
}

// Once an hour while the page is in view, plus up to 10 minutes so that
// clients don't all ask at once
function scheduleCheck() {
	setTimeout(
		() => {
			void checkIfDue();
			scheduleCheck();
		},
		(60 + Math.random() * 10) * minute
	);
}

export function watchRemoteStyles() {
	if (!("serviceWorker" in navigator)) {
		return;
	}

	document.addEventListener("visibilitychange", () => {
		if (document.hidden) {
			useLoadedCopies();
		} else {
			void checkIfDue();
		}
	});

	// Another tab's check found new CSS
	navigator.serviceWorker.addEventListener("message", (event: MessageEvent) => {
		if (event.data?.type === "css-changed") {
			void reloadImports();
		}
	});

	void checkIfDue();
	scheduleCheck();
}

import {onBeforeUnmount, onMounted, ref, watch} from "vue";
import socket from "../socket";
import {store} from "../store";

export const CONNECTION_LOST = "Connection lost. Try again.";

/** Runs `onLost` when the connection to The Lounge drops while this is on screen. */
export function useConnectionLost(onLost: () => void) {
	onMounted(() => socket.on("disconnect", onLost));
	onBeforeUnmount(() => socket.off("disconnect", onLost));
}

/**
 * Runs `onBack` once connected again, for asking again for what a screen was
 * still waiting to read.
 */
export function useConnectionBack(onBack: () => void) {
	watch(
		() => store.state.isConnected,
		(connected) => {
			if (connected) {
				onBack();
			}
		}
	);
}

/**
 * Something this screen asked the server to do, one at a time. A dropped
 * connection takes the answer with it: the request is given up then and
 * `onLost` can tell the user.
 *
 * `start` returns a check for steps in between (a passkey prompt): it is false
 * once that request was given up, finished or replaced by another.
 */
export function useServerRequest(onLost: () => void) {
	const inFlight = ref(false);
	let current = 0;

	const start = () => {
		const id = ++current;
		inFlight.value = true;
		return () => id === current && inFlight.value;
	};

	const finish = () => {
		inFlight.value = false;
	};

	useConnectionLost(() => {
		if (inFlight.value) {
			finish();
			onLost();
		}
	});

	return {inFlight, start, finish};
}

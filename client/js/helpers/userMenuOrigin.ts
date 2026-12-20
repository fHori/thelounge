import type {TypedStore} from "../store";
import type {ClientChan, ClientNetwork} from "../types";

// The network and channel a nick's menu acts on: where the nick was clicked
// (a Mentions entry can be on another network), else the open buffer.
// null means the sender knows the nick's channel and it's gone: the menu
// falls back to the open buffer, but leaves the user's own actions out so
// they can't fire on another network.
export function userMenuOrigin(
	store: TypedStore,
	data: {network?: ClientNetwork | null; channel?: ClientChan | null}
): {network: ClientNetwork; channel: ClientChan; userActions: boolean} | null {
	if (data.network && data.channel) {
		return {network: data.network, channel: data.channel, userActions: true};
	}

	const active = store.state.activeChannel;
	const unknown = data.network === null || data.channel === null;
	return active
		? {network: active.network, channel: active.channel, userActions: !unknown}
		: null;
}

import type {TypedStore} from "../store";
import type {ClientChan, ClientNetwork} from "../types";

// The network and channel a nick's menu acts on: where the nick was clicked
// (a Mentions entry can be on another network), else the open buffer.
export function userMenuOrigin(
	store: TypedStore,
	data: {network?: ClientNetwork; channel?: ClientChan}
): {network: ClientNetwork; channel: ClientChan} | null {
	if (data.network && data.channel) {
		return {network: data.network, channel: data.channel};
	}

	const active = store.state.activeChannel;
	return active ? {network: active.network, channel: active.channel} : null;
}

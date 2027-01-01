import type {TypingStatus} from "./typing";
import {SharedMention} from "./mention";
import {ChanState, SharedChan, UserGroup} from "./chan";
import {SharedNetwork, SharedServerOptions} from "./network";
import {SharedMsg, LinkPreview, ReplyParent} from "./msg";
import {SharedUser} from "./user";
import {MetadataState, MetadataUpdate} from "../metadata";
import {SharedChangelogData} from "./changelog";
import {SharedConfiguration, LockedSharedConfiguration} from "./config";
import {HistoryCursor, SearchRequest, SearchResultsChunk, StorageWriteStatus} from "./storage";
import {
	BouncerAddNetworkData,
	BouncerChangeNetworkData,
	BouncerFormData,
	BouncerTestResult,
	SharedBouncer,
} from "./bouncer";
import {PasskeyCreationOptions, PasskeyInfo, PasskeyRequestOptions, SignInOptions} from "./passkey";

import type {PackageStorageReply} from "../packageStorage";

type Session = {
	current: boolean;
	active: number;
	lastUse: number;
	ip: string;
	agent: string;
	token: string;
};

type EventHandler<T> = (data: T) => void;
type NoPayloadEventHandler = EventHandler<void>;

interface ServerToClientEvents {
	"auth:start": (serverHash: number, options?: SignInOptions) => void;
	"auth:passkey:options": EventHandler<{options?: PasskeyRequestOptions; error?: string}>;
	"auth:failed": (data?: {retryAfter: number}) => void;
	"auth:success": NoPayloadEventHandler;

	"bouncer:list": EventHandler<SharedBouncer[]>;
	"bouncer:error": EventHandler<{uuid?: string; netId?: string; message: string}>;
	"bouncer:network-changed": EventHandler<{uuid: string; netId: string}>;
	"bouncer:test": EventHandler<BouncerTestResult & {id: number}>;

	"upload:auth": (token: string) => void;

	changelog: EventHandler<SharedChangelogData>;
	"changelog:newversion": NoPayloadEventHandler;

	"channel:state": EventHandler<{chan: number; state: ChanState}>;
	"channel:groups": EventHandler<{chan: number; groups: UserGroup[]}>;
	"channel:rename": EventHandler<{chan: number; name: string}>;

	"change-password": EventHandler<{success: boolean; error?: unknown; retryAfter?: number}>;
	"passkey:list": EventHandler<{
		passkeys: PasskeyInfo[];
		confirm: "password" | "passkey" | "none";
	}>;
	"passkey:remove": EventHandler<{
		removed?: boolean;
		confirm?: PasskeyRequestOptions;
		error?: "last" | "password_incorrect" | "passkey_incorrect" | "throttled" | "unavailable";
		retryAfter?: number;
	}>;
	"auth:passkey:required": EventHandler<{
		verify?: PasskeyRequestOptions;
		enroll?: PasskeyCreationOptions;
	}>;
	"passkey:register:options": EventHandler<{
		options?: PasskeyCreationOptions;
		// Confirm with one of your passkeys first
		confirm?: PasskeyRequestOptions;
		error?: "password_incorrect" | "passkey_incorrect" | "throttled" | "unavailable";
		retryAfter?: number;
	}>;
	"passkey:register": EventHandler<{success: boolean; error?: string}>;

	"oidc:status": EventHandler<{
		linked: boolean;
		confirm: "password" | "passkey" | "none";
		canUnlink: boolean;
	}>;
	"oidc:link": EventHandler<{
		// Where to send the browser next
		url?: string;
		confirm?: PasskeyRequestOptions;
		error?: "password_incorrect" | "passkey_incorrect" | "throttled" | "unavailable" | "linked";
		retryAfter?: number;
	}>;
	"oidc:unlink": EventHandler<{error: "last"}>;
	// How linking went, after the browser sent back the code from the callback
	"oidc:link:finish": EventHandler<{result: "ok" | "expired" | "taken" | "linked"}>;

	commands: EventHandler<string[]>;

	configuration: EventHandler<SharedConfiguration | LockedSharedConfiguration>;

	"push:issubscribed": EventHandler<boolean>;
	"push:unregister": NoPayloadEventHandler;

	"sessions:list": EventHandler<Session[]>;

	"mentions:list": EventHandler<SharedMention[]>;

	"setting:new": EventHandler<{name: string; value: unknown}>;
	"setting:all": EventHandler<{[key: string]: unknown}>;
	"package:storage:all": EventHandler<Record<string, Record<string, unknown>>>;
	"package:storage:changed": EventHandler<{pkg: string; key: string; value: unknown}>;
	"network:favicon": EventHandler<{uuid: string; dataUrl: string | null}>;

	"history:clear": EventHandler<{target: number}>;

	"mute:changed": EventHandler<{target: number; status: boolean}>;
	"pin:changed": EventHandler<{target: number; status: boolean}>;
	// IRCv3 metadata: all of a network's on connect or reconnect, then changes
	"metadata:state": EventHandler<MetadataState>;
	"metadata:update": EventHandler<MetadataUpdate>;

	// Answer to "tracker:user". Without ident and hostname if they couldn't be found out
	"tracker:user": EventHandler<{
		target: number;
		nick: string;
		ident?: string;
		hostname?: string;
	}>;

	// GIF picker results (see server/plugins/gifs.ts)
	"gifs:results": EventHandler<{
		id: string;
		items: import("./gifs").Gif[];
		next: string | null;
		error?: string;
	}>;

	// A GIF fetched for rehosting (see server/plugins/gifs.ts)
	// Sent as a Buffer, received in the browser as an ArrayBuffer
	"gifs:file": EventHandler<{
		id: string;
		data?: ArrayBuffer | Uint8Array;
		type?: string;
		error?: string;
	}>;

	names: EventHandler<{id: number; users: SharedUser[]; groups?: UserGroup[]}>;

	network: EventHandler<{network: SharedNetwork}>;
	"network:options": EventHandler<{network: string; serverOptions: SharedServerOptions}>;
	"network:status": EventHandler<{network: string; connected: boolean; secure: boolean}>;
	"network:info": EventHandler<{uuid: string}>;
	"network:name": EventHandler<{uuid: string; name: string}>;
	"network:previews": EventHandler<{
		uuid: string;
		previewBlockChannels: string;
		previewBlockDomains: string;
		previewBlockNicks: string;
	}>;
	"network:trackers": EventHandler<{
		network: string;
		trackerKey: string;
		trackers?: SharedNetwork["trackers"];
	}>;
	"network:bouncer-managed": EventHandler<{
		network: string;
		bouncerUuid: string;
		bouncerNetId: string;
	}>;
	"network:bouncer-detected": EventHandler<{
		network: string;
		detected: boolean;
	}>;

	nick: EventHandler<{network: string; nick: string}>;

	// Profiles and conversation details
	"profile:info": EventHandler<{
		target: number;
		nick: string;
		profile: import("./profile").UserProfile | null;
	}>;
	"details:links": EventHandler<{
		target: number;
		offset: number;
		items: import("./profile").ConversationLink[];
		more: boolean;
	}>;
	"details:preview": EventHandler<{
		target: number;
		url: string;
		preview: import("./msg").LinkPreview | null;
		// Too many requests: ask again later
		busy?: boolean;
	}>;

	// Packages with the advanced API (see server/plugins/packages/advanced.ts)
	"package:push": EventHandler<{pkg: string; event: string; data: unknown}>;
	"package:rpc:result": EventHandler<{pkg: string; id: string; result?: unknown; error?: string}>;

	open: (id: number) => void;

	"channel:unread": EventHandler<{
		chan: number;
		unread: number;
		highlight: number;
		firstUnread: number;
	}>;

	part: EventHandler<{chan: number}>;

	"sign-out": NoPayloadEventHandler;

	"sync_sort:networks": EventHandler<{order: SharedNetwork["uuid"][]}>;
	"sync_sort:channels": EventHandler<{
		network: SharedNetwork["uuid"];
		order: SharedChan["id"][];
	}>;

	topic: EventHandler<{chan: number; topic: string}>;

	users: EventHandler<{chan: number}>;
	"user:away": EventHandler<{chan: number; nick: string; away: string | null}>;

	"users:online": EventHandler<{changedChannels: string[]; networkId: string}>;
	"users:offline": EventHandler<{changedChannels: string[]; networkId: string}>;

	more: EventHandler<{
		chan: number;
		// The request this answers. Without it, the server sent this by
		// itself: the newest page, once a channel is first read from storage
		request?: number;
		messages: SharedMsg[];
		totalMessages: number;
		hasMore: boolean;
		storageCursor?: HistoryCursor;
	}>;

	// The message a reply answers, looked up by its msgid: null when the
	// server doesn't have it
	"msg:parent": EventHandler<{
		chan: number;
		msgid: string;
		parent: ReplyParent | null;
	}>;

	"messages:around": EventHandler<{
		chan: number;
		// The time that was asked for
		time?: number;
		messages: SharedMsg[];
		hasMoreBefore: boolean;
		hasMoreAfter: boolean;
	}>;

	"messages:after": EventHandler<{
		chan: number;
		request?: number;
		messages: SharedMsg[];
		hasMore: boolean;
	}>;

	"msg:preview": EventHandler<{id: number; chan: number; time?: number; preview: LinkPreview}>;
	// Nicks found in messages that came before the channel's user list
	"msg:users": EventHandler<{
		chan: number;
		messages: {id: number; time: number; users: string[]}[];
	}>;
	"msg:special": EventHandler<{chan: number; data?: unknown}>;
	msg: EventHandler<{msg: SharedMsg; chan: number; highlight?: number; unread?: number}>;

	init: EventHandler<{
		active: number;
		networks: SharedNetwork[];
		bouncers?: SharedBouncer[];
		token?: string;
		// The account's name; none in public mode
		user?: string;
		storageUnavailable?: boolean;
	}>;
	"storage:unavailable": NoPayloadEventHandler;
	"storage:write-status": EventHandler<StorageWriteStatus>;

	"search:results": EventHandler<SearchResultsChunk>;

	quit: EventHandler<{network: string}>;

	typing: EventHandler<{
		network: string;
		chan: number;
		nick: string;
		status: TypingStatus;
	}>;

	error: (error: unknown) => void;

	connecting: NoPayloadEventHandler;

	join: EventHandler<{
		shouldOpen: boolean;
		index: number;
		network: string;
		chan: SharedNetworkChan;
	}>;
}

type AuthPerformData =
	| Record<string, never> // funny way of saying an empty object
	| {user: string; password: string}
	| {passkey: unknown; visible?: boolean}
	| {oidc: string; visible?: boolean}
	| {
			user: string;
			token: string;
			lastMessage: number;
			openChannel: number | null;
			hasConfig: boolean;
			configGeneration?: number;
			visible?: boolean;
	  };

// Whether the settings were saved, or why not
type BouncerSaveReply = (error: string | null) => void;

interface ClientToServerEvents {
	"auth:perform": EventHandler<AuthPerformData>;
	"auth:passkey:options": NoPayloadEventHandler;
	"auth:passkey:second": EventHandler<unknown>;

	"passkey:list": NoPayloadEventHandler;
	"passkey:register:options": EventHandler<{password?: string; assertion?: unknown}>;
	"passkey:register": EventHandler<{response: unknown; name?: string}>;
	"passkey:remove": EventHandler<{id: string; password?: string; assertion?: unknown}>;

	"oidc:status": NoPayloadEventHandler;
	"oidc:link": EventHandler<{password?: string; assertion?: unknown}>;
	"oidc:unlink": NoPayloadEventHandler;
	"oidc:link:finish": EventHandler<{code: string}>;

	"bouncer:list": NoPayloadEventHandler;
	"bouncer:add": (data: BouncerFormData, reply?: BouncerSaveReply) => void;
	"bouncer:edit": (data: BouncerFormData & {uuid: string}, reply?: BouncerSaveReply) => void;
	"bouncer:remove": EventHandler<{uuid: string}>;
	"bouncer:test": EventHandler<BouncerFormData & {id: number}>;
	"bouncer:add-network": EventHandler<BouncerAddNetworkData>;
	"bouncer:attach-network": EventHandler<{bouncerUuid: string; netId: string}>;
	"bouncer:detach-network": EventHandler<{bouncerUuid: string; netId: string}>;
	"bouncer:change-network": EventHandler<BouncerChangeNetworkData>;

	changelog: NoPayloadEventHandler;

	"change-password": EventHandler<{
		old_password: string;
		new_password: string;
		verify_password: string;
	}>;

	open: (channelId: number) => void;

	// Whether the browser tab is on screen, as opposed to in the background
	"window:visible": (visible: boolean) => void;

	names: EventHandler<{target: number}>;

	input: EventHandler<{target: number; text: string; replyTo?: string}>;

	"upload:auth": NoPayloadEventHandler;
	"upload:ping": (token: string) => void;

	"mute:change": EventHandler<{target: number; setMutedTo: boolean}>;
	"pin:change": EventHandler<{target: number; setPinnedTo: boolean}>;
	"tracker:user": EventHandler<{target: number; nick: string}>;
	// Look up a user's metadata (on opening them), if not known
	"metadata:lookup": EventHandler<{network: string; nick: string}>;

	"package:asset:ticket": (
		data: {pkg: string; path: string},
		ack: (token: string | null) => void
	) => void;
	"package:rpc": EventHandler<{pkg: string; id: string; method: string; args?: unknown}>;
	"profile:get": EventHandler<{target: number; nick: string; refresh?: boolean}>;
	"details:links": EventHandler<{target: number; offset: number}>;
	"details:preview": EventHandler<{target: number; url: string}>;
	"gifs:search": EventHandler<{
		id: string;
		q: string;
		pos?: string | null;
		provider?: string;
		kind?: "gifs" | "stickers";
	}>;
	"gifs:fetch": EventHandler<{id: string; url: string}>;

	"push:register": EventHandler<PushSubscriptionJSON>;
	"push:unregister": NoPayloadEventHandler;

	"setting:get": NoPayloadEventHandler;
	"setting:set": EventHandler<{name: string; value: unknown}>;
	"package:storage:get": NoPayloadEventHandler;
	"package:storage:set": (
		data: {pkg: string; key: string; value: unknown},
		ack?: (reply: PackageStorageReply) => void
	) => void;
	"network:favicon": EventHandler<{uuid: string; refresh?: boolean}>;

	"sessions:get": NoPayloadEventHandler;

	"sort:networks": EventHandler<{order: SharedNetwork["uuid"][]}>;
	"sort:channels": EventHandler<{
		network: SharedNetwork["uuid"];
		order: SharedChan["id"][];
	}>;

	"mentions:dismiss": (msgId: number) => void;
	"mentions:dismiss_all": NoPayloadEventHandler;
	"mentions:get": NoPayloadEventHandler;

	more: EventHandler<{
		target: number;
		// Sent back with the answer
		request?: number;
		lastId: number;
		// Time of the message `lastId` refers to. Ids are not unique across
		// a channel's history, id and time together are
		lastTime?: number;
		condensed: boolean;
		// Time of the oldest message the client holds, used to page from
		// storage once the server no longer has that message in memory
		beforeTime?: number;
		storageCursor?: HistoryCursor;
	}>;

	"messages:around": EventHandler<{target: number; time: number}>;
	"msg:parent": EventHandler<{target: number; msgid: string}>;

	"messages:after": EventHandler<{target: number; request?: number; afterTime: number}>;

	"msg:preview:fetch": EventHandler<{
		target: number;
		msgId: number;
		time: number;
		link: string;
		quiet?: boolean;
	}>;
	"msg:preview:toggle": EventHandler<{
		target: number;
		messageIds?: number[];
		msgId?: number;
		shown?: boolean | null;
		link?: string;
	}>;

	"network:get": (uuid: string) => void;
	// TODO typing
	"network:edit": (data: Record<string, unknown>) => void;
	"network:new": (data: Record<string, unknown>) => void;

	"sign-out": (token?: string) => void;
	"sessions:sign-out-others": NoPayloadEventHandler;

	"history:clear": EventHandler<{target: number}>;

	search: EventHandler<SearchRequest>;
	"search:cancel": EventHandler<number>;

	typing: EventHandler<{target: number; status: TypingStatus}>;
}

// Socket.IO requires these interfaces to be defined even if empty
// Using Record<string, never> to explicitly indicate no events/data are defined
type InterServerEvents = Record<string, never>;

type SocketData = Record<string, never>;

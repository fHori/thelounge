import {Channel} from "../../models/channel.js";
import {Message} from "../../models/message.js";
import {Network} from "../../models/network.js";
import {HistoryCursor, SearchQuery, SearchResponse} from "../../../shared/types/storage.js";
import type {MessageType} from "../../../shared/types/msg.js";

export type DeletionRequest = {
	olderThanDays: number;
	messageTypes: MessageType[] | null; // null means no restriction
	limit: number; // -1 means unlimited
};

interface MessageStorage {
	isEnabled: boolean;

	enable(): Promise<void>;

	close(): Promise<void>;

	index(network: Network, channel: Channel, msg: Message): Promise<void>;

	deleteChannel(network: Network, channel: Channel): Promise<void>;

	getMessages(
		network: Network,
		channel: Channel,
		ensureIdAbove: (maxId: number) => void,
		limit?: number
	): Promise<Message[]>;

	canProvideMessages(): boolean;
}

type SearchFunction = (query: SearchQuery) => Promise<SearchResponse>;

export interface SearchableMessageStorage extends MessageStorage {
	search: SearchFunction;
}

/**
 * The storage the server reads history from and searches: SQLite, run on its
 * own thread (see sqliteThread.ts).
 */
export interface MessageProvider extends SearchableMessageStorage {
	getMaxMessageId(): Promise<number>;

	getMessageByMsgid(
		networkUuid: string,
		channelName: string,
		msgid: string
	): Promise<Message | null>;

	/** See SqliteMessageStorage.applyReaction */
	applyReaction(
		networkUuid: string,
		channelName: string,
		msgid: string,
		reaction: string,
		nick: string,
		remove: boolean
	): Promise<Record<string, string[]> | null>;

	getMessagesBefore(
		networkUuid: string,
		channelName: string,
		beforeTime: number,
		limit: number,
		inclusive?: boolean
	): Promise<Message[]>;

	getHistoryPage(
		networkUuid: string,
		channelName: string,
		time: number,
		rowId: number | undefined,
		limit: number
	): Promise<{message: Message; cursor: HistoryCursor}[]>;

	getMessagesAround(
		networkUuid: string,
		channelName: string,
		targetTime: number,
		limit?: number
	): Promise<{messages: Message[]; hasMoreBefore: boolean; hasMoreAfter: boolean}>;

	getMessagesAfter(
		networkUuid: string,
		channelName: string,
		afterTime: number,
		limit: number
	): Promise<Message[]>;

	deleteMessages(req: DeletionRequest): Promise<number>;
}

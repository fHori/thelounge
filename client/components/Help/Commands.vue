<template>
	<div>
		<h1 class="settings-page-title">Commands</h1>

		<div class="help-item">
			<div class="subject">
				<code>/away [message]</code>
			</div>
			<div class="description">
				<p>Mark yourself as away with an optional message.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/back</code>
			</div>
			<div class="description">
				<p>Remove your away status (set with <code>/away</code>).</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/ban nick</code>
			</div>
			<div class="description">
				<p>
					Ban (<code>+b</code>) a user from the current channel. This can be a nickname or
					a hostmask.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/banlist</code>
			</div>
			<div class="description">
				<p>Load the banlist for the current channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/collapse</code>
			</div>
			<div class="description">
				<p>
					Collapse all previews in the current channel (opposite of
					<code>/expand</code>)
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/connect host [port]</code>
			</div>
			<div class="description">
				<p>
					Connect to a new IRC network. If <code>port</code> starts with a
					<code>+</code> sign, the connection will be made secure using TLS.
				</p>
				<p>Alias: <code>/server</code></p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/ctcp target cmd [args]</code>
			</div>
			<div class="description">
				<p>
					Send a <abbr title="Client-to-client protocol">CTCP</abbr>
					request. Read more about this on
					<a
						href="https://en.wikipedia.org/wiki/Client-to-client_protocol"
						target="_blank"
						rel="noopener"
						>the dedicated Wikipedia article</a
					>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/deop nick [...nick]</code>
			</div>
			<div class="description">
				<p>Remove op (<code>-o</code>) from one or several users in the current channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/devoice nick [...nick]</code>
			</div>
			<div class="description">
				<p>
					Remove voice (<code>-v</code>) from one or several users in the current channel.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/disconnect [message]</code>
			</div>
			<div class="description">
				<p>Disconnect from the current network with an optionally-provided message.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/expand</code>
			</div>
			<div class="description">
				<p>
					Expand all previews in the current channel (opposite of
					<code>/collapse</code>)
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/invite nick [channel]</code>
			</div>
			<div class="description">
				<p>
					Invite a user to the specified channel. If
					<code>channel</code> is omitted, user will be invited to the current channel.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/ignore nick</code>
			</div>
			<div class="description">
				<p>
					Block any messages from the specified user on the current network. This can be a
					nickname or a hostmask.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/ignorelist</code>
			</div>
			<div class="description">
				<p>Load the list of ignored users for the current network.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/join channel [password]</code>
			</div>
			<div class="description">
				<p>
					Join a channel. Password is only needed in protected channels and can usually be
					omitted.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/kick nick [reason]</code>
			</div>
			<div class="description">
				<p>Kick a user from the current channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/kickban nick [reason]</code>
			</div>
			<div class="description">
				<p>
					Kick and ban (<code>+b</code>) a user from the current channel. Unlike
					<code>/ban</code>, only nicknames (and not host masks) can be used.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/list</code>
			</div>
			<div class="description">
				<p>Retrieve a list of available channels on this network.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/me message</code>
			</div>
			<div class="description">
				<p>
					Send an action message to the current channel. The Lounge will display it
					inline, as if the message was posted in the third person.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/mode flags [args]</code>
			</div>
			<div class="description">
				<p>
					Set the given flags to the current channel if the active window is a channel,
					another user if the active window is a private message window, or yourself if
					the current window is a server window.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/msg channel message</code>
			</div>
			<div class="description">
				<p>Send a message to the specified channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/mute [...channel]</code>
			</div>
			<div class="description">
				<p>
					Prevent messages from generating any feedback for a channel. This turns off the
					highlight indicator, hides mentions and inhibits push notifications. Muting a
					network lobby mutes the entire network. Not specifying any channel target mutes
					the current channel. Revert with <code>/unmute</code>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/nick newnick</code>
			</div>
			<div class="description">
				<p>Change your nickname on the current network.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/notice channel message</code>
			</div>
			<div class="description">
				<p>Sends a notice message to the specified channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/op nick [...nick]</code>
			</div>
			<div class="description">
				<p>Give op (<code>+o</code>) to one or several users in the current channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/part [channel]</code>
			</div>
			<div class="description">
				<p>
					Close the specified channel or private message window, or the current channel if
					<code>channel</code> is omitted.
				</p>
				<p>Aliases: <code>/close</code>, <code>/leave</code></p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/rejoin</code>
			</div>
			<div class="description">
				<p>
					Leave and immediately rejoin the current channel. Useful to quickly get op from
					ChanServ in an empty channel, for example.
				</p>
				<p>Alias: <code>/cycle</code></p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/query nick</code>
			</div>
			<div class="description">
				<p>Send a private message to the specified user.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/quit [message]</code>
			</div>
			<div class="description">
				<p>Disconnect from the current network with an optional message.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/raw message</code>
			</div>
			<div class="description">
				<p>Send a raw message to the current IRC network.</p>
				<p>Aliases: <code>/quote</code>, <code>/send</code></p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/slap nick</code>
			</div>
			<div class="description">
				<p>Slap someone in the current channel with a trout!</p>
			</div>
		</div>

		<div v-if="store.state.settings.searchEnabled" class="help-item">
			<div class="subject">
				<code>/search query</code>
			</div>
			<div class="description">
				<p>Search for messages in the current channel / user</p>
				<p>
					Narrow it down with <code>from:nick</code>, <code>has:link</code>,
					<code>on:2026-11-01</code>, <code>before:2026-11-01</code> and
					<code>after:2026-11-01</code>.
				</p>
				<p>
					<code>"exact words"</code> for whole words, <code>-word</code> or
					<code>-from:nick</code> to leave out.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/topic [newtopic]</code>
			</div>
			<div class="description">
				<p>
					Get the topic in the current channel. If <code>newtopic</code> is specified,
					sets the topic in the current channel.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/cleartopic</code>
			</div>
			<div class="description">
				<p>Clear the topic in the current channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/unban nick</code>
			</div>
			<div class="description">
				<p>
					Unban (<code>-b</code>) a user from the current channel. This can be a nickname
					or a hostmask.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/unignore nick</code>
			</div>
			<div class="description">
				<p>
					Unblock messages from the specified user on the current network. This can be a
					nickname or a hostmask.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/unmute [...channel]</code>
			</div>
			<div class="description">
				<p>
					Un-mutes the given channel(s) or the current channel if no channel is provided.
					See <code>/mute</code> for more information.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/voice nick [...nick]</code>
			</div>
			<div class="description">
				<p>Give voice (<code>+v</code>) to one or several users in the current channel.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/whois nick</code>
			</div>
			<div class="description">
				<p>Retrieve information about the given user on the current network.</p>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {useStore} from "../../js/store";

export default defineComponent({
	name: "HelpCommands",
	setup() {
		const store = useStore();
		return {store};
	},
});
</script>

<template>
	<div>
		<h1 class="settings-page-title">Shortcuts</h1>

		<h2>Keyboard</h2>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>↓</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>↓</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the next lobby in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>↑</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>↑</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the previous lobby in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>←</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>←</kbd></span>
			</div>
			<div class="description">
				<p>Collapse current network.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>→</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>→</kbd></span>
			</div>
			<div class="description">
				<p>Expand current network.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>↓</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>↓</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the next window in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>↑</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>↑</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the previous window in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>Ctrl</kbd> <kbd>↓</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>⌘</kbd> <kbd>↓</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the next window with unread messages in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>Ctrl</kbd> <kbd>↑</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>⌘</kbd> <kbd>↑</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the previous window with unread messages in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>A</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>A</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the first window with unread messages.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>S</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>S</kbd></span>
			</div>
			<div class="description">
				<p>Toggle sidebar.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>U</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>U</kbd></span>
			</div>
			<div class="description">
				<p>Toggle channel user list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>J</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>J</kbd></span>
			</div>
			<div class="description">
				<p>Toggle jump to channel switcher.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>M</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>M</kbd></span>
			</div>
			<div class="description">
				<p>Toggle recent mentions popup.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Alt</kbd> <kbd>/</kbd></span>
				<span v-else><kbd>⌥</kbd> <kbd>/</kbd></span>
			</div>
			<div class="description">
				<p>Switch to the help menu.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span><kbd>Esc</kbd></span>
			</div>
			<div class="description">
				<p>
					Close current contextual window (context menu, image viewer, topic edit, etc)
					and remove focus from input.
				</p>
			</div>
		</div>

		<h2>Formatting</h2>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>K</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>K</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark any text typed after this shortcut to be colored. After hitting this
					shortcut, enter an integer in the range
					<code>0—15</code> to select the desired color, or use the autocompletion menu to
					choose a color name (see below).
				</p>
				<p>
					Background color can be specified by putting a comma and another integer in the
					range <code>0—15</code> after the foreground color number (autocompletion works
					too).
				</p>
				<p>
					A color reference can be found
					<a
						href="https://modern.ircdocs.horse/formatting.html#colors"
						target="_blank"
						rel="noopener"
						>here</a
					>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>B</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>B</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark all text typed after this shortcut as
					<span class="irc-bold">bold</span>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>U</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>U</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark all text typed after this shortcut as
					<span class="irc-underline">underlined</span>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>I</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>I</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark all text typed after this shortcut as
					<span class="irc-italic">italics</span>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>S</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>S</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark all text typed after this shortcut as
					<span class="irc-strikethrough">struck through</span>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>M</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>M</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark all text typed after this shortcut as
					<span class="irc-monospace">monospaced</span>.
				</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<span v-if="!isApple"><kbd>Ctrl</kbd> <kbd>O</kbd></span>
				<span v-else><kbd>⌘</kbd> <kbd>O</kbd></span>
			</div>
			<div class="description">
				<p>
					Mark all text typed after this shortcut to be reset to its original formatting.
				</p>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";

export default defineComponent({
	name: "HelpShortcuts",
	setup() {
		const isApple = navigator.platform.match(/(Mac|iPhone|iPod|iPad)/i) || false;
		return {isApple};
	},
});
</script>

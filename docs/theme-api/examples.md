# Example

A theme with an option, a profile popout and a button on the network list.

`package.json`:

```json
{
  "name": "thelounge-theme-example",
  "version": "1.0.0",
  "keywords": ["thelounge", "thelounge-theme"],
  "thelounge": {
    "name": "Example",
    "type": "theme",
    "css": "theme.css",
    "client": "client.js",
    "files": ["client.js", "cozy.css"],
    "themeColor": "#1a1a1e",
    "options": {
      "messageDisplay": {
        "type": "select",
        "label": "Message display",
        "default": "compact",
        "choices": {"compact": "Compact", "cozy": "Cozy"},
        "css": {"cozy": "cozy.css"}
      },
      "messageGap": {
        "type": "range",
        "label": "Space between messages",
        "default": 4,
        "min": 0,
        "max": 16,
        "unit": "px",
        "cssVar": "--example-message-gap"
      }
    }
  }
}
```

Each option also sets a `data-theme-<option>` attribute on `<html>`. Don't add an accent colour option: the user's Accent sets `--button-color`, so use that and give it a default.

`client.js`:

```js
export default function setup(api) {
  if (api.version !== 1) {
    return;
  }

  const {h, defineComponent, reactive} = api.vue;
  const open = reactive({nick: null, channel: null, top: 0});

  api.slots.register(
    "sidebar.rail.end",
    defineComponent({
      setup: () => () =>
        h(
          "button",
          {type: "button", class: "btn", onClick: () => api.actions.navigate("Connect")},
          "Add a network"
        ),
    })
  );

  // A left-click on a name shows the profile card instead of the menu
  api.hooks.register("nick.click", ({element, nick, channel}) => {
    if (!channel) {
      return false;
    }

    Object.assign(open, {nick, channel: channel.id, top: element.getBoundingClientRect().top});
    return true;
  });

  api.slots.register(
    "chat.overlay",
    defineComponent({
      props: ["network", "channel"],
      setup: (props) => () =>
        open.channel === props.channel.id
          ? h("div", {class: "example-popout", style: {position: "fixed", top: `${open.top}px`}}, [
              h(api.components.ProfileCard, {channel: props.channel, nick: open.nick}),
              h("button", {type: "button", onClick: () => (open.channel = null)}, "Close"),
            ])
          : null,
    })
  );
}
```

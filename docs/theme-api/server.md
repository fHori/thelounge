# Server API

::: warning Experimental
Unlike the client API, this one may change between releases.
:::

A package asks for it with `"thelounge": {"api": ["server"]}` and exports `onServerStart({Advanced})` from its `main` file. Its code runs only once the admin allowed it, see [Security](./security.md).

```js
export function onServerStart({Advanced, Logger}) {
  Advanced.rpc.register("hello", ({client}) => `Hello ${client.name}`);
}
```

| `Advanced.`                                                              |                                                                                                                                                                |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `events.on(name, fn)`                                                    | `message` (`{client, network, channel, message: {type, nick, text, self}}`), `socket:connect` and `socket:disconnect` (`{client, socketId}`)                   |
| `rpc.register(name, handler, validate?)`                                 | A method for the package's client module (`api.rpc`). The handler gets `({client, socketId}, args)`; `validate(args)` returns whether the arguments are usable |
| `push.toUser(name, event, data)`, `push.toSocket(socketId, event, data)` | A message to a user's browsers, or to one (`api.onPush`)                                                                                                       |
| `routes.getPublic(path, handler)`                                        | A GET route under `/packages/<name>/x/`, open to anyone without signing in                                                                                     |
| `privateAssets.register(handler)`                                        | Images for one user, below                                                                                                                                     |
| `users.list()`                                                           | The users who are loaded                                                                                                                                       |
| `trackers.get(id)`                                                       | A tracker from `config.js`: `{id, name}` or `null`                                                                                                             |
| `config()`                                                               | The package's own settings, `packageConfig["<name>"]` in `config.js`                                                                                           |

A client is `{name, networks}`. A network has `uuid`, `name`, `host`, `nick`, `connected`, `channels` (`{id, name, type}`) and `trackers`. They are live and read-only, and hold no passwords or messages.

Method arguments are limited to 64 KiB, plus 768 KiB of binary data (`ArrayBuffer`, typed arrays), and calls are limited per browser. Any signed-in user's browser can call a method, so check what the caller may do.

## Private images

`privateAssets.register(handler)` answers `api.privateAssets.get(path)`. The handler gets `({name}, path)` and returns a Buffer or `null`: return only what belongs to that user. PNG, JPEG, GIF, WebP and AVIF up to 512 KiB are served. Paths are letters, digits, `_`, `-` and `/`, ending in a file extension. Not available in public mode.

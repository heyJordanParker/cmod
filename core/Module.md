# The mod library

`@cmodjs/core` is the library every mod imports and bundles: it defines a mod, runs it in Claude Code's hooks worker, and tests it without Claude Code. It is not the cmod program, and it never runs a mod's install or uninstall steps.

`@cmodjs/core` follows VS Code's extension API: a mod is an extension, the session's hooks worker its extension host, and `provide` its `registerXProvider`.

# Deviations

- A mod hears only the session it runs in, as an extension hears only its own window, and also reads and acts on every other session through `cmod serve`, where an extension reaches no other window.
- `state.memory` and `state.session` are cmod's own, because VS Code has no conversations.
- Panes are webviews only Claude Code draws, and a mod draws every part as cmod's own element data rather than HTML, because Claude Code's terminal draws no HTML.
- `mod.secrets` keeps secrets as plain values in `secrets.json`, where VS Code's `SecretStorage` seals them with a keychain key.

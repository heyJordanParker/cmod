# The cmod program

The cmod program is the `cmod` command: it installs, sets up, checks, and publishes mods, and `cmod serve` is the one process per computer that serves every session on it. It is not the library a mod imports, which is `@cmodjs/core`, and it never runs inside a Claude Code session.

The cmod program follows VS Code's extension architecture: the `cmod` command is the `code` command and its extension manager, and `cmod serve` is VS Code's shared process, holding every program's providers and carrying calls to other devices as VS Code's Remote Development server does.

Neighbors: anyhost keeps every Claude Code session of every machine in Cloudflare R2, resumes any session on any machine from R2 alone, and sleeps an idle session and wakes it on an open or a message, and its program provides `cmod/Devices` and `cmod/Sessions` to `cmod serve`. herdr-core (`hc`) runs programs and coding agents in terminals that stay alive, and cmod starts tasks, resumes ended sessions, and ends sessions in its terminals.

# Deviations

- `cli/src/workspace` follows tmux, whose server holds the layout that each terminal shows, where VS Code keeps each window's layout in that window. It stores the layout, where tmux loses it with its server, and another computer takes the writing over, because one Workspace serves all of a person's computers.
- `cmod serve` reads and acts on every session of the computer, and of each device it reaches, where VS Code's shared process reaches no other window.
- cmod reaches another device through the address or message channel a `cmod/Devices` provider gives and carries whole JSON-RPC messages over it, where a VS Code `RemoteAuthorityResolver` answers an address or a channel that carries bytes.
- `cmod secrets` keeps every mod's secrets as plain values in `secrets.json`, mode 600, where VS Code's `SecretStorage` seals them with a keychain key.

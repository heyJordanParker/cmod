# Capabilities

- A person can show or hide the Sidebar, which holds the Dashboard, every mod's views, and the pages mods open (`meta+0`).
- A person can open and press the computer views a service program draws, as tabs of the Sidebar under This computer (`computerViews` in `sidebar.ts`).
- A person can open Settings, where they turn a mod off or on, remove it, and finish its setup (`/mods`, `meta+m`).
- A person can read the Log of every mod's failures, and copy one, report it, or ask Claude to report it (`failuresLog` in `settings.ts`).
- A person can choose to see toasts for errors from installed mods (`showsInstalledModErrors`).
- A person can see the session as a map of each prompt and what Claude did for it, and press a row to scroll there (`/history`, `meta+h`).
- A person can place every mod's widgets by the prompt, while Claude works, after each turn, or on the Dashboard, and move each one in Settings (`moves` in `settings.ts`).
- A person can reload a session from one `Plugins changed` toast after a plugin is updated, turned on, or turned off, and no session reloads by itself: the toast stays until the person presses Reload, which waits for a running turn to end (`offerReload` and `reloadWhenIdle` in `mod.ts`).
- A mod can reach every other session through `cmod serve`, which the plugin keeps running as a service (`program` with `isService` in `mod.ts`).
- A person's running session is told, at its next prompt, each rule of a mod that changed since the session loaded it, and a reload of the plugin tells nothing twice (`rulesNotes` in `mod.ts`).

# The cmod plugin

The cmod plugin is the mod that runs cmod inside each Claude Code session: it draws Settings, the Sidebar, History, and every mod's widgets, keeps the Log, offers Reload when plugins change, and connects its session to `cmod serve`. It is not the cmod program, and it installs nothing but that program.

The cmod plugin follows VS Code's workbench, which places every extension's status bar items, views, and editors in one window.

# Deviations

- Claude Code, the browser app, and any app that reaches `cmod/UI` each place a mod's widgets, views, and pages, as each VS Code workbench places an extension's parts, so the plugin is one of several workbenches.
- Mods draw their parts as cmod's own element data rather than HTML, because Claude Code's terminal draws no HTML.
- The plugin hears only the session it runs in, as a VS Code window does, and reaches every other session through `cmod serve`.

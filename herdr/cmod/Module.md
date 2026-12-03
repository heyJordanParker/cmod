# cmod's Herdr mod

cmod's Herdr mod draws every Claude Code session's widgets, views, and pages in the Herdr app, through `cmod/UI`. It is not a cmod mod: Herdr loads it, and `cmod serve` places it in Herdr's `mods/cmod/`.

cmod's Herdr mod follows a VS Code workbench, which places an extension's parts in its own window.

# Deviations

- It reaches the parts through the `cmod/UI` interface, as Claude Code and the browser app do, where a VS Code workbench hosts its extensions itself.
- It draws cmod's element data rather than HTML, because a mod draws every part that way.

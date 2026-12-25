# The Sidebar

## Press ⌘0
Sees: the Sidebar beside the conversation, on the tab it showed last. Pressed again, it is gone.
Goes to: the Sidebar

## Press a tab
Sees: `0: Dashboard` first, then one tab for each open view, `1:` to `8:`, then the views of programs of this computer, and `9: Settings` at the right end. The shown tab stands in its own color.
Goes to: that tab

## Press × on a tab
Sees: the tab goes. Dashboard, Settings, and the tabs of this computer's programs have no ×.
Goes to: the tab beside it. The Sidebar goes with the last one.

## Move with the keys
Sees: `↑↓ scroll`, `tab move`, and `esc hide` at the bottom while the Sidebar has the keys, and `click focus` while the prompt has them.
Goes to: stays

## Open a view of a program that runs on this computer
Sees: its own tab, which shows the same thing in every session.
Goes to: that tab

# The Dashboard

## Read the widgets
Sees: each widget placed on the Dashboard, in its rows. With none, "Nothing is on the Dashboard yet."
Goes to: stays

## Press Arrange widgets
Sees: the button, only while the Dashboard is empty.
Goes to: Widgets, in cmod's Settings

# Settings

## Open Settings with ⌘M, /mods, or its tab
Sees: every mod, with its version. One that is off says `off`, and one that needs setup stands in the warning color. `/mods <name>` opens that mod.
Goes to: Settings

## Press a mod
Sees: its version, what it is, whether it runs as a service, and the address its web app has on the person's other devices. Under that come its own settings pages, its options, its hotkeys, and its changelog.
Goes to: that mod, and `← All mods` leads back

## Press Turn off or Turn on
Sees: "Off: Claude Code does not load it." on a mod that is off.
Goes to: stays

## Press Remove
Sees: a question that names what happens, with Keep and Remove.
Goes to: the list of mods, once it is removed

## Press Finish setup
Sees: "Needs setup:" with the open steps by name.
Goes to: the first open step

## Change an option
Sees: a box with the value, and "Saved" with when the mod reads it. An option the organization set shows its value and no box.
Goes to: stays

## Bind a hotkey
Sees: a box with the keys, or `Unbound`.
Goes to: stays

## Read what changed in a mod
Sees: its newest versions with their dates, and the installed one marked.
Goes to: stays

# cmod's own Settings

## Place a widget
Sees: the widgets of each place: above the prompt, below the prompt, while Claude works, when a turn ends, and on the Dashboard. A pressed one shows `← left`, `↓ down`, `↑ up`, `→ right`, and Hide or Show, on the keys h, j, k, l, and x.
Goes to: stays, and the widget moves in every session

## Turn a preference on or off
Sees: four switches: errors from installed mods, web apps on the person's other devices, sessions for agents on their tailnet, and round ends of bars.
Goes to: stays

## Read the Log
Sees: each failure and warning of every mod, newest first: the mod, when, how many times, what failed, and the versions it happened on. It has pages.
Goes to: stays

## Press Copy on a failure
Sees: "Copied the error."
Goes to: stays

## Press Report on a failure
Sees: `Ask Claude to report it`, the link to report it to the mod's author on GitHub or by email, and Back.
Goes to: the conversation, the browser, or the mail app

# History

## Open History with ⌘H or /history
Sees: each prompt of the session, newest first, with its time. A running one says `Working`.
Goes to: History

## Find a prompt
Sees: a box, and only the prompts and steps that hold the words. With none, "No prompt matches."
Goes to: stays

## Open a prompt
Sees: under it, each reply, tool, Skill, file, note, and subagent, and the subagent's own steps under that. A failed tool stands in red.
Goes to: stays

## Press a row
Sees: the conversation scrolls to it.
Goes to: that place in the conversation

## Press Show earlier
Sees: how many more prompts come.
Goes to: stays

# A mod's setup

## Hear that a mod needs setup
Sees: the notice "Finish setting up" with the next step's name and Continue. It stays until the setup is done.
Goes to: the step, on Continue

## Fill in the settings a mod needs
Sees: each missing setting with its box, and "✓ saved" or what is wrong. A secret has `Open /config`.
Goes to: the first step, on Next

## Go through the steps
Sees: the step's name, "(1 of 3)", what the mod draws, and Next or Finish. A step that is not done says "Finish <the step> first."
Goes to: the next step, or the conversation after the last

## Press Not now
Sees: the step goes, and the notice stays for later.
Goes to: the conversation

# The notices above the prompt

## Read a notice
Sees: up to three at once, and `+2 more` for the rest.
Goes to: stays

## Press Report on an error
Sees: `Ask Claude to report it`, the link to the author, `Copy the error`, and Back. An error that can be tried again has Retry.
Goes to: stays

## Press Reload when plugins changed
Sees: "Plugins changed" with each mod that is new, updated, or turned on or off. During a turn it says "Reloads when this turn ends."
Goes to: stays, and the half-typed prompt stays too

## Hear that a mod is off
Sees: the mods that need a newer cmod, with Retry, which updates cmod.
Goes to: stays

## Hear that a linked mod does not build
Sees: the mod and the error. It goes once the mod builds.
Goes to: stays

## Hear that a removed mod is uninstalled
Sees: "<the mod> is uninstalled", or why it could not be.
Goes to: stays

# Extensions (cmod)

Precedent: VS Code's extension architecture, kept. A mod is an extension, the session's hooks
worker its extension host, a program a language server, and a provider on another device a
remote extension host.

## User problem

Mods add capabilities and reach their programs on any device. Today cmod's own Board and
session state also travel as provider calls between devices, and interfaces pass bare string
ids.

## Capabilities

- Mods, providers and interfaces on this device and, over anyhost's Network, on other devices.
  This is the one way any cmod system calls another device.
- Primitives across interfaces: the interface layer sends each primitive's reference and
  rebuilds it on the receiving side. A lint refuses an id type or a bare string where a
  primitive exists.
- Harnesses: the programs sessions run in. `cmod-claude-code` delivers each session's composed
  instructions and permissions.
- Clients: the apps that show sessions, their role labels and the Board. The web app runs on
  the device Jordan chooses and reads that device's Store.

## API

```diff
  device.read(): Promise<Device>
+ device.list(): Promise<readonly { device: Device; isReachable: boolean }[]>
+ device.add(target: SshTarget): Promise<Device>
+ device.remove(device: Device): Promise<void>
+ type SshTarget = { host: string; user?: string; port?: number }
```

## Deleted

- `cmod/Devices` address mode and its 8-second polling.
- Board and session state calls between devices (`$/call cmod/Board local`, copy polls).

## Verification

- The lint fails a provider signature with `session: string`.
- A call to a provider on another device rebuilds its `Session` argument there.

## As built

- A `Session` crosses a provider call as `{ $mid: 'Session', id }`, VS Code's marshalling of a
  `Uri`, and the receiving mod rebuilds it with `sessions.get`. A program and a script get the
  id, as a language server gets a URI string.
- The lint is a `cmod check` step, "Checking provider signatures", because `cmod check` runs
  oxlint with the mod's own configuration: it refuses a types file that types a `session` or
  `device` as `string`, `SessionId`, or `DeviceId`.
- `device.list()`, `add()` and `remove()` call the `cmod/Devices` provider, whose `devices()`
  now answers each device's `os`, `arch` and `isReachable`.
- Waits on anyhost's Network: the address mode and its polling stay until anyhost's `send`
  carries messages directly over the tailnet, because deleting them first would route every
  device call through the relay's 2 messages a second.
- Deviation: the mod API's existing id fields, such as `Offer.session`, stay ids, and move to
  primitives in one breaking pass of their own.

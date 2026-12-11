// node_modules/@cmodjs/core/hotkeys.js
var hotkeyName = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
var comboShape = /^(?:(?:ctrl|alt|shift|meta)\+){1,2}(?:[a-z0-9]|f(?:[1-9]|1[0-2])|tab|enter|escape|space|backspace|delete|up|down|left|right|home|end|pageup|pagedown|[`\-=[\]\\;',./])$/;
var order = ["ctrl", "alt", "shift", "meta"];
function isCombo(value) {
  if (typeof value !== "string" || !comboShape.test(value))
    return false;
  const modifiers = value.split("+").slice(0, -1);
  return modifiers.every((each, index) => index === 0 || order.indexOf(each) > order.indexOf(modifiers[index - 1]));
}
function checkHotkeys(name, hotkeys) {
  const combos = new Map;
  for (const [key, declared] of Object.entries(hotkeys)) {
    const at = `${name}: hotkeys.${key}`;
    if (!hotkeyName.test(key))
      throw new Error(`${at} is not a hotkey name. Use letters, digits, and _, starting with a letter.`);
    if (declared.title.trim() === "")
      throw new Error(`${at} needs a title, the label Settings shows beside its combo.`);
    if (declared.default === undefined)
      continue;
    if (!isCombo(declared.default))
      throw new Error(`${at} defaults to "${String(declared.default)}", which is not a combo. Give one or two of ctrl, alt, shift, meta in that order, then a key, such as "ctrl+q" or "ctrl+shift+k".`);
    const taken = combos.get(declared.default);
    if (taken !== undefined)
      throw new Error(`${at} defaults to ${declared.default}, which hotkeys.${taken} has too. Give each hotkey its own combo.`);
    combos.set(declared.default, key);
  }
  return hotkeys;
}

// node_modules/@cmodjs/core/installer.js
var stepId = /^[A-Za-z0-9_-]{1,64}$/;
function checkSteps(name, steps) {
  const seen = new Set;
  for (const step of steps) {
    if (!stepId.test(step.id))
      throw new Error(`${name}: the install step "${step.id}" has no valid id. Use 1 to 64 letters, digits, "_", or "-".`);
    if (step.title.trim() === "")
      throw new Error(`${name}: the install step "${step.id}" needs a title, the line the installer shows above it.`);
    if (seen.has(step.id))
      throw new Error(`${name}: two install steps have the id "${step.id}". Give each step its own id.`);
    seen.add(step.id);
  }
}

// node_modules/@cmodjs/core/ids.js
var idText = /^\S{1,128}$/;
function idOf(name) {
  const is = (value) => typeof value === "string" && idText.test(value);
  return {
    is,
    parse: (value) => {
      if (!is(value))
        throw new Error(`${String(JSON.stringify(value))} is no ${name}: an id is 1 to 128 characters with no spaces.`);
      return value;
    }
  };
}
function serialOf(name) {
  const is = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  return {
    is,
    parse: (value) => {
      const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
      if (!is(number))
        throw new Error(`${String(JSON.stringify(value))} is no ${name}: it is a whole number from 0.`);
      return number;
    }
  };
}
var SessionId = idOf("SessionId");
var AgentId = idOf("AgentId");
var SubagentId = SessionId;
var MessageId = idOf("MessageId");
var DeviceId = idOf("DeviceId");
var HarnessId = idOf("HarnessId");
var NativeId = idOf("NativeId");
function nativeOf(harness, session) {
  return { harness, id: NativeId.parse(session) };
}
var ProcessId = {
  is: (value) => typeof value === "string" && /^\d+@\S+$/.test(value) && value.length <= 128,
  parse(value) {
    if (!ProcessId.is(value))
      throw new Error(`${String(JSON.stringify(value))} is no ProcessId: it is <pid>@<startedAt>, such as 4242@2026-12-07T10:00:00.000Z.`);
    return value;
  },
  of: (pid, startedAt) => ProcessId.parse(`${pid}@${startedAt}`)
};
var Sequence = {
  is: (value) => typeof value === "string" && /^[^\s:]+:\d+$/.test(value) && value.length <= 128,
  parse(value) {
    if (!Sequence.is(value))
      throw new Error(`${String(JSON.stringify(value))} is no Sequence: it is <epoch>:<n>, such as k3x9:42.`);
    return value;
  },
  of: (epoch, count) => Sequence.parse(`${epoch}:${count}`),
  epochOf: (sequence) => sequence.slice(0, sequence.lastIndexOf(":")),
  countOf: (sequence) => Number(sequence.slice(sequence.lastIndexOf(":") + 1))
};
var MailId = serialOf("MailId");
var noSession = "";
var noDevice = "";
var unsavedMessage = "";
var unsavedTask = "";
function agentOf(value) {
  return value === undefined ? undefined : AgentId.parse(value);
}

// node_modules/@cmodjs/core/utils/text.js
function listed(items) {
  if (items.length <= 1)
    return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
function firstLine(text) {
  return text.split(`
`).find((line) => line.trim() !== "")?.trim() ?? "";
}
var summaryChars = 200;
function questionOf(input) {
  const question = input["questions"]?.[0]?.question;
  return typeof question === "string" ? question : undefined;
}
function callSummary(input) {
  const named = [input["command"], input["file_path"], input["path"], input["pattern"], input["url"], input["query"], questionOf(input), input["description"], input["prompt"]].find((value) => typeof value === "string");
  return firstLine(typeof named === "string" ? named : JSON.stringify(input)).slice(0, summaryChars);
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
function formatExit(code, reason) {
  const exit = code === null ? "was stopped by a signal" : `exited ${code}`;
  const clause = reason.trim().replace(/[.!?]+$/, "");
  return clause ? `${exit}: ${clause}` : exit;
}

// node_modules/@cmodjs/core/records.js
var listPermissions = ["network", "run", "files", "config"];
var flagPermissions = ["conversation", "prompt", "model", "tasks", "tools", "approve"];
var permissionNames = [...listPermissions, ...flagPermissions];
var hostName = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/;
var programName = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
var releaseVersion = /^\d+\.\d+\.\d+$/;
var settingPath = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9_@-]+)*$/;
var listItemHint = {
  network: 'a host alone, such as "api.github.com", or a socket path, such as "/var/run/docker.sock"',
  run: `a program's command, such as "gh"`,
  files: 'a path that starts with ~/ or /, such as "~/.zshrc"',
  config: `a Claude Code setting's name, or a key path inside one, such as "cleanupPeriodDays" or "env.ANTHROPIC_BASE_URL"`
};
var pluginName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function xdgFolder(env, variable, underHome) {
  const base = env[variable];
  const home = env["HOME"];
  if (base)
    return `${base}/cmod`;
  if (!home)
    throw new Error(`Neither ${variable} nor HOME is set, so cmod has no folder there. Set HOME.`);
  return `${home}/${underHome}/cmod`;
}
function storeFolder(env) {
  return xdgFolder(env, "XDG_DATA_HOME", ".local/share");
}
function recordPath(store, name) {
  return `${store}/records/${checkedName(name)}.json`;
}
function programPath(store, program, version) {
  return `${store}/bin/${checkedName(program)}/${version}/${program}`;
}
function linkedProgramPath(store, program, version) {
  return `${programPath(store, program, version)}.linked`;
}
async function programModifiedMs(modifiedMs, store, record) {
  if (record.program === null)
    return;
  const times = await Promise.all([programPath(store, record.program, record.version), linkedProgramPath(store, record.program, record.version)].map(modifiedMs));
  const found = times.filter((time) => time !== undefined);
  return found.length === 0 ? undefined : Math.max(...found);
}
function isProgramNewer(record, programModifiedMs) {
  return record.program !== null && (programModifiedMs === undefined || programModifiedMs > Date.parse(record.installedAt));
}
async function readCmodVersion(files, store) {
  if (!await files.exists(`${store}/programs/cmod`))
    return;
  const newestFirst = (await files.list(`${store}/bin/cmod`)).filter((name) => releaseVersion.test(name)).toSorted((one, other) => isAtLeast(one, other) ? -1 : 1);
  for (const version of newestFirst)
    if (await files.exists(programPath(store, "cmod", version)) || await files.exists(linkedProgramPath(store, "cmod", version)))
      return version;
  return;
}
function dataFolder(store, name) {
  return `${store}/data/${checkedName(name)}`;
}
function cacheFolder(env, name) {
  return `${xdgFolder(env, "XDG_CACHE_HOME", ".cache")}/${checkedName(name)}`;
}
function configFolder(env, name) {
  const configRoot = env["CLAUDE_CONFIG_DIR"];
  const home = env["HOME"];
  if (configRoot)
    return `${configRoot}/cmods/${checkedName(name)}`;
  if (!home)
    throw new Error(`Neither CLAUDE_CONFIG_DIR nor HOME is set, so ${name} has no config folder. Set HOME.`);
  return `${home}/.claude/cmods/${checkedName(name)}`;
}
function configFolders(env, name, root) {
  return [
    { tier: "system", folder: configFolder(env, name) },
    { tier: "project", folder: projectConfigFolder(root, name) }
  ];
}
function projectConfigFolder(root, name) {
  return `${root}/.claude/cmods/${checkedName(name)}`;
}
function checkedName(name) {
  if (!pluginName.test(name) || name.includes("..")) {
    throw new Error(`"${name}" is not a plugin name: use letters, digits, ".", "_", and "-", starting with a letter or digit.`);
  }
  return name;
}
async function readRecord(read, store, name) {
  const path = recordPath(store, name);
  const text = await read(path);
  if (text === undefined)
    return;
  return parseRecord(text, path);
}
function parseRecord(text, path) {
  const fix = `Delete ${path} and run cmod setup on the plugin again.`;
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). ${fix}`);
  }
  if (!isObject(value))
    throw new Error(`${path} is not a cmod install record. ${fix}`);
  for (const key of ["name", "version", "root", "installedAt", "scriptsSha256"]) {
    if (typeof value[key] !== "string")
      throw new Error(`${path} has no "${key}" text. ${fix}`);
  }
  const uninstall = value["uninstall"];
  if (uninstall !== null && typeof uninstall !== "string")
    throw new Error(`${path} has an "uninstall" that is neither a path nor null. ${fix}`);
  const program = value["program"];
  if (program !== null && typeof program !== "string")
    throw new Error(`${path} has a "program" that is neither a command name nor null. ${fix}`);
  const keys = value["keys"] ?? {};
  if (!isObject(keys) || Object.values(keys).some((command) => typeof command !== "string"))
    throw new Error(`${path} has "keys" that are not key bindings. ${fix}`);
  const permissions = value["permissions"] ?? null;
  if (permissions !== null && !isTextList(permissions))
    throw new Error(`${path} has "permissions" that are not a list of permissions. ${fix}`);
  const grantedOnUpdate = value["grantedOnUpdate"] ?? [];
  if (!isTextList(grantedOnUpdate))
    throw new Error(`${path} has a "grantedOnUpdate" that is not a list of permissions. ${fix}`);
  const installedBy = value["installedBy"] ?? null;
  if (installedBy !== null && !(isObject(installedBy) && (installedBy["session"] === null || typeof installedBy["session"] === "string") && typeof installedBy["pid"] === "number"))
    throw new Error(`${path} has an "installedBy" that names no session and process. ${fix}`);
  return {
    name: value["name"],
    version: value["version"],
    root: value["root"],
    installedAt: value["installedAt"],
    scriptsSha256: value["scriptsSha256"],
    uninstall,
    program,
    keys,
    permissions,
    grantedOnUpdate,
    installedBy
  };
}
function readSteps(pkg) {
  if (pkg === undefined)
    return;
  if (!isObject(pkg))
    throw new Error("package.json is not a JSON object.");
  const steps = pkg["cmod"];
  if (steps === undefined)
    return;
  if (!isObject(steps))
    throw new Error('package.json has a "cmod" key that is not an object. Write "cmod": { "install": "./setup/install.sh", "uninstall": "./setup/uninstall.sh" }.');
  const program = steps["program"];
  if (program !== undefined && (typeof program !== "string" || !pluginName.test(program)))
    throw new Error(`package.json "cmod.program" must be the program's command, such as "hello".`);
  const approve = steps["approve"];
  if (approve !== undefined && approve !== true)
    throw new Error(`package.json "cmod.approve" is ${JSON.stringify(approve)}. Write "approve": true, or leave it out.`);
  const permissions = readPermissions(steps);
  return {
    ...readCommand(steps, "install"),
    ...readCommand(steps, "uninstall"),
    ...program === undefined ? {} : { program },
    ...readHotkeys(steps["hotkeys"]),
    ...approve === true || permissions.includes("approve") ? { approve: true } : {},
    ...permissions.length === 0 ? {} : { permissions }
  };
}
function readPermissions(steps) {
  const declared = steps["permissions"];
  if (declared === undefined)
    return [];
  const at = 'package.json "cmod.permissions"';
  if (!isObject(declared))
    throw new Error(`${at} must be an object, such as { "network": ["api.github.com"], "prompt": true }.`);
  const items = [];
  for (const [name, value] of Object.entries(declared)) {
    if (!permissionNames.includes(name))
      throw new Error(`${at} names "${name}", which is not a permission. Use ${listed(permissionNames.map((each) => `"${each}"`))}.`);
    if (flagPermissions.includes(name)) {
      if (value !== true)
        throw new Error(`${at} sets "${name}" to ${JSON.stringify(value)}. Write "${name}": true, or leave it out.`);
      items.push(name);
      continue;
    }
    if (name === "run" && value === "*") {
      items.push("run:*");
      continue;
    }
    const example = { network: '["api.github.com"]', run: '["gh"], or "*" for any program', files: '["~/.zshrc"]', config: '["cleanupPeriodDays"]' }[name];
    if (!Array.isArray(value) || value.length === 0 || !value.every((each) => typeof each === "string"))
      throw new Error(`${at} sets "${name}" to ${JSON.stringify(value)}. Write a list, such as "${name}": ${example}.`);
    for (const each of value) {
      const isPath = /^(~\/|\/)/.test(each) && !each.split("/").includes("..");
      const isValid = { network: hostName.test(each) || isPath, run: programName.test(each), files: isPath, config: settingPath.test(each) }[name];
      if (isValid !== true)
        throw new Error(`${at} lists "${each}" under "${name}". Write ${listItemHint[name]}.`);
      items.push(`${name}:${each}`);
    }
  }
  return items;
}
var installFix = "Install it in Plugins.";
var secretFix = "Set it in /config, where Claude Code keeps it in your keychain.";
var pendingStepsMethod = "cmod:pendingSteps";
var finishStepsMethod = "cmod:finishSteps";
function marketplaceOf(root, name) {
  const installed = /\/cache\/([^/]+)\/([^/]+)\/[^/]+\/?$/.exec(root);
  return installed?.[2] === name ? installed[1] : undefined;
}
function pluginsChangedPath(store) {
  return `${store}/plugins-changed`;
}
function parsePluginsChanged(text) {
  const [command = "", ...lines] = text.split(`
`);
  const linked = new Map;
  for (const line of lines) {
    const mark = /^(\d+) (.+)$/.exec(line);
    if (mark?.[1] !== undefined && mark[2] !== undefined)
      linked.set(mark[2], Number(mark[1]));
  }
  return { command, linked };
}
function storeChangedPath(store) {
  return `${store}/store-changed`;
}
function buildFailuresPath(store) {
  return `${store}/build-failures.json`;
}
function linksPath(store) {
  return `${store}/links.json`;
}
function instanceFolder(store, mod) {
  return `${store}/instances/${checkedName(mod)}`;
}
function instancePath(store, mod, executable, session) {
  return `${instanceFolder(store, mod)}/${executable}${session === undefined ? "" : `@${checkedName(session)}`}.json`;
}
function developmentPath(store, session) {
  return `${store}/development/${checkedName(session)}.json`;
}
function developmentProgramPath(store, session, program) {
  return `${store}/development/${checkedName(session)}/programs/${checkedName(program)}`;
}
function serveSocketPath(store) {
  return `${store}/serve.sock`;
}
var processTypes = ["Interactive", "Background"];
var interfaceName = /^[a-z0-9][\w.-]*\/[A-Z]\w*$/;
function serviceFolder(store, mod) {
  return `${store}/services/${checkedName(mod)}`;
}
function parseLinks(value, path) {
  if (value === undefined)
    return { marketplaces: {}, turnedOff: {} };
  const isLinks = isObject(value) && isObject(value["marketplaces"]) && isObject(value["turnedOff"]) && Object.values(value["marketplaces"]).every((folder) => typeof folder === "string") && Object.values(value["turnedOff"]).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string"));
  if (!isLinks)
    throw new Error(`${path} is not a map of the marketplaces cmod link added and the plugins it turned off. Delete it, then run cmod link again for each linked checkout.`);
  return value;
}
function linkedMarketplacesOf(knownMarketplaces, links) {
  return Object.entries(links.marketplaces).filter(([name, folder]) => {
    const known = isObject(knownMarketplaces) ? knownMarketplaces[name] : undefined;
    return isObject(known) && isObject(known["source"]) && known["source"]["source"] === "directory" && known["source"]["path"] === folder;
  });
}
async function linkedCheckoutsOf(read, knownMarketplaces, links) {
  const checkouts = [];
  for (const [marketplace, folder] of linkedMarketplacesOf(knownMarketplaces, links)) {
    const path = `${folder}/.claude-plugin/marketplace.json`;
    const text = await read(path);
    const manifest = text === undefined ? undefined : parsedJson(text, path);
    const plugins = isObject(manifest) && Array.isArray(manifest["plugins"]) ? manifest["plugins"] : [];
    for (const plugin of plugins)
      if (isObject(plugin) && typeof plugin["name"] === "string" && typeof plugin["source"] === "string")
        checkouts.push({ name: plugin["name"], marketplace, folder: `${folder}/${plugin["source"].replace(/^\.\//, "")}` });
  }
  return checkouts;
}
function parsedJson(text, path) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${messageOf(error)}`);
  }
}
function hasLinkedMods(knownMarketplaces, links) {
  return linkedMarketplacesOf(knownMarketplaces, links).length > 0;
}
function widgetsPath(store) {
  return `${store}/widgets.json`;
}
function preferencesPath(store) {
  return `${store}/preferences.json`;
}
function devicePath(store) {
  return `${store}/device.json`;
}
var preferenceKeys = ["showsInstalledModErrors", "servesWebUi", "servesTailnet", "servesApi", "runsAgentsAsSessions", "roundsBarEnds"];
function parsePreferences(value, path) {
  if (value !== undefined && (!isObject(value) || preferenceKeys.some((key) => value[key] !== undefined && typeof value[key] !== "boolean")))
    throw new Error(`${path} is not a map of cmod's preferences to true or false. Delete it, and cmod uses its defaults.`);
  const saved = isObject(value) ? value : {};
  return { showsInstalledModErrors: saved["showsInstalledModErrors"] === true, servesWebUi: saved["servesWebUi"] === true, servesTailnet: saved["servesTailnet"] !== false, servesApi: saved["servesApi"] === true, runsAgentsAsSessions: saved["runsAgentsAsSessions"] === true, roundsBarEnds: saved["roundsBarEnds"] === true };
}
function tailnetFolder(store, mod) {
  return `${store}/tailnet/${checkedName(mod)}`;
}
function parseTailnetRecord(value, path) {
  if (value === undefined)
    return;
  const isRecord = isObject(value) && (value["port"] === null || Number.isInteger(value["port"])) && (value["url"] === null || typeof value["url"] === "string") && (value["reason"] === null || typeof value["reason"] === "string");
  if (!isRecord)
    throw new Error(`${path} is not the tailnet address cmod keeps for a web app. Delete it, and the web app's next start writes it again.`);
  return { port: value["port"], url: value["url"], reason: value["reason"] };
}
var nerdFontTerminals = ["herdr", "ghostty", "WezTerm"];
function isNerdFontTerminal({ program, ...set }) {
  return nerdFontTerminals.includes(program ?? "") || Object.values(set).some((value) => (value ?? "") !== "");
}
function browserCommand(env, href) {
  if (env.browser === "true")
    return;
  if (env.browser)
    return ["sh", "-c", '"$0" "$1" >/dev/null 2>&1 &', env.browser, href];
  if (env.sshConnection)
    return;
  if (env.os === "darwin")
    return ["open", href];
  return env.display || env.waylandDisplay ? ["xdg-open", href] : undefined;
}
var loggedFailures = 100;
var logSettleMs = 60000;
function isLogMidWrite(modifiedAt, now) {
  return now - modifiedAt < logSettleMs;
}
function logFolder(store) {
  return `${dataFolder(store, "cmod")}/log`;
}
function isLogEntry(value) {
  return isObject(value) && ["mod", "id", "message", "details", "at"].every((key) => typeof value[key] === "string");
}
function parseLog(value, path) {
  if (value === undefined)
    return [];
  if (!Array.isArray(value) || !value.every(isLogEntry))
    throw new Error(`${path} is not a list of mod failures. cmod serve sets it aside at its next start.`);
  return value;
}
function logEntriesOf(text) {
  if (text === undefined)
    return [];
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError)
      return [];
    throw error;
  }
  return Array.isArray(value) && value.every(isLogEntry) ? value : [];
}
function newestLog(entries) {
  const newest = new Map;
  for (const entry of entries) {
    const key = `${entry.mod}
${entry.id}`;
    if ((newest.get(key)?.at ?? "") < entry.at)
      newest.set(key, entry);
  }
  return [...newest.values()].toSorted((left, right) => right.at.localeCompare(left.at)).slice(0, loggedFailures);
}
function countedLog(earlier, entry) {
  const isSame = (each) => each.mod === entry.mod && each.id === entry.id;
  const same = earlier.find(isSame);
  return [{ ...entry, count: (same?.count ?? 0) + 1, firstAt: same?.firstAt ?? same?.at ?? entry.at }, ...earlier.filter((each) => !isSame(each))].slice(0, loggedFailures);
}
function versionsLine({ mod, core, cmod, program, claudeCode }) {
  return [mod === undefined ? undefined : `mod ${mod}`, core === undefined ? undefined : `@cmodjs/core ${core}`, `cmod ${cmod}`, program === undefined ? undefined : `cmod program ${program}`, `Claude Code ${claudeCode}`].filter((part) => part !== undefined).join(" · ");
}
function logReport(entry) {
  const seen = (entry.count ?? 1) > 1 ? `${entry.count} times${entry.session === undefined ? "" : ` in session ${entry.session}`}, first at ${entry.firstAt ?? entry.at}` : undefined;
  const footer = [entry.versions === undefined ? undefined : versionsLine(entry.versions), seen].filter((line) => line !== undefined).join(`
`);
  return footer === "" ? entry.details : `${entry.details}

${footer}`;
}
function readHotkeys(hotkeys) {
  if (hotkeys === undefined)
    return {};
  const fix = "cmod check writes it from the hotkeys defineMod declares, so run cmod check.";
  if (!isObject(hotkeys) || !Object.values(hotkeys).every((each) => isObject(each) && typeof each["title"] === "string" && (each["default"] === undefined || typeof each["default"] === "string")))
    throw new Error(`package.json "cmod.hotkeys" is not a map of hotkeys to their title and optional default combo. ${fix}`);
  return { hotkeys: checkHotkeys('package.json "cmod"', hotkeys) };
}
var coreVersion = "20.2.0";
var oldestCmodVersion = "20.2.0";
function hotkeyCommand(mod, hotkey) {
  return `${mod}--${hotkey}`;
}
function boundCombos(keybindings) {
  const blocks = isObject(keybindings) && Array.isArray(keybindings["bindings"]) ? keybindings["bindings"] : [];
  const combos = new Map;
  for (const block of blocks) {
    if (!isObject(block) || block["context"] !== "Chat" || !isObject(block["bindings"]))
      continue;
    for (const [combo, action] of Object.entries(block["bindings"]))
      if (typeof action === "string" && action.startsWith("command:"))
        combos.set(action.slice("command:".length), combo);
  }
  return combos;
}
function readCommand(steps, key) {
  const command = steps[key];
  if (command === undefined)
    return {};
  if (typeof command !== "string" || command.trim() === "")
    throw new Error(`package.json "cmod.${key}" must be a command, such as "./setup/${key}.sh".`);
  if (/[\n\t]/.test(command))
    throw new Error(`package.json "cmod.${key}" holds a line break or a tab. Write one command, such as "./setup/${key}.sh".`);
  const atRoot = scriptPaths(command).find((path) => folderOf(path) === ".");
  if (atRoot !== undefined)
    throw new Error(`package.json "cmod.${key}" names ${atRoot}, a script at the plugin root. Move it into a folder, such as ./setup/${key}.sh: cmod runs the steps again whenever anything in a script's folder changes.`);
  return { [key]: command };
}
function scriptPaths(command) {
  const words = command.split(/[\s;&|()<>]+/).map((word) => word.replace(/^['"]|['"]$/g, "")).filter((word) => word.includes("/") && !word.startsWith("-") && !word.startsWith("/") && !word.startsWith("~") && !word.startsWith("$") && !word.includes("=") && !word.split("/").includes(".."));
  return [...new Set(words)];
}
function folderOf(path) {
  return path.slice(0, path.lastIndexOf("/"));
}
async function scriptsSha256(steps, files) {
  const folders = new Set;
  for (const key of ["install", "uninstall"]) {
    const command = steps[key];
    if (command === undefined)
      continue;
    const scriptFolders = [];
    for (const path of scriptPaths(command)) {
      if (await files.read(path) !== undefined)
        scriptFolders.push(folderOf(path));
    }
    if (scriptFolders.length === 0)
      throw new Error(`package.json "cmod.${key}" runs "${command}", which names no script file in the mod, so cmod cannot tell when what it runs changes. Put the commands in a script, such as ./setup/${key}.sh.`);
    for (const folder of scriptFolders)
      folders.add(folder);
  }
  let text = [
    steps.install ?? "",
    steps.uninstall ?? "",
    steps.program ?? "",
    ...steps.hotkeys === undefined ? [] : [JSON.stringify(Object.entries(steps.hotkeys).sort())],
    ...steps.permissions === undefined ? [] : [JSON.stringify([...steps.permissions].sort())]
  ].join("\x00");
  for (const folder of [...folders].sort()) {
    for (const name of (await files.list(folder)).sort()) {
      const path = `${folder}/${name}`;
      const content = await files.read(path);
      if (content === undefined)
        throw new Error(`${path} links to a folder or to nothing, so cmod cannot tell when it changes. Point the link at a file, or delete it.`);
      text += `\x00${path}\x00${content}`;
    }
  }
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(new TextEncoder().encode(text)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function parseEvent(line) {
  const progress = /^progress (\d+) (\d+)(?: (.*))?$/.exec(line);
  if (progress !== null)
    return { type: "progress", done: Number(progress[1]), total: Number(progress[2]), label: progress[3] ?? "" };
  const consent = /^needs-consent (\S+)\t([^\t]*)\t([^\t]*)(?:\t(.*))?$/.exec(line);
  if (consent !== null) {
    const [hotkeys = "", ...permissions] = (consent[4] ?? "").split("\t");
    return { type: "needs-consent", sha256: consent[1], install: consent[2], uninstall: consent[3], hotkeys, permissions: permissions.filter((item) => item !== "") };
  }
  const done = /^done (\S+)(?: (\S+))?$/.exec(line);
  if (done !== null)
    return { type: "done", name: done[1], ...done[2] === undefined ? {} : { version: done[2] } };
  const missing = /^missing (\S+)$/.exec(line);
  if (missing !== null)
    return { type: "missing", name: missing[1] };
  const failed = /^failed (-?\d+)(?:\t(.*))?$/.exec(line);
  if (failed !== null)
    return { type: "failed", code: Number(failed[1]), message: failed[2] ?? "" };
  const retries = /^retries (changed|later)$/.exec(line);
  if (retries !== null)
    return { type: "retries", when: retries[1] };
  return { type: "log", text: line.replace(/^log /, "") };
}
function isAtLeast(version, minimum) {
  const parts = version.split(".").map(Number);
  const least = minimum.split(".").map(Number);
  for (let index = 0;index < Math.max(parts.length, least.length); index += 1) {
    const difference = (parts[index] ?? 0) - (least[index] ?? 0);
    if (difference !== 0)
      return difference > 0;
  }
  return true;
}
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var claudeCodeHarness = HarnessId.parse("claude-code");
function releaseOf(value) {
  if (!isObject(value))
    throw new Error("release takes { idleAfterMs, holdWhileShownMs, maxBackgroundHoldMs }.");
  const unknown = Object.keys(value).filter((key) => !["idleAfterMs", "holdWhileShownMs", "maxBackgroundHoldMs"].includes(key));
  if (unknown.length > 0)
    throw new Error(`release takes idleAfterMs, holdWhileShownMs, and maxBackgroundHoldMs, not ${unknown.join(", ")}.`);
  const { idleAfterMs, holdWhileShownMs, maxBackgroundHoldMs } = value;
  const isMs = (given) => typeof given === "number" && Number.isFinite(given) && given >= 0;
  if (idleAfterMs !== undefined && idleAfterMs !== "never" && !isMs(idleAfterMs))
    throw new Error("release.idleAfterMs takes milliseconds, or 'never'.");
  if (holdWhileShownMs !== undefined && holdWhileShownMs !== false && !isMs(holdWhileShownMs))
    throw new Error("release.holdWhileShownMs takes milliseconds, or false.");
  if (maxBackgroundHoldMs !== undefined && !isMs(maxBackgroundHoldMs))
    throw new Error("release.maxBackgroundHoldMs takes milliseconds.");
  return value;
}
var metadataTag = "cmod_session_metadata";
var modNamePattern = /^[a-z][a-z0-9-]*$/;
var metadataLimit = 262144;
var mailTag = "cmod-message";
var mailLinePattern = /^Message \d+(?: from .+)?$/m;
var settingCommands = { title: "rename", color: "color" };
var startSettings = ["model", "effort"];
function updateOf(input) {
  if (!isObject(input))
    throw new Error("update takes { title, color, metadata, release }.");
  const named = [...Object.keys(settingCommands), "metadata", "release"];
  const unknown = Object.keys(input).filter((key) => !named.includes(key));
  const atStart = unknown.filter((key) => startSettings.includes(key));
  if (atStart.length > 0)
    throw new Error(`update takes no ${atStart.join(" or ")}: Claude Code's /model and /effort change the person's default for every new session, so a session takes its ${atStart.join(" and ")} when it starts or forks.`);
  if (unknown.length > 0)
    throw new Error(`update takes title, color, metadata, and release, not ${unknown.join(", ")}.`);
  if (input["release"] !== undefined && input["release"] !== null)
    releaseOf(input["release"]);
  for (const key of Object.keys(settingCommands)) {
    const value = input[key];
    if (value !== undefined && (typeof value !== "string" || value.trim() === ""))
      throw new Error(`update takes ${key} as text.`);
  }
  if (Object.values(input).every((value) => value === undefined))
    throw new Error("update needs a change: title, color, metadata, or release.");
  return input;
}
var cmodPluginName = "cmod";
function withMetadataEntry(metadata, name, value) {
  if (!modNamePattern.test(name))
    throw new Error(`"${name}" is not a mod name: use lowercase letters, digits, and "-", starting with a letter.`);
  if (value === undefined)
    throw new Error(`the metadata of ${name} takes a JSON value, or null to remove it.`);
  const others = Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== name));
  const changed = value === null ? others : { ...others, [name]: JSON.parse(JSON.stringify(value)) };
  const bytes = new TextEncoder().encode(JSON.stringify(changed)).length;
  if (bytes > metadataLimit)
    throw new Error(`a session's metadata holds at most ${metadataLimit} bytes of JSON, and this change makes it ${bytes} bytes.`);
  return changed;
}
function sessionMetadataText(metadata) {
  return `<${metadataTag}>${JSON.stringify(metadata)}</${metadataTag}>`;
}
function sessionMetadataOf(text) {
  const found = new RegExp(`<${metadataTag}>([\\s\\S]*)</${metadataTag}>`).exec(text)?.[1];
  if (found === undefined)
    return;
  try {
    return sessionMetadataFrom(JSON.parse(found));
  } catch (error) {
    if (error instanceof SyntaxError)
      return;
    throw error;
  }
}
function sessionMetadataFrom(value) {
  if (!isObject(value) || !HarnessId.is(value["harness"]) || typeof value["isHeadless"] !== "boolean")
    return;
  const metadata = isObject(value["metadata"]) ? value["metadata"] : {};
  return { harness: value["harness"], ...SessionId.is(value["parent"]) ? { parent: value["parent"] } : {}, ...SessionId.is(value["forkedFrom"]) ? { forkedFrom: value["forkedFrom"] } : {}, isHeadless: value["isHeadless"], metadata, ...isObject(value["settings"]) ? { settings: value["settings"] } : {} };
}
function isTextList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

// node_modules/@cmodjs/core/options.js
var option = {
  text: (field) => ({ ...field, type: "text" }),
  secret: (field) => ({ ...field, type: "secret" }),
  number: (field) => ({ ...field, type: "number" }),
  toggle: (field) => ({ ...field, type: "toggle", default: field.default ?? false }),
  choice: (choices, field) => ({ ...field, type: "choice", choices }),
  folder: (field) => ({ ...field, type: "folder" }),
  file: (field) => ({ ...field, type: "file" }),
  list: (field) => ({ ...field, type: "list" })
};
var optionKey = /^[A-Za-z_]\w*$/;
function checkOptions(name, options) {
  for (const [key, declared] of Object.entries(options)) {
    const at = `${name}: options.${key}`;
    if (!optionKey.test(key))
      throw new Error(`${at} is not an option name. Use letters, digits, and _, starting with a letter, as Claude Code passes each option on as CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}.`);
    if (declared.title.trim() === "")
      throw new Error(`${at} needs a title, the label /config shows.`);
    if (declared.type === "choice" && (declared.choices ?? []).length === 0)
      throw new Error(`${at} is a choice with no choices. Give option.choice(['a', 'b'], { ... }).`);
    if (declared.type === "choice" && declared.default !== undefined && !(declared.choices ?? []).includes(declared.default))
      throw new Error(`${at} defaults to ${String(declared.default)}, which is not one of its choices: ${(declared.choices ?? []).join(", ")}.`);
  }
  return options;
}
function projectOptionsOf(name, declared, text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (error) {
    return { values: {}, ignored: [`is not JSON (${messageOf(error)}). Fix the file; ${name} uses its other options until then.`] };
  }
  if (!isObject(file))
    return { values: {}, ignored: ['is not a JSON object. Write one, such as { "branch": "main" }.'] };
  const values = {};
  const ignored = [];
  for (const [key, value] of Object.entries(file)) {
    const option = declared[key];
    if (option === undefined)
      ignored.push(`sets ${key}, which ${name} does not declare. ${Object.keys(declared).length === 0 ? "Remove it." : `Remove it, or use one of: ${Object.keys(declared).join(", ")}.`}`);
    else if (option.type === "secret")
      ignored.push(`sets ${key}, a secret, and a project file is committed for everyone to read. Remove it. ${secretFix}`);
    else {
      const misfit = fitsOption(option, value);
      if (misfit === undefined)
        values[key] = value;
      else
        ignored.push(`sets ${key} to ${JSON.stringify(value)}, and ${option.title} ${misfit}.`);
    }
  }
  return { values, ignored };
}
function isUnset(value) {
  return value === undefined || value === "" || Array.isArray(value) && value.length === 0;
}
function fitsOption(declared, value) {
  const type = declared.type;
  if (type === "toggle")
    return typeof value === "boolean" ? undefined : "takes true or false";
  if (type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value))
      return "takes a number";
    if (declared.min !== undefined && value < declared.min)
      return `takes ${declared.min} or more`;
    if (declared.max !== undefined && value > declared.max)
      return `takes ${declared.max} or less`;
    return;
  }
  if (type === "list")
    return Array.isArray(value) && value.every((item) => typeof item === "string") ? undefined : "takes a list of text";
  if (typeof value !== "string")
    return "takes text";
  if (type === "choice" && !(declared.choices ?? []).includes(value))
    return `takes one of: ${(declared.choices ?? []).join(", ")}`;
  return;
}

// node_modules/@cmodjs/core/runtime/bound.js
var current;
var chains;
function bind(imports) {
  current = imports;
  chains?.enter(imports);
}
function bound() {
  const imports = chains?.get() ?? current;
  if (imports === undefined)
    throw new Error("A mod's imports work once its setup runs. Call them from setup or from a hook, never at the top of a module.");
  return imports;
}

// node_modules/@cmodjs/core/session/subagent.js
var Subagent = "task";
var SubagentStart = "taskStart";
var SubagentEnd = "taskEnd";

// node_modules/@cmodjs/core/session/context/turn/message/sender.js
var Person = "person";
var Mod = "mod";
var Schedule = "schedule";
var Channel = "channel";
var Sdk = "sdk";
var Engine = "engine";
var personOrigins = ["human", "composer", "bridge", "slack-ping"];
var sessionOrigins = ["peer", "peer-send-message", "coordinator", "projects-relay", "observer", "observer-activity"];
function senderOf(origin, isInTask) {
  const fields = isObject(origin) ? origin : {};
  const kind = typeof fields["kind"] === "string" ? fields["kind"] : undefined;
  if (kind === undefined)
    return { type: isInTask ? Subagent : Person };
  if (personOrigins.includes(kind))
    return { type: Person };
  if (sessionOrigins.includes(kind))
    return { type: "session" };
  if (kind === "auto-continuation")
    return { type: Engine };
  if (kind === "plugin" && typeof fields["name"] === "string")
    return { type: Mod, name: fields["name"], ...fields["asUser"] === true ? { as: Person } : {} };
  if (kind === "scheduled-trigger")
    return { type: Schedule };
  if (kind === "channel" && typeof fields["server"] === "string")
    return { type: Channel, name: fields["server"] };
  if (kind === "sdk")
    return { type: Sdk };
  if (kind === "task-notification")
    return { type: Subagent };
  return { type: isInTask ? Subagent : Person };
}

// node_modules/@cmodjs/core/ui/areas.js
var AbovePrompt = "abovePrompt";
var BelowPrompt = "belowPrompt";
var Working = "working";
var TurnEnd = "turnEnd";
var Dashboard = "dashboard";
var areas = [AbovePrompt, BelowPrompt, Working, TurnEnd, Dashboard];

// node_modules/@cmodjs/core/ui/styles.js
var ToolGroup = "toolGroup";
var ToolProgress = "toolProgress";
var CommandOutput = "commandOutput";
var AskUserQuestion = "askUserQuestion";
var components = {
  prompt: "UserMessage",
  reply: "AssistantMessage",
  toolCall: "ToolUse",
  toolResult: "ToolResult",
  notice: "InfoNotice",
  [ToolGroup]: "ToolGroup",
  [ToolProgress]: "ToolProgress",
  [CommandOutput]: "CommandOutput",
  [AskUserQuestion]: "AskUserQuestion",
  [Working]: "Spinner",
  [TurnEnd]: "TurnDuration"
};
var modComponents = ["AbovePrompt", "Pane", ...new Set(Object.values(components))];
function componentOf(kind) {
  return typeof kind === "string" && Object.hasOwn(components, kind) ? components[kind] : undefined;
}
function nameOf(kind) {
  return typeof kind === "string" ? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}` : kind.name;
}
// node_modules/@cmodjs/core/session/session.js
var Session = "session";
var UsageChange = "usageChange";
var Mail = "mail";
var Offer = "offer";
var sessionEvents = {
  Message: "message",
  Prompt: "prompt",
  Note: "note",
  Reply: "reply",
  ToolCall: "toolCall",
  ToolResult: "toolResult",
  Skill: "skill",
  InstructionFile: "instructionFile",
  AttachedFile: "attachedFile",
  Notice: "notice",
  ContextStart: "contextStart",
  ContextEnd: "contextEnd",
  TurnStart: "turnStart",
  TurnEnd: "turnEnd",
  SubagentStart: "taskStart",
  SubagentEnd: "taskEnd",
  UsageChange: "usageChange",
  Mail: "mail",
  Offer: "offer"
};
var beforeEvents = ["Prompt", "Note", "Skill", "InstructionFile", "AttachedFile", "Reply", "ToolCall", "ToolResult", "Notice", "SubagentStart", "TurnEnd", "ContextEnd", "Mail", "Offer"];
var processEvents = {
  ProjectSetup: { on: "Setup", before: "Setup" },
  SessionStart: { on: "SessionStart", before: "SessionStart" },
  SessionEnd: { on: "SessionEnd" },
  ModelChange: { on: "PostModelSwitch", before: "PreModelSwitch" },
  CwdChange: { on: "CwdChanged" },
  DirectoryAdd: { on: "DirectoryAdded" },
  WorktreeCreate: { on: "WorktreeCreate", before: "WorktreeCreate" },
  WorktreeRemove: { on: "WorktreeRemove" },
  Notification: { on: "Notification" },
  Elicitation: { on: "Elicitation", before: "Elicitation" },
  ElicitationResponse: { on: "ElicitationResult", before: "ElicitationResult" },
  PermissionCheck: { on: "tool.check", before: "tool.check" },
  PermissionRequest: { on: "PermissionRequest", before: "PermissionRequest" },
  PermissionDenial: { on: "PermissionDenied", before: "PermissionDenied" },
  ToolBatch: { on: "PostToolBatch", before: "PostToolBatch" },
  TodoCreate: { on: "TaskCreated", before: "TaskCreated" },
  TodoComplete: { on: "TaskCompleted", before: "TaskCompleted" },
  ReplyDisplay: { on: "MessageDisplay", before: "MessageDisplay" }
};
// node_modules/@cmodjs/core/session/context/turn/message/prompt.js
var Prompt = "prompt";
// node_modules/@cmodjs/core/session/context/turn/message/command.js
var Command = "command";
// node_modules/@cmodjs/core/session/context/turn/message/note.js
var Note = "note";
var modNoteBlock = new RegExp(`<(${pluginName.source.slice(1, -1)})_mod>\\n([\\s\\S]*?)\\n</\\1_mod>`, "g");
function modNote(mod, text) {
  return `<${mod}_mod>
${text}
</${mod}_mod>`;
}
function modNotesIn(text) {
  return [...text.matchAll(modNoteBlock)].map((match) => ({ mod: match[1], text: match[2] }));
}
function untagged(text) {
  const notes = modNotesIn(text);
  return notes.length === 0 ? text : notes.map((note) => note.text).join(`

`);
}
// node_modules/@cmodjs/core/session/context/turn/message/reply.js
var Reply = "reply";
// node_modules/@cmodjs/core/session/context/turn/message/tool-call.js
var ToolCall = "toolCall";
// node_modules/@cmodjs/core/session/context/turn/message/tool-result.js
var ToolResult = "toolResult";
// node_modules/@cmodjs/core/session/context/turn/message/skill.js
var Skill = "skill";
// node_modules/@cmodjs/core/session/context/turn/message/instruction-file.js
var InstructionFile = "instructionFile";
function isRulePath(path) {
  return /(^|\/)\.claude[^/]*\/rules\//.test(path);
}
// node_modules/@cmodjs/core/session/context/turn/message/attached-file.js
var AttachedFile = "attachedFile";
var attachmentTypes = {
  file: "contents",
  compact_file_reference: "reference",
  edited_text_file: "change"
};
function attachmentTypeOf(name) {
  return name !== undefined && Object.hasOwn(attachmentTypes, name) ? attachmentTypes[name] : undefined;
}
var readPath = /^Called the Read tool with the following input: \{.*?"file_path":\s*("(?:[^"\\]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*")/m;
var noted = /^Note: (.+?) (?:was read before the last conversation was summarized|changed on disk since you last read it)/m;
function attachedPathOf(text) {
  const read = readPath.exec(text)?.[1];
  return read === undefined ? noted.exec(text)?.[1] ?? "" : JSON.parse(read);
}
// node_modules/@cmodjs/core/session/context/turn/message/notice.js
var Notice = "notice";
// node_modules/@cmodjs/core/runtime/deadline.js
var longestMs = 600000;
var callDeadline = { ms: 30000 };
var listenerMs = 1e4;
var hookMs = 1e4;

class PassedTimeout extends Error {
}
var timers = globalThis;
function listenerOf(name, method, args) {
  const hasMatcher = typeof args[1] === "function";
  const listener = hasMatcher ? args[1] : args[0];
  const options = (hasMatcher ? args[2] : args[1]) ?? {};
  if (typeof listener !== "function")
    throw new Error(`${name}: ${method} takes a listener, or a matcher and then a listener.`);
  const { timeoutMs, onFailure } = options;
  if (timeoutMs !== undefined && (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > longestMs))
    throw new Error(`${name}: ${method}'s timeoutMs is ${String(timeoutMs)}. Give a whole number of milliseconds above 0 and at most ${longestMs}.`);
  if (onFailure !== undefined && onFailure !== "pass" && onFailure !== "refuse")
    throw new Error(`${name}: ${method}'s onFailure is ${String(onFailure)}. Give 'pass' or 'refuse'.`);
  return { matcher: hasMatcher ? args[0] : undefined, listener, options };
}
async function withinTime(clock, method, { timeoutMs = listenerMs }, cancel, run) {
  const controller = new AbortController;
  const deadline = await clock.now() + timeoutMs;
  cancel.throwIfAborted();
  let timer;
  let cancelled = () => {
    return;
  };
  const passed = new Promise((_resolve, reject) => {
    timer = timers.setTimeout(() => {
      controller.abort();
      reject(new PassedTimeout(`${method} passed its ${timeoutMs / 1000} s timeout`));
    }, timeoutMs);
    cancelled = () => reject(cancel.reason);
    cancel.addEventListener("abort", cancelled, { once: true });
  });
  try {
    return await Promise.race([Promise.resolve().then(() => run({ deadline, signal: AbortSignal.any([controller.signal, cancel]) })), passed]);
  } finally {
    timers.clearTimeout(timer);
    cancel.removeEventListener("abort", cancelled);
  }
}
var abortGraceMs = 1000;
function settledAfterAbort(work, signal) {
  if (signal === undefined)
    return work;
  return new Promise((resolve, reject) => {
    let timer;
    const giveUp = () => void (timer = timers.setTimeout(() => reject(signal.reason), abortGraceMs));
    if (signal.aborted)
      giveUp();
    else
      signal.addEventListener("abort", giveUp, { once: true });
    work.then(resolve, reject).finally(() => {
      timers.clearTimeout(timer);
      signal.removeEventListener("abort", giveUp);
    });
  });
}
function beforeDeadline(clock, { ms, job }, call, run) {
  const passed = new AbortController;
  return new Promise((resolve, reject) => {
    const deadline = job === undefined ? `its ${ms / 1000} s deadline` : `the ${ms / 1000} s deadline of ${job}`;
    const timer = clock.after(ms, () => {
      const error = new Error(`${call} passed ${deadline}`);
      reject(error);
      passed.abort(error);
    });
    run(passed.signal).then((value) => {
      timer.cancel();
      resolve(value);
    }, (error) => {
      timer.cancel();
      reject(error);
    });
  });
}
// node_modules/@cmodjs/core/runtime/dependencies.js
var loadedMethod = "cmod:isLoaded";
async function answerCall(name, api, e) {
  const method = Object.hasOwn(api, e.method) ? api[e.method] : undefined;
  if (method === undefined)
    return { deny: noMethod(name, e.method) };
  try {
    return { value: await method(e.input) };
  } catch (error) {
    return { deny: `${name}: ${messageOf(error)}` };
  }
}
function dependencyCalls(claude, within) {
  const methodsOf = (to) => new Proxy({}, { get: (_methods, method) => typeof method === "string" && method !== "then" ? (input) => within(`mod.dependencies.${to}.${method}`, claude.cmod.call({ to, method, input })) : undefined });
  return new Proxy({}, { get: (_dependencies, to) => typeof to === "string" && to !== "then" ? methodsOf(to) : undefined });
}
function withBareRefusals(claude) {
  const prefix = `${claude.plugin.name}: $.cmod.call: `;
  const call = (input) => claude.cmod.call(input).catch((error) => {
    const message = messageOf(error);
    throw message.startsWith(prefix) ? new Error(message.slice(prefix.length), { cause: error }) : error;
  });
  return { ...claude, cmod: { call } };
}
function answeringOwnCalls(claude, router) {
  const name = claude.plugin.name;
  const call = async (input) => {
    if (input.to !== name)
      return claude.cmod.call(input);
    const answer = await router.dispatch("cmod.call", { ...input, caller: name }, async () => ({ deny: noMethod(name, input.method) }));
    if (answer.deny !== undefined)
      throw new Error(answer.deny);
    return answer.value;
  };
  return { ...claude, cmod: { call } };
}
function noMethod(name, method) {
  return `${name} has no method ${method}.`;
}
function isNoMethod(name, method, error) {
  return messageOf(error).endsWith(noMethod(name, method));
}
function notInstalled(name) {
  return `${name} is not installed. ${installFix}`;
}
function isNotInstalled(name, error) {
  return messageOf(error).endsWith(notInstalled(name));
}
function stillInstalling(name) {
  return `${name} is installing. Try again when it's ready.`;
}
function isStillInstalling(name, error) {
  return messageOf(error).endsWith(stillInstalling(name));
}
function didNotAnswer(name) {
  return `${name} did not answer in time, so Claude Code went on without it.`;
}
var overranHook = `it ran past the ${hookMs / 1000} s Claude Code gives a hook`;
function isUnanswered(error) {
  const refusals = [stillInstalling(""), didNotAnswer(""), `: ${overranHook}`];
  for (let cause = error;cause !== undefined; cause = cause instanceof Error ? cause.cause : undefined) {
    const message = messageOf(cause);
    if (refusals.some((refusal) => message.endsWith(refusal)))
      return true;
  }
  return false;
}

// node_modules/@cmodjs/core/mod.js
var sessions = {
  get current() {
    return bound().sessions.current;
  },
  list: (options) => bound().sessions.list(options),
  harnesses: () => bound().sessions.harnesses(),
  start: (start) => bound().sessions.start(start),
  get: (id) => bound().sessions.get(id),
  search: (text, matcher, options) => bound().sessions.search(text, matcher, options)
};
var settings = {
  user: { read: () => bound().settings.user.read(), update: (values) => bound().settings.user.update(values) },
  project: { read: () => bound().settings.project.read(), update: (values) => bound().settings.project.update(values) },
  local: { read: () => bound().settings.local.read(), update: (values) => bound().settings.local.update(values) },
  beforeChange: (matcherOrListener, listener) => bound().settings.beforeChange(matcherOrListener, listener),
  onChange: (matcherOrListener, listener) => bound().settings.onChange(matcherOrListener, listener)
};
var fs = {
  read: (path) => bound().fs.read(path),
  write: (path, text) => bound().fs.write(path, text),
  exists: (path) => bound().fs.exists(path),
  find: (glob) => bound().fs.find(glob),
  list: (path) => bound().fs.list(path),
  stat: (path, options) => bound().fs.stat(path, options),
  onChange: (matcher, listener) => bound().fs.onChange(matcher, listener)
};
var process = {
  run: (argv, options) => bound().process.run(argv, options),
  spawn: (argv, options) => bound().process.spawn(argv, options)
};
var device = {
  read: () => bound().device.read()
};
var clipboard = {
  write: (text) => bound().clipboard.write(text)
};
function defineMod(definition) {
  if (definition.name.trim() === "")
    throw new Error("defineMod: the mod needs a name, such as the name in .claude-plugin/plugin.json.");
  if (definition.options !== undefined)
    checkOptions(definition.name, definition.options);
  if (definition.hotkeys !== undefined)
    checkHotkeys(definition.name, definition.hotkeys);
  if (definition.installer !== undefined)
    checkSteps(definition.name, definition.installer);
  return definition;
}

// node_modules/@cmodjs/core/session/context/turn/message/message.js
var Message = "message";
var pluginNote = "plugin_note";
var queuedCommand = "queued_command";
var skillPrefix = "Base directory for this skill:";
var interruption = /^\[Request interrupted by user( for tool use)?\]$/;
var memoryPath = /^Contents of (.+?)(?: \([^)\n]*\))?:\r?$/m;
function instructionPathOf(text) {
  return memoryPath.exec(text)?.[1] ?? "";
}
function rowOfAppend(append, at, cwd) {
  const { message, origin } = append;
  const text = textOf(message.content);
  const path = message.type === "attachment" ? (attachmentTypeOf(message.name) !== undefined ? attachedPathOf(text) : instructionPathOf(text)) || undefined : undefined;
  const model = isObject(origin) && origin["kind"] === "model" && typeof origin["model"] === "string" ? origin["model"] : undefined;
  return {
    id: MessageId.parse(append.uuid),
    at,
    type: message.type,
    ...message.name === undefined ? {} : { name: message.name },
    isMeta: message.isMeta === true,
    isSummary: append.door === "compaction",
    content: message.content,
    origin,
    cwd,
    ...path === undefined ? {} : { path },
    ...model === undefined ? {} : { model }
  };
}
var noFiles = { read: [], changed: [] };
function messagesOf(row, isInTask) {
  const found = unplacedOf(row, isInTask);
  return found.length === 1 ? found : found.map((message, index) => ({ ...message, id: MessageId.parse(`${row.id}:${index}`) }));
}
function unplacedOf(row, isInTask) {
  const base = { id: row.id, at: row.at };
  const text = textOf(row.content).trim();
  const notesFrom = (each) => each.map((note) => ({ ...base, type: Note, text: note.text, from: { type: Mod, name: note.mod } }));
  if (row.type === "system" && row.name === "local_command")
    return commandsOf(base, text);
  if (row.type === "system")
    return row.name === "turn_duration" || row.name === "compact_boundary" || text === "" || sessionMetadataOf(text) !== undefined ? [] : [{ ...base, type: Notice, text }];
  if (row.type === "attachment" && row.name === "hook_additional_context") {
    return row.content.flatMap((entry) => {
      const added = typeof entry === "string" ? entry : textOf([entry]);
      return added.startsWith(`<${mailTag} `) ? [{ ...base, type: Prompt, text: added, from: { type: Mod, name: cmodPluginName }, images: [] }] : notesFrom(modNotesIn(added));
    });
  }
  if (row.type === "attachment" && row.name === pluginNote)
    return text === "" ? [] : appendedOf(row, text, senderOf(row.origin, isInTask));
  if (row.type === "attachment" && row.name === "nested_memory")
    return [{ ...base, type: InstructionFile, path: row.path ?? "", text, isRule: isRulePath(row.path ?? "") }];
  if (row.type === "attachment" && row.name !== queuedCommand) {
    const attachmentType = attachmentTypeOf(row.name);
    return attachmentType === undefined ? [] : [{ ...base, type: AttachedFile, path: row.path ?? "", attachmentType, text }];
  }
  if (isModNotesRow(row))
    return notesFrom(modNotesIn(text));
  if (row.type === "assistant") {
    return row.content.filter(isObject).flatMap((block) => {
      if (block["type"] === "text" && typeof block["text"] === "string" && block["text"].trim() !== "")
        return [{ ...base, type: Reply, text: block["text"].trim() }];
      if (block["type"] !== "tool_use" || typeof block["id"] !== "string" || typeof block["name"] !== "string")
        return [];
      return [{ ...base, type: ToolCall, callId: block["id"], name: block["name"], input: isObject(block["input"]) ? block["input"] : {}, cwd: row.cwd ?? "", files: noFiles }];
    });
  }
  if (row.isSummary)
    return [];
  const results = row.content.filter(isToolResultBlock);
  if (results.length > 0)
    return results.map((block) => ({ ...base, type: ToolResult, callId: block["tool_use_id"], name: "", input: {}, cwd: row.cwd ?? "", files: noFiles, output: textOf(block["content"]), images: Array.isArray(block["content"]) ? imagesOf(block["content"]) : [], loadedTools: loadedToolsOf(block["content"]), isError: block["is_error"] === true }));
  if (text === "")
    return [];
  if (text.startsWith(skillPrefix))
    return [{ ...base, type: Skill, name: basename(text.slice(skillPrefix.length).split(`
`)[0]?.trim() ?? ""), text }];
  if (text.startsWith("<task-notification")) {
    const result = resultOf(text);
    const task = tagOf(text, "task-id");
    return [{ ...base, type: Note, text: tagOf(text, "summary") ?? text, from: { type: Subagent, ...task === undefined ? {} : { id: task } }, ...result === undefined ? {} : { result } }];
  }
  if (interruption.test(text))
    return [];
  const from = senderOf(row.origin, isInTask);
  if (row.type === "user" && from.type === "session")
    return [{ ...base, type: Prompt, text, from, images: imagesOf(row.content) }];
  if (row.isMeta)
    return appendedOf(row, text, from);
  const local = row.type === "user" && from.type !== Mod ? commandOf(text) : undefined;
  if (local !== undefined && (row.source === "local" || local.name === ""))
    return [{ ...base, type: Command, ...local }];
  const prompt = promptText(text);
  const isPluginCommand = from.type === Mod && tagOf(text, "command-name") !== undefined;
  const isMailLine = from.type === Mod && from.name === cmodPluginName && mailLinePattern.test(text);
  return prompt === undefined || isPluginCommand || isMailLine ? [] : [{ ...base, type: Prompt, text: prompt, from, images: imagesOf(row.content) }];
}
function commandOf(text) {
  const name = tagOf(text, "command-name");
  if (name !== undefined)
    return { name, args: tagOf(text, "command-args") ?? "", output: "" };
  const output = tagOf(text, "local-command-stdout") ?? tagOf(text, "local-command-stderr");
  return output === undefined || output === "" ? undefined : { name: "", args: "", output };
}
function commandsOf(base, text) {
  const command = commandOf(text);
  return command === undefined ? [] : [{ ...base, type: Command, ...command }];
}
function resultOf(text) {
  return /<result>([\s\S]*)<\/result>/.exec(text)?.[1]?.trim();
}
function loadedToolsOf(content) {
  if (!Array.isArray(content))
    return [];
  return content.flatMap((block) => isObject(block) && block["type"] === "tool_reference" && typeof block["tool_name"] === "string" ? [block["tool_name"]] : []);
}
function imagesOf(content) {
  return content.filter(isObject).flatMap((block) => {
    const source = block["type"] === "image" && isObject(block["source"]) ? block["source"] : undefined;
    if (source === undefined)
      return [];
    if (source["type"] === "base64" && typeof source["media_type"] === "string" && typeof source["data"] === "string")
      return [{ mediaType: source["media_type"], data: source["data"] }];
    return typeof source["path"] === "string" ? [{ path: source["path"] }] : [];
  });
}
function appendedOf(row, text, from) {
  const base = { id: row.id, at: row.at };
  if (from.type === Mod && from.name === cmodPluginName && text.startsWith(`<${mailTag} `))
    return [{ ...base, type: Prompt, text, from, images: [] }];
  const notes = modNotesIn(text);
  return notes.length > 0 && text.replace(modNoteBlock, "").trim() === "" ? notes.map((note) => ({ ...base, type: Note, text: note.text, from: { type: Mod, name: note.mod } })) : [{ ...base, type: Note, text, from }];
}
function isModNotesRow(row) {
  const text = textOf(row.content);
  return (row.type === "user" || row.name === queuedCommand) && !row.content.some(isToolResultBlock) && modNotesIn(text).length > 0 && text.replace(modNoteBlock, "").trim() === "";
}
function withNoteTexts(entries, texts) {
  let index = -1;
  const replaced = (text) => text.replace(modNoteBlock, (whole, mod) => {
    index += 1;
    const changed = texts.get(index);
    if (changed === undefined)
      return whole;
    return changed === "" ? "" : modNote(mod, changed);
  });
  return entries.map((entry) => {
    if (typeof entry === "string")
      return replaced(entry);
    return isObject(entry) && entry["type"] === "text" && typeof entry["text"] === "string" ? { ...entry, text: replaced(entry["text"]) } : entry;
  });
}
function withTexts(row, texts) {
  if (row.type === "attachment" && row.name === "hook_additional_context")
    return withNoteTexts(row.content, texts);
  if (isModNotesRow(row))
    return keepingMedia(row.content, withNoteTexts([textOf(row.content)], texts)[0]);
  if (row.type === "assistant") {
    let index = -1;
    return row.content.map((block) => {
      if (!isObject(block))
        return block;
      const isText = block["type"] === "text" && typeof block["text"] === "string" && block["text"].trim() !== "";
      const isCall = block["type"] === "tool_use" && typeof block["id"] === "string" && typeof block["name"] === "string";
      if (!isText && !isCall)
        return block;
      index += 1;
      const text = texts.get(index);
      return isText && text !== undefined ? { ...block, text } : block;
    });
  }
  if (row.type === "user" && row.content.some(isToolResultBlock)) {
    let index = -1;
    return row.content.map((block) => {
      if (!isToolResultBlock(block))
        return block;
      index += 1;
      const text = texts.get(index);
      if (text === undefined)
        return block;
      return { ...block, content: Array.isArray(block["content"]) ? keepingMedia(block["content"], text) : text };
    });
  }
  const text = texts.get(0);
  if (text === undefined)
    return row.content;
  const whole = textOf(row.content);
  if (whole.trim().startsWith("<task-notification") && tagOf(whole, "summary") !== undefined)
    return keepingMedia(row.content, whole.replace(/<summary>[\s\S]*?<\/summary>/, () => `<summary>${text}</summary>`));
  return keepingMedia(row.content, text);
}
function keepingMedia(content, text) {
  return [{ type: "text", text }, ...content.filter((block) => !isObject(block) || block["type"] !== "text")];
}
function isToolResultBlock(block) {
  return isObject(block) && block["type"] === "tool_result" && typeof block["tool_use_id"] === "string";
}
function textOf(content) {
  if (typeof content === "string")
    return content;
  if (!Array.isArray(content))
    return "";
  return content.flatMap((block) => isObject(block) && block["type"] === "text" && typeof block["text"] === "string" ? [block["text"]] : []).join(`
`);
}
function tagOf(text, tag) {
  return new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1]?.trim();
}
function promptText(text) {
  if (text.startsWith("<local-command-") || text.startsWith("<bash-stdout") || text.startsWith("<bash-stderr"))
    return;
  const command = tagOf(text, "command-name");
  if (command === undefined)
    return text;
  const args = tagOf(text, "command-args") ?? "";
  return args === "" ? command : `${command} ${args}`;
}
function basename(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

// node_modules/@cmodjs/core/session/context/context.js
var ContextStart = "contextStart";
var ContextEnd = "contextEnd";

// node_modules/@cmodjs/core/session/context/turn/device.js
var deviceLine = /^As of \S+, this session runs on (.+), a (darwin|linux) (arm64|x64) computer with the cmod device id ([0-9a-f]{32})\.$/m;
function deviceNote({ id, name, os, arch }, at) {
  return `As of ${at}, this session runs on ${name}, a ${os} ${arch} computer with the cmod device id ${id}.`;
}
function deviceOf(note) {
  if (note.from.type !== Mod)
    return;
  const [, name, os, arch, id] = deviceLine.exec(note.text) ?? [];
  return name === undefined || id === undefined ? undefined : { id: DeviceId.parse(id), name, os, arch };
}

// node_modules/@cmodjs/core/session/context/turn/turn.js
var TurnStart = "turnStart";
var TurnEnd2 = "turnEnd";

// node_modules/@cmodjs/core/session/conversation.js
var forkAgentType = "fork";
function ownerOfSpawn(agentType, session) {
  return agentType === forkAgentType ? { forkedFrom: session } : { agentType: agentType ?? "general-purpose" };
}
function tasksWithAgents(tasks, agents) {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  return tasks.map((task) => {
    const agent = byId.get(task.id);
    return agent === undefined ? task : { ...task, status: agent.status, ...agent.name === undefined ? {} : { name: agent.name }, ...agent.spawnedBy === undefined ? {} : { spawnedBy: agent.spawnedBy } };
  });
}
var GoalChange = "goalChange";
var taskVariable = "CMOD_TASK";
var headlessEntrypoint = /^sdk-/;
function startedMetadata(env, isHeadless) {
  const asked = isObject(env) ? env[taskVariable] : undefined;
  const { session, forkedFrom, metadata, settings } = typeof asked === "string" ? JSON.parse(asked) : {};
  return { harness: claudeCodeHarness, ...SessionId.is(session) ? { parent: session } : {}, ...SessionId.is(forkedFrom) ? { forkedFrom } : {}, isHeadless, metadata: isObject(metadata) ? metadata : {}, ...isObject(settings) ? { settings } : {} };
}
function startedColor(env) {
  const asked = isObject(env) ? env[taskVariable] : undefined;
  const { color } = typeof asked === "string" ? JSON.parse(asked) : {};
  return typeof color === "string" && color !== "" ? color : undefined;
}
function placedMessage(where, unplaced, task, isInTurn = true, agentType = task === undefined ? where.agentType : where.tasks[task]?.agentType) {
  const turn = isInTurn ? task === undefined ? where.turn : where.taskTurns[task] : undefined;
  const context = task === undefined ? where.context : where.tasks[task]?.context ?? where.context;
  const call = unplaced.type === ToolResult ? where.openCalls?.[unplaced.callId] : undefined;
  return { ...unplaced, ...call, session: where.session, context, ...turn === undefined ? {} : { turn: turn.prompt.id }, ...task === undefined ? {} : { task }, ...agentType === undefined ? {} : { agentType } };
}
var searchLimit = 50;
var agentTools = ["Agent", "Task"];
var asyncLaunch = "Async agent launched";
var stopTool = "TaskStop";
function endedStatusOf(told) {
  if (told === "completed" || told === "failed" || told === "killed")
    return told;
  return told === "stopped" ? "killed" : undefined;
}
function emptyConversation(session) {
  return { session, context: 0, contextOpenedAt: "", agentCalls: [], endedCalls: {}, tasks: {}, taskTurns: {} };
}
function isTypedCommand(row) {
  const [first] = messagesOf(row, false);
  return row.type === "user" && first?.type === Prompt && tagOf(textOf(row.content), "command-name") !== undefined;
}
function isSilent(row) {
  return row.type === "user" && messagesOf(row, false).length === 0;
}
function isRunOf(typedRow, row) {
  return row.type === "system" && row.name === "local_command" && tagOf(textOf(row.content), "command-name") === tagOf(textOf(typedRow.content), "command-name");
}
function createConversation(start) {
  let { agentType, context, contextOpenedAt, turn, goal, device, metadata, isHeadless } = start;
  const agentCalls = new Set(start.agentCalls);
  const endedCalls = new Map(Object.entries(start.endedCalls));
  const tasks = new Map(Object.entries(start.tasks));
  const taskTurns = new Map(Object.entries(start.taskTurns));
  const openCalls = new Map(Object.entries(start.openCalls ?? {}));
  let held = start.held;
  const endTaskTurn = (task, at, ending = {}) => {
    const open = taskTurns.get(task);
    if (open === undefined)
      return [];
    taskTurns.delete(task);
    return open.closedAt === undefined ? [{ type: TurnEnd2, turn: { ...open, ...ending, closedAt: at } }] : [];
  };
  const startContext = (at) => {
    context += 1;
    contextOpenedAt = at;
    return [{ type: ContextStart, context: { number: context, openedAt: at } }];
  };
  const endContext = (at) => context === 0 ? [] : [{ type: ContextEnd, context: { number: context, openedAt: contextOpenedAt, closedAt: at } }];
  const compactTask = (task, at) => {
    const owner = tasks.get(task);
    if (owner === undefined)
      return [];
    const next = { ...owner, context: owner.context + 1, contextOpenedAt: at };
    tasks.set(task, next);
    return [
      { type: ContextEnd, context: { number: owner.context, openedAt: owner.contextOpenedAt ?? owner.openedAt, closedAt: at, task } },
      { type: ContextStart, context: { number: next.context, openedAt: at, task } }
    ];
  };
  const endTurn = (at, ending = {}) => {
    if (turn === undefined)
      return [];
    const ended = { ...turn, ...ending, closedAt: at };
    turn = undefined;
    return [{ type: TurnEnd2, turn: ended }];
  };
  const close = (task, at, status) => {
    if (task.closedAt !== undefined)
      return [];
    const ended = { ...task, closedAt: at, ...status === undefined ? {} : { status } };
    tasks.set(task.id, ended);
    return [...endTaskTurn(task.id, at), { type: SubagentEnd, task: ended }];
  };
  const endCall = (call, at, only, status) => {
    const opened = [...tasks.values()].filter((each) => each.openedBy === call && (only === undefined || each.id === only));
    if (opened.length === 0) {
      if (agentCalls.has(call))
        endedCalls.set(call, at);
      return [];
    }
    if (only === undefined)
      agentCalls.delete(call);
    return opened.flatMap((task) => close(task, at, status));
  };
  const notified = (text, at) => {
    const call = tagOf(text, "tool-use-id");
    const id = tagOf(text, "task-id");
    const told = tagOf(text, "status");
    const status = told === undefined ? undefined : endedStatusOf(told);
    if (told !== undefined && status === undefined)
      return [];
    const byCall = call !== undefined && agentCalls.has(call) ? endCall(call, at, id, status) : [];
    if (byCall.length > 0 || id === undefined)
      return byCall;
    const task = tasks.get(id);
    return task === undefined ? [] : close(task, at, status);
  };
  const changeGoal = (text) => {
    goal = text;
    return [{ type: GoalChange, goal: { text } }];
  };
  const place = (row, task) => {
    const changes = [];
    if (task === undefined && context === 0)
      changes.push(...startContext(row.at));
    if (task === undefined && row.entrypoint !== undefined)
      isHeadless = headlessEntrypoint.test(row.entrypoint);
    if (task === undefined && row.type === "system")
      metadata = sessionMetadataOf(textOf(row.content)) ?? metadata;
    if (task === undefined && row.type === "system" && row.name === "turn_duration")
      return [...changes, ...endTurn(row.at)];
    if (row.type === "system" && row.name === "compact_boundary")
      return [...changes, ...task === undefined ? [...endContext(row.at), ...startContext(row.at)] : compactTask(task, row.at)];
    const owner = task === undefined ? undefined : tasks.get(task);
    const placedIn = owner?.context ?? context;
    const agent = task === undefined ? agentType : owner?.agentType;
    const ofAgent = agent === undefined ? {} : { agentType: agent };
    for (const unplaced of messagesOf(row, task !== undefined)) {
      if (task === undefined && unplaced.type === Note)
        device = deviceOf(unplaced) ?? device;
      if (unplaced.type === Prompt) {
        changes.push(...task === undefined ? endTurn(row.at) : endTaskTurn(task, row.at));
        const ranOn = task === undefined ? device : owner?.device;
        const opened = { prompt: { ...unplaced, session: start.session, context: placedIn, turn: unplaced.id, ...task === undefined ? {} : { task }, ...ofAgent }, context: placedIn, openedAt: row.at, ...owner?.closedAt === undefined ? {} : { closedAt: owner.closedAt }, ...ranOn === undefined ? {} : { device: ranOn } };
        if (task === undefined)
          turn = opened;
        else
          taskTurns.set(task, opened);
        changes.push({ type: TurnStart, turn: opened });
        if (task === undefined && goal === undefined)
          changes.push(...changeGoal(unplaced.text));
      }
      const open = task === undefined ? turn : taskTurns.get(task);
      const call = unplaced.type === ToolResult ? openCalls.get(unplaced.callId) : undefined;
      if (unplaced.type === ToolCall)
        openCalls.set(unplaced.callId, { name: unplaced.name, input: unplaced.input, cwd: unplaced.cwd });
      if (unplaced.type === ToolResult)
        openCalls.delete(unplaced.callId);
      const placed = {
        ...unplaced,
        ...call,
        session: start.session,
        context: placedIn,
        ...open === undefined ? {} : { turn: open.prompt.id },
        ...task === undefined ? {} : { task },
        ...ofAgent
      };
      changes.push({ type: Message, message: placed });
      if (placed.type === ToolCall && agentTools.includes(placed.name))
        agentCalls.add(placed.callId);
      if (placed.type === ToolResult && agentCalls.has(placed.callId) && !String(placed.output).startsWith(asyncLaunch))
        changes.push(...endCall(placed.callId, row.at, undefined, placed.isError ? "failed" : "completed"));
      if (placed.type === ToolResult && placed.name === stopTool && !placed.isError && typeof placed.input["task_id"] === "string") {
        const stopped = tasks.get(placed.input["task_id"]);
        if (stopped !== undefined)
          changes.push(...close(stopped, row.at, "killed"));
      }
      if (placed.type === Note && placed.from.type === Subagent)
        changes.push(...notified(textOf(row.content), row.at));
    }
    return changes;
  };
  return {
    add(row, task) {
      if (task !== undefined)
        return place(row, task);
      const waiting = held;
      if (waiting !== undefined && isSilent(row))
        return place(row, undefined);
      held = undefined;
      if (waiting !== undefined && isRunOf(waiting, row))
        return place(row, undefined);
      const before = waiting === undefined ? [] : place(waiting, undefined);
      if (isTypedCommand(row)) {
        held = row;
        return before;
      }
      return [...before, ...place(row, undefined)];
    },
    get held() {
      return held;
    },
    startSubagent(data) {
      if (tasks.has(data.id))
        return [];
      const started = { ...data, context, ...device === undefined ? {} : { device } };
      tasks.set(data.id, started);
      agentCalls.add(data.openedBy);
      const changes = [{ type: SubagentStart, task: started }];
      const endedAt = endedCalls.get(data.openedBy);
      if (endedAt !== undefined)
        changes.push(...endCall(data.openedBy, endedAt, data.id));
      return changes;
    },
    endSubagent(data, at) {
      const open = tasks.get(data.id) ?? { ...data, context };
      if (open.closedAt !== undefined)
        return [];
      const ended = { ...open, closedAt: at, ...data.status === undefined ? {} : { status: data.status } };
      tasks.set(data.id, ended);
      return [...endTaskTurn(data.id, at), { type: SubagentEnd, task: ended }];
    },
    startContext,
    endTurn: (at, ending, task) => task === undefined ? endTurn(at, ending) : endTaskTurn(task, at, ending),
    changeGoal,
    changeAgentType(next) {
      agentType = next;
    },
    changeMetadata(next) {
      metadata = next;
    },
    get state() {
      return {
        session: start.session,
        ...agentType === undefined ? {} : { agentType },
        context,
        contextOpenedAt,
        ...turn === undefined ? {} : { turn },
        ...goal === undefined ? {} : { goal },
        ...device === undefined ? {} : { device },
        ...metadata === undefined ? {} : { metadata },
        ...isHeadless === undefined ? {} : { isHeadless },
        agentCalls: [...agentCalls],
        endedCalls: Object.fromEntries(endedCalls),
        tasks: Object.fromEntries(tasks),
        taskTurns: Object.fromEntries(taskTurns),
        openCalls: Object.fromEntries(openCalls),
        ...held === undefined ? {} : { held }
      };
    }
  };
}

// node_modules/@cmodjs/core/utils/matcher.js
function matches(value, matcher) {
  if (matcher instanceof RegExp)
    return value !== undefined && value !== null && matcher.test(String(value));
  if (Array.isArray(matcher))
    return matcher.some((each) => matches(value, each));
  if (typeof matcher !== "object" || matcher === null)
    return value === matcher;
  if (Array.isArray(value))
    return value.some((each) => matches(each, matcher));
  if (typeof value !== "object" || value === null)
    return false;
  return Object.entries(matcher).every(([key, wanted]) => wanted === undefined || matches(value[key], wanted));
}
function sentMatcher(matcher) {
  if (matcher instanceof RegExp)
    return { regexp: matcher.source, flags: matcher.flags };
  if (Array.isArray(matcher))
    return matcher.map(sentMatcher);
  if (typeof matcher !== "object" || matcher === null)
    return matcher;
  return Object.fromEntries(Object.entries(matcher).filter(([, value]) => value !== undefined).map(([key, value]) => [key, sentMatcher(value)]));
}
function receivedMatcher(sent) {
  if (Array.isArray(sent))
    return sent.map(receivedMatcher);
  if (typeof sent !== "object" || sent === null)
    return sent;
  const fields = sent;
  if (typeof fields["regexp"] === "string" && typeof fields["flags"] === "string" && Object.keys(fields).length === 2)
    return new RegExp(fields["regexp"], fields["flags"]);
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, receivedMatcher(value)]));
}

// node_modules/@cmodjs/core/vendor.js
var Bt = Object.create;
var { getPrototypeOf: jt, defineProperty: Ve, getOwnPropertyNames: Gt } = Object;
var Ye = Object.prototype.hasOwnProperty;
function Ut(e) {
  return this[e];
}
var qt;
var Ft;
var Kt = (e, r, t) => {
  var n = e != null && typeof e === "object";
  if (n) {
    var o = r ? qt ??= new WeakMap : Ft ??= new WeakMap, u = o.get(e);
    if (u)
      return u;
  }
  t = e != null ? Bt(jt(e)) : {};
  let s = r || !e || !e.__esModule || !Ye.call(e, "default") ? Ve(t, "default", { value: e, enumerable: true }) : t;
  if (e && typeof e === "object" || typeof e === "function") {
    for (let i of Gt(e))
      if (!Ye.call(s, i))
        Ve(s, i, { get: Ut.bind(e, i), enumerable: true });
  }
  if (n)
    o.set(e, s);
  return s;
};
var me = (e, r) => () => (r || e((r = { exports: {} }).exports, r), r.exports);
var Se = me(function(Qn, dt) {
  var lt = { DOT_LITERAL: "\\.", PLUS_LITERAL: "\\+", QMARK_LITERAL: "\\?", SLASH_LITERAL: "\\/", ONE_CHAR: "(?=.)", QMARK: "[^/]", END_ANCHOR: "(?:\\/|$)", DOTS_SLASH: "\\.{1,2}(?:\\/|$)", NO_DOT: "(?!\\.)", NO_DOTS: "(?!(?:^|\\/)\\.{1,2}(?:\\/|$))", NO_DOT_SLASH: "(?!\\.{0,1}(?:\\/|$))", NO_DOTS_SLASH: "(?!\\.{1,2}(?:\\/|$))", QMARK_NO_DOT: "[^.\\/]", STAR: "[^/]*?", START_ANCHOR: "(?:^|\\/)", SEP: "/" }, wr = { ...lt, SLASH_LITERAL: "[\\\\/]", QMARK: "[^\\\\/]", STAR: "[^\\\\/]*?", DOTS_SLASH: "\\.{1,2}(?:[\\\\/]|$)", NO_DOT: "(?!\\.)", NO_DOTS: "(?!(?:^|[\\\\/])\\.{1,2}(?:[\\\\/]|$))", NO_DOT_SLASH: "(?!\\.{0,1}(?:[\\\\/]|$))", NO_DOTS_SLASH: "(?!\\.{1,2}(?:[\\\\/]|$))", QMARK_NO_DOT: "[^.\\\\/]", START_ANCHOR: "(?:^|[\\\\/])", END_ANCHOR: "(?:[\\\\/]|$)", SEP: "\\" }, Or = { __proto__: null, alnum: "a-zA-Z0-9", alpha: "a-zA-Z", ascii: "\\x00-\\x7F", blank: " \\t", cntrl: "\\x00-\\x1F\\x7F", digit: "0-9", graph: "\\x21-\\x7E", lower: "a-z", print: "\\x20-\\x7E ", punct: "\\-!\"#$%&'()\\*+,./:;<=>?@[\\]^_`{|}~", space: " \\t\\r\\n\\v\\f", upper: "A-Z", word: "A-Za-z0-9_", xdigit: "A-Fa-f0-9" };
  dt.exports = { DEFAULT_MAX_EXTGLOB_RECURSION: 0, MAX_LENGTH: 65536, POSIX_REGEX_SOURCE: Or, REGEX_BACKSLASH: /\\(?![*+?^${}(|)[\]])/g, REGEX_NON_SPECIAL_CHARS: /^[^@![\].,$*+?^{}()|\\/]+/, REGEX_SPECIAL_CHARS: /[-*+?.^${}(|)[\]]/, REGEX_SPECIAL_CHARS_BACKREF: /(\\?)((\W)(\3*))/g, REGEX_SPECIAL_CHARS_GLOBAL: /([-*+?.^${}(|)[\]])/g, REGEX_REMOVE_BACKSLASH: /(?:\[.*?[^\\]\]|\\(?=.))/g, REPLACEMENTS: { __proto__: null, "***": "*", "**/**": "**", "**/**/**": "**" }, CHAR_0: 48, CHAR_9: 57, CHAR_UPPERCASE_A: 65, CHAR_LOWERCASE_A: 97, CHAR_UPPERCASE_Z: 90, CHAR_LOWERCASE_Z: 122, CHAR_LEFT_PARENTHESES: 40, CHAR_RIGHT_PARENTHESES: 41, CHAR_ASTERISK: 42, CHAR_AMPERSAND: 38, CHAR_AT: 64, CHAR_BACKWARD_SLASH: 92, CHAR_CARRIAGE_RETURN: 13, CHAR_CIRCUMFLEX_ACCENT: 94, CHAR_COLON: 58, CHAR_COMMA: 44, CHAR_DOT: 46, CHAR_DOUBLE_QUOTE: 34, CHAR_EQUAL: 61, CHAR_EXCLAMATION_MARK: 33, CHAR_FORM_FEED: 12, CHAR_FORWARD_SLASH: 47, CHAR_GRAVE_ACCENT: 96, CHAR_HASH: 35, CHAR_HYPHEN_MINUS: 45, CHAR_LEFT_ANGLE_BRACKET: 60, CHAR_LEFT_CURLY_BRACE: 123, CHAR_LEFT_SQUARE_BRACKET: 91, CHAR_LINE_FEED: 10, CHAR_NO_BREAK_SPACE: 160, CHAR_PERCENT: 37, CHAR_PLUS: 43, CHAR_QUESTION_MARK: 63, CHAR_RIGHT_ANGLE_BRACKET: 62, CHAR_RIGHT_CURLY_BRACE: 125, CHAR_RIGHT_SQUARE_BRACKET: 93, CHAR_SEMICOLON: 59, CHAR_SINGLE_QUOTE: 39, CHAR_SPACE: 32, CHAR_TAB: 9, CHAR_UNDERSCORE: 95, CHAR_VERTICAL_LINE: 124, CHAR_ZERO_WIDTH_NOBREAK_SPACE: 65279, extglobChars(e) {
    return { "!": { type: "negate", open: "(?:(?!(?:", close: `))${e.STAR})` }, "?": { type: "qmark", open: "(?:", close: ")?" }, "+": { type: "plus", open: "(?:", close: ")+" }, "*": { type: "star", open: "(?:", close: ")*" }, "@": { type: "at", open: "(?:", close: ")" } };
  }, globChars(e) {
    return e === true ? wr : lt;
  } };
});
var Te = me(function(kr) {
  var { REGEX_BACKSLASH: vr, REGEX_REMOVE_BACKSLASH: Tr, REGEX_SPECIAL_CHARS: Ir, REGEX_SPECIAL_CHARS_GLOBAL: Cr } = Se();
  kr.isObject = (e) => e !== null && typeof e === "object" && !Array.isArray(e);
  kr.hasRegexChars = (e) => Ir.test(e);
  kr.isRegexChar = (e) => e.length === 1 && kr.hasRegexChars(e);
  kr.escapeRegex = (e) => e.replace(Cr, "\\$1");
  kr.toPosixSlashes = (e) => e.replace(vr, "/");
  kr.isWindows = () => {
    if (typeof navigator < "u" && navigator.platform) {
      let e = navigator.platform.toLowerCase();
      return e === "win32" || e === "windows";
    }
    return false;
  };
  kr.removeBackslashes = (e) => e.replace(Tr, (r) => r === "\\" ? "" : r);
  kr.escapeLast = (e, r, t) => {
    let n = e.lastIndexOf(r, t);
    if (n === -1)
      return e;
    if (e[n - 1] === "\\")
      return kr.escapeLast(e, r, n - 1);
    return `${e.slice(0, n)}\\${e.slice(n)}`;
  };
  kr.removePrefix = (e, r = {}) => {
    let t = e;
    if (t.startsWith("./"))
      t = t.slice(2), r.prefix = "./";
    return t;
  };
  kr.wrapOutput = (e, r = {}, t = {}) => {
    let n = t.contains ? "" : "^", o = t.contains ? "" : "$", u = `${n}(?:${e})${o}`;
    if (r.negated === true)
      u = `(?:^(?!${u}).*$)`;
    return u;
  };
  kr.basename = (e, { windows: r } = {}) => {
    let t = e.split(r ? /[\\/]/ : "/"), n = t[t.length - 1];
    if (n === "")
      return t[t.length - 2];
    return n;
  };
});
var xt = me(function(Vn, _t) {
  var Ce = Te(), { CHAR_ASTERISK: Be, CHAR_AT: Gr, CHAR_BACKWARD_SLASH: xe, CHAR_COMMA: Ur, CHAR_DOT: je, CHAR_EXCLAMATION_MARK: Ge, CHAR_FORWARD_SLASH: gt, CHAR_LEFT_CURLY_BRACE: Ue, CHAR_LEFT_PARENTHESES: Ie, CHAR_LEFT_SQUARE_BRACKET: qr, CHAR_PLUS: Fr, CHAR_QUESTION_MARK: ht, CHAR_RIGHT_CURLY_BRACE: Kr, CHAR_RIGHT_PARENTHESES: $t, CHAR_RIGHT_SQUARE_BRACKET: Wr } = Se(), mt = (e) => e === gt || e === xe, yt = (e) => {
    if (e.isPrefix !== true)
      e.depth = e.isGlobstar ? 1 / 0 : 1;
  }, Xr = (e, r) => {
    let t = r || {}, n = e.length - 1, o = t.parts === true || t.tokens === true || t.scanToEnd === true, u = [], s = [], i = [], h = e, N = -1, _ = 0, w = 0, M = false, K = false, g = false, k = false, ee = false, q = false, L = false, H = false, ne = false, X = false, T = 0, V, A, I = { value: "", depth: 0, isGlob: false }, a = () => N >= n, Q = () => h.charCodeAt(N + 1), C = () => (V = A, h.charCodeAt(++N));
    while (N < n) {
      A = C();
      let P;
      if (A === xe) {
        if (L = I.backslashes = true, A = C(), A === Ue)
          q = true;
        continue;
      }
      if (q === true || A === Ue) {
        T++;
        while (a() !== true && (A = C())) {
          if (A === xe) {
            L = I.backslashes = true, C();
            continue;
          }
          if (A === Ue) {
            T++;
            continue;
          }
          if (q !== true && A === je && (A = C()) === je) {
            if (M = I.isBrace = true, g = I.isGlob = true, X = true, o === true)
              continue;
            break;
          }
          if (q !== true && A === Ur) {
            if (M = I.isBrace = true, g = I.isGlob = true, X = true, o === true)
              continue;
            break;
          }
          if (A === Kr) {
            if (T--, T === 0) {
              q = false, M = I.isBrace = true, X = true;
              break;
            }
          }
        }
        if (o === true)
          continue;
        break;
      }
      if (A === gt) {
        if (u.push(N), s.push(I), I = { value: "", depth: 0, isGlob: false }, X === true)
          continue;
        if (V === je && N === _ + 1) {
          _ += 2;
          continue;
        }
        w = N + 1;
        continue;
      }
      if (t.noext !== true) {
        if ((A === Fr || A === Gr || A === Be || A === ht || A === Ge) === true && Q() === Ie) {
          if (g = I.isGlob = true, k = I.isExtglob = true, X = true, A === Ge && N === _)
            ne = true;
          if (o === true) {
            let te = 0;
            while (a() !== true && (A = C())) {
              if (A === xe) {
                L = I.backslashes = true, C();
                continue;
              }
              if (A === Ie) {
                te++;
                continue;
              }
              if (A === $t && --te === 0) {
                X = true;
                break;
              }
            }
            continue;
          }
          break;
        }
      }
      if (A === Be) {
        if (V === Be)
          ee = I.isGlobstar = true;
        if (g = I.isGlob = true, X = true, o === true)
          continue;
        break;
      }
      if (A === ht) {
        if (g = I.isGlob = true, X = true, o === true)
          continue;
        break;
      }
      if (A === qr) {
        while (a() !== true && (P = C())) {
          if (P === xe) {
            L = I.backslashes = true, C();
            continue;
          }
          if (P === Wr) {
            K = I.isBracket = true, g = I.isGlob = true, X = true;
            break;
          }
        }
        if (o === true)
          continue;
        break;
      }
      if (t.nonegate !== true && A === Ge && N === _) {
        H = I.negated = true, _++;
        continue;
      }
      if (t.noparen !== true && A === Ie) {
        if (g = I.isGlob = true, o === true) {
          let J = 1;
          while (a() !== true && (A = C())) {
            if (A === xe) {
              L = I.backslashes = true, C();
              continue;
            }
            if (A === Ie) {
              J++;
              continue;
            }
            if (A === $t && --J === 0) {
              X = true;
              break;
            }
          }
          continue;
        }
        break;
      }
      if (g === true) {
        if (X = true, o === true)
          continue;
        break;
      }
    }
    if (t.noext === true)
      k = false, g = false;
    let B = h, l = "", f = "";
    if (_ > 0)
      l = h.slice(0, _), h = h.slice(_), w -= _;
    if (B && g === true && w > 0)
      B = h.slice(0, w), f = h.slice(w);
    else if (g === true)
      B = "", f = h;
    else
      B = h;
    if (B && B !== "" && B !== "/" && B !== h) {
      if (mt(B.charCodeAt(B.length - 1)))
        B = B.slice(0, -1);
    }
    if (t.unescape === true) {
      if (f)
        f = Ce.removeBackslashes(f);
      if (B && L === true)
        B = Ce.removeBackslashes(B);
    }
    let Y = { prefix: l, input: e, start: _, base: B, glob: f, isBrace: M, isBracket: K, isGlob: g, isExtglob: k, isGlobstar: ee, negated: H, negatedExtglob: ne };
    if (t.tokens === true) {
      if (Y.maxDepth = 0, !mt(A))
        s.push(I);
      Y.tokens = s;
    }
    if (t.parts === true || t.tokens === true) {
      let P;
      for (let W = 0;W < u.length; W++) {
        let ue = P !== undefined ? P + 1 : _, $e = u[W], fe = e.slice(ue, $e);
        if (t.tokens) {
          if (W === 0 && _ !== 0)
            s[W].isPrefix = true, s[W].value = l;
          else
            s[W].value = fe;
          yt(s[W]), Y.maxDepth += s[W].depth;
        }
        if ($e >= _)
          i.push(fe), P = $e;
      }
      let J = P !== undefined ? P + 1 : _, te = e.slice(J);
      if (i.push(te), t.tokens && P && P + 1 < e.length)
        s[s.length - 1].value = te, yt(s[s.length - 1]), Y.maxDepth += s[s.length - 1].depth;
      Y.slashes = u, Y.parts = i;
    }
    return Y;
  };
  _t.exports = Xr;
});
var St = me(function(Yn, Et) {
  var he = Se(), G = Te(), { MAX_LENGTH: ke, POSIX_REGEX_SOURCE: Qr, REGEX_NON_SPECIAL_CHARS: Zr, REGEX_SPECIAL_CHARS_BACKREF: Vr, REPLACEMENTS: At } = he, Yr = (e, r) => {
    if (typeof r.expandRange === "function")
      return r.expandRange(...e, r);
    e.sort();
    let t = `[${e.join("-")}]`;
    try {
      new RegExp(t);
    } catch (n) {
      return e.map((o) => G.escapeRegex(o)).join("..");
    }
    return t;
  }, Ae = (e, r) => `Missing ${e}: "${r}" - use "\\\\${r}" to match literal characters`, Rt = (e) => {
    let r = [], t = 0, n = 0, o = 0, u = "", s = false;
    for (let i of e) {
      if (s === true) {
        u += i, s = false;
        continue;
      }
      if (i === "\\") {
        u += i, s = true;
        continue;
      }
      if (i === '"') {
        o = o === 1 ? 0 : 1, u += i;
        continue;
      }
      if (o === 0) {
        if (i === "[")
          t++;
        else if (i === "]" && t > 0)
          t--;
        else if (t === 0) {
          if (i === "(")
            n++;
          else if (i === ")" && n > 0)
            n--;
          else if (i === "|" && n === 0) {
            r.push(u), u = "";
            continue;
          }
        }
      }
      u += i;
    }
    return r.push(u), r;
  }, Jr = (e) => {
    let r = false;
    for (let t of e) {
      if (r === true) {
        r = false;
        continue;
      }
      if (t === "\\") {
        r = true;
        continue;
      }
      if (/[?*+@!()[\]{}]/.test(t))
        return false;
    }
    return true;
  }, Fe = (e) => {
    let r = e.trim(), t = true;
    while (t === true)
      if (t = false, /^@\([^\\()[\]{}|]+\)$/.test(r))
        r = r.slice(2, -1), t = true;
    if (!Jr(r))
      return;
    return r.replace(/\\(.)/g, "$1");
  }, en = (e) => {
    let r = e.map(Fe).filter(Boolean);
    for (let t = 0;t < r.length; t++)
      for (let n = t + 1;n < r.length; n++) {
        let o = r[t], u = r[n], s = o[0];
        if (!s || o !== s.repeat(o.length) || u !== s.repeat(u.length))
          continue;
        if (o === u || o.startsWith(u) || u.startsWith(o))
          return true;
      }
    return false;
  }, qe = (e, r = true) => {
    if (e[0] !== "+" && e[0] !== "*" || e[1] !== "(")
      return;
    let t = 0, n = 0, o = 0, u = false;
    for (let s = 1;s < e.length; s++) {
      let i = e[s];
      if (u === true) {
        u = false;
        continue;
      }
      if (i === "\\") {
        u = true;
        continue;
      }
      if (i === '"') {
        o = o === 1 ? 0 : 1;
        continue;
      }
      if (o === 1)
        continue;
      if (i === "[") {
        t++;
        continue;
      }
      if (i === "]" && t > 0) {
        t--;
        continue;
      }
      if (t > 0)
        continue;
      if (i === "(") {
        n++;
        continue;
      }
      if (i === ")") {
        if (n--, n === 0) {
          if (r === true && s !== e.length - 1)
            return;
          return { type: e[0], body: e.slice(2, s), end: s };
        }
      }
    }
  }, tn = (e) => `${e.length === 1 ? G.escapeRegex(e[0]) : `[${e.map((t) => G.escapeRegex(t)).join("")}]`}*`, rn = (e) => {
    let r = 0, t = [];
    while (r < e.length) {
      let n = qe(e.slice(r), false);
      if (!n || n.type !== "*")
        return;
      let o = Rt(n.body).map((s) => s.trim());
      if (o.length !== 1)
        return;
      let u = Fe(o[0]);
      if (!u || u.length !== 1)
        return;
      t.push(u), r += n.end + 1;
    }
    if (t.length < 1)
      return;
    return t;
  }, nn = (e) => {
    let r = 0, t = e.trim(), n = qe(t);
    while (n)
      r++, t = n.body.trim(), n = qe(t);
    return r;
  }, sn = (e, r) => {
    if (r.maxExtglobRecursion === false)
      return { risky: false };
    let t = typeof r.maxExtglobRecursion === "number" ? r.maxExtglobRecursion : he.DEFAULT_MAX_EXTGLOB_RECURSION, n = Rt(e).map((i) => i.trim());
    if (n.length > 1) {
      if (n.some((i) => i === "") || n.some((i) => /^[*?]+$/.test(i)) || en(n))
        return { risky: true };
    }
    let o = [], u = false, s = true;
    for (let i of n) {
      let h = rn(i);
      if (h) {
        u = true, o.push(...h);
        continue;
      }
      let N = Fe(i);
      if (N && N.length === 1) {
        o.push(N);
        continue;
      }
      if (s = false, nn(i) > t)
        return { risky: true };
    }
    if (u)
      return s ? { risky: true, safeOutput: tn([...new Set(o)]) } : { risky: true };
    return { risky: false };
  }, Ke = (e, r) => {
    if (typeof e !== "string")
      throw TypeError("Expected a string");
    e = At[e] || e;
    let t = { ...r }, n = typeof t.maxLength === "number" ? Math.min(ke, t.maxLength) : ke, o = e.length;
    if (o > n)
      throw SyntaxError(`Input length: ${o}, exceeds maximum allowed length: ${n}`);
    let u = { type: "bos", value: "", output: t.prepend || "" }, s = [u], i = t.capture ? "" : "?:", h = he.globChars(t.windows), N = he.extglobChars(h), { DOT_LITERAL: _, PLUS_LITERAL: w, SLASH_LITERAL: M, ONE_CHAR: K, DOTS_SLASH: g, NO_DOT: k, NO_DOT_SLASH: ee, NO_DOTS_SLASH: q, QMARK: L, QMARK_NO_DOT: H, STAR: ne, START_ANCHOR: X } = h, T = (p) => `(${i}(?:(?!${X}${p.dot ? g : _}).)*?)`, V = t.dot ? "" : k, A = t.dot ? L : H, I = t.bash === true ? T(t) : ne;
    if (t.capture)
      I = `(${I})`;
    if (typeof t.noext === "boolean")
      t.noextglob = t.noext;
    let a = { input: e, index: -1, start: 0, dot: t.dot === true, consumed: "", output: "", prefix: "", backtrack: false, negated: false, brackets: 0, braces: 0, parens: 0, quotes: 0, globstar: false, tokens: s };
    e = G.removePrefix(e, a), o = e.length;
    let Q = [], C = [], B = [], l = u, f, Y = () => a.index === o - 1, P = a.peek = (p = 1) => e[a.index + p], J = a.advance = () => e[++a.index] || "", te = () => e.slice(a.index + 1), W = (p = "", j = 0) => {
      a.consumed += p, a.index += j;
    }, ue = (p) => {
      a.output += p.output != null ? p.output : p.value, W(p.value);
    }, $e = () => {
      let p = 1;
      while (P() === "!" && (P(2) !== "(" || P(3) === "?"))
        J(), a.start++, p++;
      if (p % 2 === 0)
        return false;
      return a.negated = true, a.start++, true;
    }, fe = (p) => {
      a[p]++, B.push(p);
    }, ae = (p) => {
      a[p]--, B.pop();
    }, R = (p) => {
      if (l.type === "globstar") {
        let j = a.braces > 0 && (p.type === "comma" || p.type === "brace"), d = p.extglob === true || Q.length && (p.type === "pipe" || p.type === "paren");
        if (p.type !== "slash" && p.type !== "paren" && !j && !d)
          a.output = a.output.slice(0, -l.output.length), l.type = "star", l.value = "*", l.output = I, a.output += l.output;
      }
      if (Q.length && p.type !== "paren")
        Q[Q.length - 1].inner += p.value;
      if (p.value || p.output)
        ue(p);
      if (l && l.type === "text" && p.type === "text") {
        l.output = (l.output || l.value) + p.value, l.value += p.value;
        return;
      }
      p.prev = l, s.push(p), l = p;
    }, de = (p, j) => {
      let d = { ...N[j], conditions: 1, inner: "" };
      d.prev = l, d.parens = a.parens, d.output = a.output, d.startIndex = a.index, d.tokensIndex = s.length;
      let O = (t.capture ? "(" : "") + d.open;
      fe("parens"), R({ type: p, value: j, output: a.output ? "" : K }), R({ type: "paren", extglob: true, value: J(), output: O }), Q.push(d);
    }, Re = (p) => {
      let j = e.slice(p.startIndex, a.index + 1), d = e.slice(p.startIndex + 2, a.index), O = sn(d, t);
      if ((p.type === "plus" || p.type === "star") && O.risky) {
        let z = O.safeOutput ? (p.output ? "" : K) + (t.capture ? `(${O.safeOutput})` : O.safeOutput) : undefined, re = s[p.tokensIndex];
        re.type = "text", re.value = j, re.output = z || G.escapeRegex(j);
        for (let ie = p.tokensIndex + 1;ie < s.length; ie++)
          s[ie].value = "", s[ie].output = "", delete s[ie].suffix;
        a.output = p.output + re.output, a.backtrack = true, R({ type: "paren", extglob: true, value: f, output: "" }), ae("parens");
        return;
      }
      let D = p.close + (t.capture ? ")" : ""), U;
      if (p.type === "negate") {
        let z = I;
        if (p.inner && p.inner.length > 1 && p.inner.includes("/"))
          z = T(t);
        if (z !== I || Y() || /^\)+$/.test(te()))
          D = p.close = `)$))${z}`;
        if (p.inner.includes("*") && (U = te()) && /^\.[^\\/.]+$/.test(U)) {
          let re = Ke(U, { ...r, fastpaths: false }).output;
          D = p.close = `)${re})${z})`;
        }
        if (p.prev.type === "bos")
          a.negatedExtglob = true;
      }
      R({ type: "paren", extglob: true, value: f, output: D }), ae("parens");
    };
    if (t.fastpaths !== false && !/(^[*!]|[/()[\]{}"])/.test(e)) {
      let p = false, j = e.replace(Vr, (d, O, D, U, z, re) => {
        if (U === "\\")
          return p = true, d;
        if (U === "?") {
          if (O)
            return O + U + (z ? L.repeat(z.length) : "");
          if (re === 0)
            return A + (z ? L.repeat(z.length) : "");
          return L.repeat(D.length);
        }
        if (U === ".")
          return _.repeat(D.length);
        if (U === "*") {
          if (O)
            return O + U + (z ? I : "");
          return I;
        }
        return O ? d : `\\${d}`;
      });
      if (p === true)
        if (t.unescape === true)
          j = j.replace(/\\/g, "");
        else
          j = j.replace(/\\+/g, (d) => d.length % 2 === 0 ? "\\\\" : d ? "\\" : "");
      if (j === e && t.contains === true)
        return a.output = e, a;
      return a.output = G.wrapOutput(j, a, r), a;
    }
    while (!Y()) {
      if (f = J(), f === "\x00")
        continue;
      if (f === "\\") {
        let d = P();
        if (d === "/" && t.bash !== true)
          continue;
        if (d === "." || d === ";")
          continue;
        if (!d) {
          f += "\\", R({ type: "text", value: f });
          continue;
        }
        let O = /^\\+/.exec(te()), D = 0;
        if (O && O[0].length > 2) {
          if (D = O[0].length, a.index += D, D % 2 !== 0)
            f += "\\";
        }
        if (t.unescape === true)
          f = J();
        else
          f += J();
        if (a.brackets === 0) {
          R({ type: "text", value: f });
          continue;
        }
      }
      if (a.brackets > 0 && (f !== "]" || l.value === "[" || l.value === "[^")) {
        if (t.posix !== false && f === ":") {
          let d = l.value.slice(1);
          if (d.includes("[")) {
            if (l.posix = true, d.includes(":")) {
              let O = l.value.lastIndexOf("["), D = l.value.slice(0, O), U = l.value.slice(O + 2), z = Qr[U];
              if (z) {
                if (l.value = D + z, a.backtrack = true, J(), !u.output && s.indexOf(l) === 1)
                  u.output = K;
                continue;
              }
            }
          }
        }
        if (f === "[" && P() !== ":" || f === "-" && P() === "]")
          f = `\\${f}`;
        if (f === "]" && (l.value === "[" || l.value === "[^"))
          f = `\\${f}`;
        if (t.posix === true && f === "!" && l.value === "[")
          f = "^";
        l.value += f, ue({ value: f });
        continue;
      }
      if (a.quotes === 1 && f !== '"') {
        f = G.escapeRegex(f), l.value += f, ue({ value: f });
        continue;
      }
      if (f === '"') {
        if (a.quotes = a.quotes === 1 ? 0 : 1, t.keepQuotes === true)
          R({ type: "text", value: f });
        continue;
      }
      if (f === "(") {
        fe("parens"), R({ type: "paren", value: f });
        continue;
      }
      if (f === ")") {
        if (a.parens === 0 && t.strictBrackets === true)
          throw SyntaxError(Ae("opening", "("));
        let d = Q[Q.length - 1];
        if (d && a.parens === d.parens + 1) {
          Re(Q.pop());
          continue;
        }
        R({ type: "paren", value: f, output: a.parens ? ")" : "\\)" }), ae("parens");
        continue;
      }
      if (f === "[") {
        if (t.nobracket === true || !te().includes("]")) {
          if (t.nobracket !== true && t.strictBrackets === true)
            throw SyntaxError(Ae("closing", "]"));
          f = `\\${f}`;
        } else
          fe("brackets");
        R({ type: "bracket", value: f });
        continue;
      }
      if (f === "]") {
        if (t.nobracket === true || l && l.type === "bracket" && l.value.length === 1) {
          R({ type: "text", value: f, output: `\\${f}` });
          continue;
        }
        if (a.brackets === 0) {
          if (t.strictBrackets === true)
            throw SyntaxError(Ae("opening", "["));
          R({ type: "text", value: f, output: `\\${f}` });
          continue;
        }
        ae("brackets");
        let d = l.value.slice(1);
        if (l.posix !== true && d[0] === "^" && !d.includes("/"))
          f = `/${f}`;
        if (l.value += f, ue({ value: f }), t.literalBrackets === false || G.hasRegexChars(d))
          continue;
        let O = G.escapeRegex(l.value);
        if (a.output = a.output.slice(0, -l.value.length), t.literalBrackets === true) {
          a.output += O, l.value = O;
          continue;
        }
        l.value = `(${i}${O}|${l.value})`, a.output += l.value;
        continue;
      }
      if (f === "{" && t.nobrace !== true) {
        fe("braces");
        let d = { type: "brace", value: f, output: "(", outputIndex: a.output.length, tokensIndex: a.tokens.length };
        C.push(d), R(d);
        continue;
      }
      if (f === "}") {
        let d = C[C.length - 1];
        if (t.nobrace === true || !d) {
          R({ type: "text", value: f, output: f });
          continue;
        }
        let O = ")";
        if (d.dots === true) {
          let D = s.slice(), U = [];
          for (let z = D.length - 1;z >= 0; z--) {
            if (s.pop(), D[z].type === "brace")
              break;
            if (D[z].type !== "dots")
              U.unshift(D[z].value);
          }
          O = Yr(U, t), a.backtrack = true;
        }
        if (d.comma !== true && d.dots !== true) {
          let D = a.output.slice(0, d.outputIndex), U = a.tokens.slice(d.tokensIndex);
          d.value = d.output = "\\{", f = O = "\\}", a.output = D;
          for (let z of U)
            a.output += z.output || z.value;
        }
        R({ type: "brace", value: f, output: O }), ae("braces"), C.pop();
        continue;
      }
      if (f === "|") {
        if (Q.length > 0)
          Q[Q.length - 1].conditions++;
        R({ type: "text", value: f });
        continue;
      }
      if (f === ",") {
        let d = f, O = C[C.length - 1];
        if (O && B[B.length - 1] === "braces")
          O.comma = true, d = "|";
        R({ type: "comma", value: f, output: d });
        continue;
      }
      if (f === "/") {
        if (l.type === "dot" && a.index === a.start + 1) {
          a.start = a.index + 1, a.consumed = "", a.output = "", s.pop(), l = u;
          continue;
        }
        R({ type: "slash", value: f, output: M });
        continue;
      }
      if (f === ".") {
        if (a.braces > 0 && l.type === "dot") {
          if (l.value === ".")
            l.output = _;
          let d = C[C.length - 1];
          l.type = "dots", l.output += f, l.value += f, d.dots = true;
          continue;
        }
        if (a.braces + a.parens === 0 && l.type !== "bos" && l.type !== "slash") {
          R({ type: "text", value: f, output: _ });
          continue;
        }
        R({ type: "dot", value: f, output: _ });
        continue;
      }
      if (f === "?") {
        if (!(l && l.value === "(") && t.noextglob !== true && P() === "(" && P(2) !== "?") {
          de("qmark", f);
          continue;
        }
        if (l && l.type === "paren") {
          let O = P(), D = f;
          if (l.value === "(" && !/[!=<:]/.test(O) || O === "<" && !/<([!=]|\w+>)/.test(te()))
            D = `\\${f}`;
          R({ type: "text", value: f, output: D });
          continue;
        }
        if (t.dot !== true && (l.type === "slash" || l.type === "bos")) {
          R({ type: "qmark", value: f, output: H });
          continue;
        }
        R({ type: "qmark", value: f, output: L });
        continue;
      }
      if (f === "!") {
        if (t.noextglob !== true && P() === "(") {
          if (P(2) !== "?" || !/[!=<:]/.test(P(3))) {
            de("negate", f);
            continue;
          }
        }
        if (t.nonegate !== true && a.index === 0) {
          $e();
          continue;
        }
      }
      if (f === "+") {
        if (t.noextglob !== true && P() === "(" && P(2) !== "?") {
          de("plus", f);
          continue;
        }
        if (l && l.value === "(" || t.regex === false) {
          R({ type: "plus", value: f, output: w });
          continue;
        }
        if (l && (l.type === "bracket" || l.type === "paren" || l.type === "brace") || a.parens > 0) {
          R({ type: "plus", value: f });
          continue;
        }
        R({ type: "plus", value: w });
        continue;
      }
      if (f === "@") {
        if (t.noextglob !== true && P() === "(" && P(2) !== "?") {
          R({ type: "at", extglob: true, value: f, output: "" });
          continue;
        }
        R({ type: "text", value: f });
        continue;
      }
      if (f !== "*") {
        if (f === "$" || f === "^")
          f = `\\${f}`;
        let d = Zr.exec(te());
        if (d)
          f += d[0], a.index += d[0].length;
        R({ type: "text", value: f });
        continue;
      }
      if (l && (l.type === "globstar" || l.star === true)) {
        l.type = "star", l.star = true, l.value += f, l.output = I, a.backtrack = true, a.globstar = true, W(f);
        continue;
      }
      let p = te();
      if (t.noextglob !== true && /^\([^?]/.test(p)) {
        de("star", f);
        continue;
      }
      if (l.type === "star") {
        if (t.noglobstar === true) {
          W(f);
          continue;
        }
        let d = l.prev, O = d.prev, D = d.type === "slash" || d.type === "bos", U = O && (O.type === "star" || O.type === "globstar");
        if (t.bash === true && (!D || p[0] && p[0] !== "/")) {
          R({ type: "star", value: f, output: "" });
          continue;
        }
        let z = a.braces > 0 && (d.type === "comma" || d.type === "brace"), re = Q.length && (d.type === "pipe" || d.type === "paren");
        if (!D && d.type !== "paren" && !z && !re) {
          R({ type: "star", value: f, output: "" });
          continue;
        }
        while (p.slice(0, 3) === "/**") {
          let pe = e[a.index + 4];
          if (pe && pe !== "/")
            break;
          p = p.slice(3), W("/**", 3);
        }
        let ie = Y() || a.parens > 0 && p === ")".repeat(a.parens) && !Q.some((pe) => pe.type === "negate");
        if (d.type === "bos" && Y()) {
          l.type = "globstar", l.value += f, l.output = T(t), a.output = l.output, a.globstar = true, W(f);
          continue;
        }
        if (d.type === "slash" && d.prev.type !== "bos" && !U && ie) {
          a.output = a.output.slice(0, -(d.output + l.output).length), d.output = `(?:${d.output}`, l.type = "globstar", l.output = T(t) + (t.strictSlashes ? ")" : "|$)"), l.value += f, a.globstar = true, a.output += d.output + l.output, W(f);
          continue;
        }
        if (d.type === "slash" && d.prev.type !== "bos" && p[0] === "/") {
          let pe = p[1] !== undefined ? "|$" : "";
          a.output = a.output.slice(0, -(d.output + l.output).length), d.output = `(?:${d.output}`, l.type = "globstar", l.output = `${T(t)}${M}|${M}${pe})`, l.value += f, a.output += d.output + l.output, a.globstar = true, W(f + J()), R({ type: "slash", value: "/", output: "" });
          continue;
        }
        if (d.type === "bos" && p[0] === "/") {
          l.type = "globstar", l.value += f, l.output = `(?:^|${M}|${T(t)}${M})`, a.output = l.output, a.globstar = true, W(f + J()), R({ type: "slash", value: "/", output: "" });
          continue;
        }
        a.output = a.output.slice(0, -l.output.length), l.type = "globstar", l.output = T(t), l.value += f, a.output += l.output, a.globstar = true, W(f);
        continue;
      }
      let j = { type: "star", value: f, output: I };
      if (t.bash === true) {
        if (j.output = ".*?", l.type === "bos" || l.type === "slash")
          j.output = V + j.output;
        R(j);
        continue;
      }
      if (l && (l.type === "bracket" || l.type === "paren") && t.regex === true) {
        j.output = f, R(j);
        continue;
      }
      if (a.index === a.start || l.type === "slash" || l.type === "dot") {
        if (l.type === "dot")
          a.output += ee, l.output += ee;
        else if (t.dot === true)
          a.output += q, l.output += q;
        else
          a.output += V, l.output += V;
        if (P() !== "*")
          a.output += K, l.output += K;
      }
      R(j);
    }
    while (a.brackets > 0) {
      if (t.strictBrackets === true)
        throw SyntaxError(Ae("closing", "]"));
      a.output = G.escapeLast(a.output, "["), ae("brackets");
    }
    while (a.parens > 0) {
      if (t.strictBrackets === true)
        throw SyntaxError(Ae("closing", ")"));
      a.output = G.escapeLast(a.output, "("), ae("parens");
    }
    while (a.braces > 0) {
      if (t.strictBrackets === true)
        throw SyntaxError(Ae("closing", "}"));
      a.output = G.escapeLast(a.output, "{"), ae("braces");
    }
    if (t.strictSlashes !== true && (l.type === "star" || l.type === "bracket"))
      R({ type: "maybe_slash", value: "", output: `${M}?` });
    if (a.backtrack === true) {
      a.output = "";
      for (let p of a.tokens)
        if (a.output += p.output != null ? p.output : p.value, p.suffix)
          a.output += p.suffix;
    }
    return a;
  };
  Ke.fastpaths = (e, r) => {
    let t = { ...r }, n = typeof t.maxLength === "number" ? Math.min(ke, t.maxLength) : ke, o = e.length;
    if (o > n)
      throw SyntaxError(`Input length: ${o}, exceeds maximum allowed length: ${n}`);
    e = At[e] || e;
    let { DOT_LITERAL: u, SLASH_LITERAL: s, ONE_CHAR: i, DOTS_SLASH: h, NO_DOT: N, NO_DOTS: _, NO_DOTS_SLASH: w, STAR: M, START_ANCHOR: K } = he.globChars(t.windows), g = t.dot ? _ : N, k = t.dot ? w : N, ee = t.capture ? "" : "?:", q = { negated: false, prefix: "" }, L = t.bash === true ? ".*?" : M;
    if (t.capture)
      L = `(${L})`;
    let H = (V) => {
      if (V.noglobstar === true)
        return L;
      return `(${ee}(?:(?!${K}${V.dot ? h : u}).)*?)`;
    }, ne = (V) => {
      switch (V) {
        case "*":
          return `${g}${i}${L}`;
        case ".*":
          return `${u}${i}${L}`;
        case "*.*":
          return `${g}${L}${u}${i}${L}`;
        case "*/*":
          return `${g}${L}${s}${i}${k}${L}`;
        case "**":
          return g + H(t);
        case "**/*":
          return `(?:${g}${H(t)}${s})?${k}${i}${L}`;
        case "**/*.*":
          return `(?:${g}${H(t)}${s})?${k}${L}${u}${i}${L}`;
        case "**/.*":
          return `(?:${g}${H(t)}${s})?${u}${i}${L}`;
        default: {
          let A = /^(.*?)\.(\w+)$/.exec(V);
          if (!A)
            return;
          let I = ne(A[1]);
          if (!I)
            return;
          return I + u + A[2];
        }
      }
    }, X = G.removePrefix(e, q), T = ne(X);
    if (T && t.strictSlashes !== true)
      T += `${s}?`;
    return T;
  };
  Et.exports = Ke;
});
var wt = me(function(Jn, bt) {
  var on = xt(), He = St(), Ne = Te(), un = Se(), an = (e) => e && typeof e === "object" && !Array.isArray(e), Z = (e, r, t = false) => {
    if (Array.isArray(e)) {
      let _ = e.map((M) => Z(M, r, t));
      return (M) => {
        for (let K of _) {
          let g = K(M);
          if (g)
            return g;
        }
        return false;
      };
    }
    let n = an(e) && e.tokens && e.input;
    if (e === "" || typeof e !== "string" && !n)
      throw TypeError("Expected pattern to be a non-empty string");
    let o = r || {}, u = o.windows, s = n ? Z.compileRe(e, r) : Z.makeRe(e, r, false, true), i = s.state;
    delete s.state;
    let h = () => false;
    if (o.ignore) {
      let _ = { ...r, ignore: null, onMatch: null, onResult: null };
      h = Z(o.ignore, _, t);
    }
    let N = (_, w = false) => {
      let { isMatch: M, match: K, output: g } = Z.test(_, s, r, { glob: e, posix: u }), k = { glob: e, state: i, regex: s, posix: u, input: _, output: g, match: K, isMatch: M };
      if (typeof o.onResult === "function")
        o.onResult(k);
      if (M === false)
        return k.isMatch = false, w ? k : false;
      if (h(_)) {
        if (typeof o.onIgnore === "function")
          o.onIgnore(k);
        return k.isMatch = false, w ? k : false;
      }
      if (typeof o.onMatch === "function")
        o.onMatch(k);
      return w ? k : true;
    };
    if (t)
      N.state = i;
    return N;
  };
  Z.test = (e, r, t, { glob: n, posix: o } = {}) => {
    if (typeof e !== "string")
      throw TypeError("Expected input to be a string");
    if (e === "")
      return { isMatch: false, output: "" };
    let u = t || {}, s = u.format || (o ? Ne.toPosixSlashes : null), i = e === n, h = i && s ? s(e) : e;
    if (i === false)
      h = s ? s(e) : e, i = h === n;
    if (i === false || u.capture === true)
      if (u.matchBase === true || u.basename === true)
        i = Z.matchBase(e, r, t, o);
      else
        i = r.exec(h);
    return { isMatch: Boolean(i), match: i, output: h };
  };
  Z.matchBase = (e, r, t, n = t && t.windows) => (r instanceof RegExp ? r : Z.makeRe(r, t)).test(Ne.basename(e, { windows: n }));
  Z.isMatch = (e, r, t) => Z(r, t)(e);
  Z.parse = (e, r) => {
    if (Array.isArray(e))
      return e.map((t) => Z.parse(t, r));
    return He(e, { ...r, fastpaths: false });
  };
  Z.scan = (e, r) => on(e, r);
  Z.compileRe = (e, r, t = false, n = false) => {
    if (t === true)
      return e.output;
    let o = r || {}, u = o.contains ? "" : "^", s = o.contains ? "" : "$", i = `${u}(?:${e.output})${s}`;
    if (e && e.negated === true)
      i = `^(?!${i}).*$`;
    let h = Z.toRegex(i, r);
    if (n === true)
      h.state = e;
    return h;
  };
  Z.makeRe = (e, r = {}, t = false, n = false) => {
    if (!e || typeof e !== "string")
      throw TypeError("Expected a non-empty string");
    let o = { negated: false, fastpaths: true };
    if (r.fastpaths !== false && (e[0] === "." || e[0] === "*"))
      o.output = He.fastpaths(e, r);
    if (!o.output)
      o = He(e, r);
    return Z.compileRe(o, r, t, n);
  };
  Z.toRegex = (e, r) => {
    try {
      let t = r || {};
      return new RegExp(e, t.flags || (t.nocase ? "i" : ""));
    } catch (t) {
      if (r && r.debug === true)
        throw t;
      return /$^/;
    }
  };
  Z.constants = un;
  bt.exports = Z;
});
var vt = me(function(es, Ot) {
  var fn = ["||", "&&", ";;&", ";;", ";&", "|&", "<(", ">(", "<<<", "<<-", "<<", ">>", ">&", ">|", "&>>", "&>", "<&", "<>", "&", ";", "(", ")", "|", "<", ">"], We = /[\n\r\u2028\u2029]/, ln = /[\s#!"$&'():;<=>@\\^`|~]/g;
  Ot.exports = function(r) {
    var t = false;
    return r.map(function(n) {
      if (t && typeof n === "string" && We.test(n))
        throw TypeError("a token after a `comment` must not contain line terminators");
      if (n === "")
        return "''";
      if (n && typeof n === "object") {
        if ("op" in n && n.op === "glob") {
          if (typeof n.pattern !== "string")
            throw TypeError("glob token requires a string `pattern`");
          if (We.test(n.pattern))
            throw TypeError("glob `pattern` must not contain line terminators");
          if (n.pattern === "")
            return "''";
          return n.pattern.replace(ln, "\\$&");
        }
        if ("op" in n && typeof n.op === "string") {
          if (fn.indexOf(n.op) < 0)
            throw TypeError("invalid `op` value: " + JSON.stringify(n.op));
          return n.op.replace(/[\s\S]/g, "\\$&");
        }
        if ("comment" in n && typeof n.comment === "string") {
          if (We.test(n.comment))
            throw TypeError("`comment` must not contain line terminators");
          return t = true, "#" + n.comment;
        }
        throw TypeError("unrecognized object token shape");
      }
      if (/'/.test(n) && /!/.test(n))
        return "'" + n.replace(/'/g, `'"'"'`) + "'";
      if (/["\s\\]/.test(n) && !/'/.test(n))
        return "'" + n + "'";
      if (/["'\s]/.test(n))
        return '"' + n.replace(/(["\\$`])/g, "\\$1") + '"';
      return String(n).replace(/([A-Za-z]:)?([#!"$&'()*,:;<=>?@[\\\]^`{|}~])/g, "$1\\$2");
    }).join(" ");
  };
});
var Pt = me(function(ts, Lt) {
  var Ht = "(?:" + ["\\|\\|", "\\&(?:\\&|>>?)", ";;\\&?", "[;|]\\&", "\\<\\(", "\\<\\<\\<", "\\<\\<-", "\\<\\<(?!\\()", ">>", ">[&|(]", "<[&>]", "[&;()|<>]"].join("|") + ")", Tt = new RegExp("^" + Ht + "$"), It = "|&;()<> \\t", dn = "'([^']*?)'", Nt = "(?:\\\\[\\s\\S]|[^\\\\'])*?", Ct = "\\$'" + Nt + "'", Pe = new RegExp("\\$'" + Nt + "(?:(')|\\\\?$)", "g"), pn = "abeEfnrtv", cn = `\x07\b\x1B\x1B\f
\r	\v`, hn = /^#$/, Xe = "'", kt = '"', be = "$", ge = "", $n = 4294967296;
  for (Le = 0;Le < 4; Le++)
    ge += ($n * Math.random()).toString(16);
  var Le, mn = new RegExp("^" + ge);
  function yn(e, r) {
    var t = r.lastIndex, n = [], o;
    while (o = r.exec(e))
      if (n[n.length] = o, r.lastIndex === o.index)
        r.lastIndex += 1;
    return r.lastIndex = t, n;
  }
  function gn(e, r, t) {
    var n = typeof e === "function" ? e(t) : e[t];
    if (typeof n > "u" && t != "")
      n = "";
    else if (typeof n > "u")
      n = "$";
    if (typeof n === "object")
      return r + ge + JSON.stringify(n) + ge;
    return r + n;
  }
  var _n = /\\([0-7]{1,3}|x[\dA-Fa-f]{1,2}|u[\dA-Fa-f]{1,4}|U[\dA-Fa-f]{1,8}|c(?:\\\\|[\s\S])|[abeEfnrtv\\'"?])/g;
  function xn(e, r) {
    var t = r.charAt(0);
    if (t === "c") {
      var n = r.charAt(1);
      return n === "?" ? "\u007f" : String.fromCharCode(n.charCodeAt(0) & 31);
    }
    if (t === "x" || t === "u" || t === "U") {
      var o = parseInt(r.slice(1), 16);
      if (o > 1114111)
        return e;
      return String.fromCharCode.apply(null, o > 65535 ? [55232 + (o >> 10), 56320 + (o & 1023)] : [o]);
    }
    if (t >= "0" && t <= "7")
      return String.fromCharCode(parseInt(r, 8) & 255);
    var u = pn.indexOf(r);
    return u < 0 ? r : cn.charAt(u);
  }
  function An(e) {
    return e.replace(_n, xn).split("\x00")[0];
  }
  function Rn(e, r) {
    return Pe.lastIndex = r, !!Pe.exec(e)[1];
  }
  function En(e, r, t) {
    if (!t)
      t = {};
    var n = t.escape || "\\", o = t.splitUnquoted === true ? ` 	
` : typeof t.splitUnquoted === "string" ? t.splitUnquoted : "", u = "(\\" + n + `['"$\\` + n + It + "]|\\$\\$|\\$(?!" + Ct.slice(2) + `)|[^\\s'"$` + It + "])+", s = '"(?:\\' + n + '[\\s\\S]|[^"\\' + n + '])*"', i = new RegExp(["(" + Ht + ")", "(" + Ct + "|" + u + "|" + s + "|" + dn + ")+"].join("|"), "g"), h = yn(e, i);
    if (h.length === 0)
      return [];
    if (!r)
      r = {};
    var N = false;
    return h.map(function(_) {
      var w = _[0];
      if (!w || N)
        return;
      if (Tt.test(w))
        return { op: w };
      var M = false, K = false, g = "", k = [], ee = false, q = null, L = false, H;
      function ne() {
        H += 1;
        var C, B, l = w.charAt(H);
        if (l === "{") {
          if (H += 1, w.charAt(H) === "}")
            throw Error("Bad substitution: " + w.slice(H - 2, H + 1));
          var f = 1;
          C = H;
          while (f > 0 && C < w.length) {
            if (w.charAt(C) === "{" && w.charAt(C - 1) === "$")
              f += 1;
            else if (w.charAt(C) === "}")
              f -= 1;
            C += 1;
          }
          if (f !== 0)
            throw Error("Bad substitution: " + w.slice(H));
          C -= 1, B = w.slice(H, C), H = C;
        } else if (/[*@#?$!-]/.test(l))
          B = l;
        else {
          var Y = w.slice(H);
          if (C = Y.match(/[^\w\d_]/), !C)
            B = Y, H = w.length;
          else
            B = Y.slice(0, C.index), H += C.index - 1;
        }
        return gn(r, "", B);
      }
      function X() {
        if (q === null)
          return;
        if (q === 0) {
          if (g !== "")
            k[k.length] = g, g = "";
        } else {
          k[k.length] = g, g = "";
          for (var C = 1;C < q; C += 1)
            k[k.length] = "";
        }
        q = null;
      }
      for (H = 0;H < w.length; H++) {
        var T = w.charAt(H);
        if (o && T !== be)
          X();
        if (L = L || !M && (T === "*" || T === "?"), K)
          g += T, K = false;
        else if (M)
          if (T === M)
            M = false;
          else if (M == Xe)
            g += T;
          else if (T === n)
            if (H += 1, T = w.charAt(H), T === kt || T === n || T === be)
              g += T;
            else
              g += n + T;
          else if (T === be)
            g += ne();
          else
            g += T;
        else if (T === kt || T === Xe)
          M = T, ee = true;
        else if (Tt.test(T))
          return { op: w };
        else if (hn.test(T)) {
          N = true;
          var V = { comment: e.slice(_.index + H + 1) };
          if (g.length)
            return [g, V];
          return [V];
        } else if (T === n)
          K = true;
        else if (T === be && w.charAt(H + 1) === Xe && Rn(w, H))
          X(), ee = true, g += An(w.slice(H + 2, Pe.lastIndex - 1)), H = Pe.lastIndex - 1;
        else if (T === be) {
          var A = ne();
          if (!o)
            g += A;
          else
            for (var I = 0;I < A.length; I += 1) {
              var a = A.charAt(I);
              if (o.indexOf(a) < 0)
                X(), g += a;
              else if (q === null)
                q = a === " " || a === "\t" || a === `
` ? 0 : 1;
              else if (a !== " " && a !== "\t" && a !== `
`)
                q += 1;
            }
        } else
          g += T;
      }
      if (L)
        return { op: "glob", pattern: g };
      if (o) {
        if (q !== null && q > 0) {
          k[k.length] = g, g = "";
          for (var Q = 1;Q < q; Q += 1)
            k[k.length] = "";
        }
        if (g !== "" || ee && k.length === 0)
          k[k.length] = g;
        return k;
      }
      return g;
    }).reduce(function(_, w) {
      if (typeof w > "u")
        return _;
      return [].concat(w).forEach(function(M) {
        _[_.length] = M;
      }), _;
    }, []);
  }
  Lt.exports = function(r, t, n) {
    var o = En(r, t, n);
    if (typeof t !== "function")
      return o;
    return o.reduce(function(u, s) {
      if (typeof s === "object")
        return u[u.length] = s, u;
      var i = s.split(RegExp("(" + ge + ".*?" + ge + ")", "g"));
      if (i.length === 1)
        return u[u.length] = i[0], u;
      return i.filter(Boolean).forEach(function(h) {
        u[u.length] = mn.test(h) ? JSON.parse(h.split(ge)[1]) : h;
      }), u;
    }, []);
  };
});
var Vt = typeof self < "u" && self.location && self.location.origin !== "null" ? new URL(self.location.origin + self.location.pathname + location.search) : new URL("https://github.com/cfworker");
var Yt = /^(\d\d\d\d)-(\d\d)-(\d\d)$/;
var Jt = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
var er = /^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|[+-]\d\d(?::?\d\d)?)?$/i;
var tr = /^(?=.{1,253}\.?$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*\.?$/i;
var rr = /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
var nr = /^(?:(?:[^\x00-\x20"'<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i;
var sr = /^(?:(?:https?|ftp):\/\/)(?:\S+(?::\S*)?@)?(?:(?!10(?:\.\d{1,3}){3})(?!127(?:\.\d{1,3}){3})(?!169\.254(?:\.\d{1,3}){2})(?!192\.168(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)(?:\.(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu;
var or = /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
var ur = /^(?:\/(?:[^~/]|~0|~1)*)*$/;
var ir = /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i;
var ar = /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/;
var fr = (e) => {
  if (e[0] === '"')
    return false;
  let [r, t, ...n] = e.split("@");
  if (!r || !t || n.length !== 0 || r.length > 64 || t.length > 253)
    return false;
  if (r[0] === "." || r.endsWith(".") || r.includes(".."))
    return false;
  if (!/^[a-z0-9.-]+$/i.test(t) || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(r))
    return false;
  return t.split(".").every((o) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(o));
};
var lr = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/;
var dr = /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i;
var pr = (e) => e.length > 1 && e.length < 80 && (/^P\d+([.,]\d+)?W$/.test(e) || /^P[\dYMDTHS]*(\d[.,]\d+)?[YMDHS]$/.test(e) && /^P([.,\d]+Y)?([.,\d]+M)?([.,\d]+D)?(T([.,\d]+H)?([.,\d]+M)?([.,\d]+S)?)?$/.test(e));
function le(e) {
  return e.test.bind(e);
}
var Me = { date: Je, time: et.bind(undefined, false), "date-time": $r, duration: pr, uri: gr, "uri-reference": le(rr), "uri-template": le(nr), url: le(sr), email: fr, hostname: le(tr), ipv4: le(lr), ipv6: le(dr), regex: xr, uuid: le(or), "json-pointer": le(ur), "json-pointer-uri-fragment": le(ir), "relative-json-pointer": le(ar) };
function cr(e) {
  return e % 4 === 0 && (e % 100 !== 0 || e % 400 === 0);
}
function Je(e) {
  let r = e.match(Yt);
  if (!r)
    return false;
  let t = +r[1], n = +r[2], o = +r[3];
  return n >= 1 && n <= 12 && o >= 1 && o <= (n == 2 && cr(t) ? 29 : Jt[n]);
}
function et(e, r) {
  let t = r.match(er);
  if (!t)
    return false;
  let n = +t[1], o = +t[2], u = +t[3], s = !!t[5];
  return (n <= 23 && o <= 59 && u <= 59 || n == 23 && o == 59 && u == 60) && (!e || s);
}
var hr = /t|\s/i;
function $r(e) {
  let r = e.split(hr);
  return r.length == 2 && Je(r[0]) && et(true, r[1]);
}
var mr = /\/|:/;
var yr = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
function gr(e) {
  return mr.test(e) && yr.test(e);
}
var _r = /[^\\]\\Z/;
function xr(e) {
  if (_r.test(e))
    return false;
  try {
    return new RegExp(e, "u"), true;
  } catch (r) {
    return false;
  }
}
var Ar = /^[A-Za-z]:\//;
function Ee(e = "") {
  if (!e)
    return e;
  return e.replace(/\\/g, "/").replace(Ar, (r) => r.toUpperCase());
}
var Rr = /^[/\\]{2}/;
var Er = /^[/\\](?![/\\])|^[/\\]{2}(?!\.)|^[A-Za-z]:[/\\]/;
var st = /^[A-Za-z]:$/;
var De = function(e) {
  if (e.length === 0)
    return ".";
  e = Ee(e);
  let r = e.match(Rr), t = ye(e), n = e[e.length - 1] === "/";
  if (e = ze(e, !t), e.length === 0) {
    if (t)
      return "/";
    return n ? "./" : ".";
  }
  if (n)
    e += "/";
  if (st.test(e))
    e += "/";
  if (r) {
    if (!t)
      return `//./${e}`;
    return `//${e}`;
  }
  return t && !ye(e) ? `/${e}` : e;
};
var ot = function(...e) {
  let r = "";
  for (let t of e) {
    if (!t)
      continue;
    if (r.length > 0) {
      let n = r[r.length - 1] === "/", o = t[0] === "/";
      if (n && o)
        r += t.slice(1);
      else
        r += n || o ? t : `/${t}`;
    } else
      r += t;
  }
  return De(r);
};
function br() {
  return "/";
}
var ve = function(...e) {
  e = e.map((n) => Ee(n));
  let r = "", t = false;
  for (let n = e.length - 1;n >= -1 && !t; n--) {
    let o = n >= 0 ? e[n] : br();
    if (!o || o.length === 0)
      continue;
    r = `${o}/${r}`, t = ye(o);
  }
  if (r = ze(r, !t), t && !ye(r))
    return `/${r}`;
  return r.length > 0 ? r : ".";
};
function ze(e, r) {
  let t = "", n = 0, o = -1, u = 0, s = null;
  for (let i = 0;i <= e.length; ++i) {
    if (i < e.length)
      s = e[i];
    else if (s === "/")
      break;
    else
      s = "/";
    if (s === "/") {
      if (o === i - 1 || u === 1)
        ;
      else if (u === 2) {
        if (t.length < 2 || n !== 2 || t[t.length - 1] !== "." || t[t.length - 2] !== ".") {
          if (t.length > 2) {
            let h = t.lastIndexOf("/");
            if (h === -1)
              t = "", n = 0;
            else
              t = t.slice(0, h), n = t.length - 1 - t.lastIndexOf("/");
            o = i, u = 0;
            continue;
          } else if (t.length > 0) {
            t = "", n = 0, o = i, u = 0;
            continue;
          }
        }
        if (r)
          t += t.length > 0 ? "/.." : "..", n = 2;
      } else {
        if (t.length > 0)
          t += `/${e.slice(o + 1, i)}`;
        else
          t = e.slice(o + 1, i);
        n = i - o - 1;
      }
      o = i, u = 0;
    } else if (s === "." && u !== -1)
      ++u;
    else
      u = -1;
  }
  return t;
}
var ye = function(e) {
  return Er.test(e);
};
var at = function(e) {
  let r = Ee(e).replace(/\/$/, "").split("/").slice(0, -1);
  if (r.length === 1 && st.test(r[0]))
    r[0] += "/";
  return r.join("/") || (ye(e) ? "/" : ".");
};
var ft = function(e, r) {
  let t = Ee(e).split("/"), n = "";
  for (let o = t.length - 1;o >= 0; o--) {
    let u = t[o];
    if (u) {
      n = u;
      break;
    }
  }
  return r && n.endsWith(r) ? n.slice(0, -r.length) : n;
};
var Sn = Kt(wt(), 1);
var Mt = vt();
var Dt = Pt();
var $s = Sn.default;

// node_modules/@cmodjs/core/utils/paths.js
var missingPath = /(?:^|: )(?:ENOENT|ENOTDIR)\b/;
function isMissing(error) {
  return missingPath.test(messageOf(error));
}
function ifMissing(value) {
  return (error) => {
    if (isMissing(error))
      return value;
    throw error;
  };
}
var homePrefix = /^(~|\$HOME|\$CLAUDE_CONFIG_DIR)(?=\/|$)/;
function expandHome(path, home, configRoot = `${home}/.claude`) {
  const prefix = homePrefix.exec(path)?.[0];
  if (prefix === undefined)
    return path;
  return `${prefix === "$CLAUDE_CONFIG_DIR" ? configRoot : home}${path.slice(prefix.length)}`;
}
function relativePath(base, path) {
  if (path === base)
    return "";
  const prefix = base === "/" ? "/" : `${base}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
}

// node_modules/@cmodjs/core/runtime/tool-calls.js
var reservedKeys = ["tool", "tool_use_id", "consent", "agentId"];
function toolInputOf(envelope) {
  return Object.fromEntries(Object.entries(envelope).filter(([key]) => !reservedKeys.includes(key)));
}
function toolCalls(claude, router) {
  let mainAgentType;
  const agentIds = new Map;
  const noteAgent = (e) => {
    if (e.agent_id === undefined)
      mainAgentType = e.agent_type;
  };
  router.add("classic.SessionStart", (e, next) => {
    noteAgent(e);
    return next(e);
  });
  router.add("classic.UserPromptSubmit", (e, next) => {
    noteAgent(e);
    return next(e);
  });
  router.add("tool.call", async (e, next) => {
    if (e.agentId === undefined)
      return next(e);
    agentIds.set(e.tool_use_id, e.agentId);
    try {
      return await next(e);
    } finally {
      agentIds.delete(e.tool_use_id);
    }
  });
  return {
    async agentOf(toolUseId) {
      const agentId = toolUseId === undefined ? undefined : agentIds.get(toolUseId);
      const agentType = agentId === undefined ? mainAgentType : (await claude.agent.list()).find((agent) => agent.id === agentId)?.type;
      return { ...agentId === undefined ? {} : { agentId }, ...agentType === undefined ? {} : { agentType } };
    }
  };
}

// node_modules/@cmodjs/core/runtime/before.js
var appended = [Note, Reply, Notice];
var withNote = (below, note) => {
  const fields = below ?? {};
  return note === undefined ? fields : { ...fields, additionalContext: [...fields["additionalContext"] ?? [], note] };
};
var withContext = (ran, note) => note === undefined || ran.deny !== undefined ? ran : { ...ran, context: [...ran.context ?? [], note] };
var relayTag = /^(?:<cross-session-message[^>]*>\s*)?<cmod-relay>([\s\S]*)<\/cmod-relay>(?:\s*<\/cross-session-message>[\s\S]*)?$/;
function relayOf(e) {
  const isFromCmod = e.origin.kind === "peer" && !("teammate" in e.origin) && e.origin.plugin === cmodPluginName;
  return isFromCmod ? relayTag.exec(e.text)?.[1] : undefined;
}
function installBefore({ claude, router, hooks }) {
  const { place, wants, fold, failedBefore } = hooks;
  const unlisted = new Set;
  const now = () => new Date().toISOString();
  const asked = async (event, change, decide) => await decide(event, change) ?? {};
  const message = (where, unplaced, task, isInTurn = true, agentType) => ({ type: Message, message: placedMessage(where, unplaced, task, isInTurn, agentType ?? (task === undefined ? where.agentType : where.tasks[task]?.agentType)) });
  const submitted = (e) => (where) => message(where, { id: unsavedMessage, at: now(), type: Prompt, text: e.text, from: senderOf(e.origin, false), images: [] }, undefined, false);
  const received = (e) => (where) => message(where, { id: unsavedMessage, at: now(), type: Prompt, text: e.text, from: { type: "session" }, images: [] }, agentOf(e.agentId), false);
  const refusedOnFailure = (event, change, error, next) => next.called ? undefined : failedBefore(event, change, error)?.refuse;
  const toolCalled = (e, cwd) => (where) => message(where, { id: MessageId.parse(e.tool_use_id), at: now(), type: ToolCall, callId: e.tool_use_id, name: e.tool, input: toolInputOf(e), cwd, files: noFiles }, agentOf(e.agentId));
  const cwdOf = async (agentId) => (agentId === undefined ? undefined : agentFolders.get(agentId)) ?? await claude.session.cwd();
  const startedTask = (e, where) => ({ id: unsavedTask, title: e.description, ...ownerOfSpawn(e.subagentType, where.session), model: e.model ?? e.parentModel, openedBy: e.tool_use_id, openedAt: now(), ...e.parentAgentId === undefined ? {} : { parent: AgentId.parse(e.parentAgentId) }, context: where.context });
  const refusedOffer = async (kind, name, agentId, signal) => {
    if (!await wants(Offer))
      return;
    const where = await place();
    const task = agentOf(agentId);
    const agentType = task === undefined ? where.agentType : where.tasks[task]?.agentType;
    const offer = { session: where.session, ...task === undefined ? {} : { task }, ...agentType === undefined ? {} : { agentType }, kind, name };
    return (await asked(Offer, { type: Offer, offer }, fold(signal))).refuse;
  };
  const withOfferedSkills = async (e, signal) => {
    if (e.type !== "skill_listing" || !await wants(Offer))
      return e;
    const entries = skillEntriesOf(e.text);
    const refused = await Promise.all(entries.map(({ name }) => name === undefined ? undefined : refusedOffer("skill", name, e.agentId, signal)));
    return { ...e, text: entries.filter((_entry, index) => refused[index] === undefined).map(({ lines }) => lines.join(`
`)).join(`
`) };
  };
  const attachmentOf = (e) => {
    if (e.type === "nested_memory")
      return { event: InstructionFile, found: { id: unsavedMessage, at: now(), type: InstructionFile, path: instructionPathOf(e.text), text: e.text, isRule: isRulePath(instructionPathOf(e.text)) } };
    const attachmentType = attachmentTypeOf(e.type);
    return attachmentType === undefined ? undefined : { event: AttachedFile, found: { id: unsavedMessage, at: now(), type: AttachedFile, path: attachedPathOf(e.text), attachmentType, text: e.text } };
  };
  const contextClosed = (e) => (where) => {
    const task = e.agentId === undefined ? undefined : where.tasks[e.agentId];
    return e.agentId !== undefined && task === undefined ? undefined : { type: ContextEnd, context: closingContext(where, task, now()) };
  };
  const turnEnded = (turn, isAfterRefusal = false) => turn === undefined ? undefined : { type: TurnEnd2, turn: { ...turn, closedAt: now(), ...isAfterRefusal ? { isAfterRefusal } : {} } };
  const titles = new Map;
  const delivered = new Set;
  const spawned = new Map;
  const startedBy = new Map;
  const startingSpawn = (agentId, agentType) => {
    const known = startedBy.get(agentId);
    if (known !== undefined)
      return known;
    const waiting = [...spawned].filter(([call, spawn]) => spawn.agentType === agentType && ![...startedBy.values()].includes(call));
    return waiting.length === 1 ? waiting[0]?.[0] : undefined;
  };
  const agentFolders = new Map;
  const askedAtStop = (change, signal) => new Promise((resolve, reject) => {
    if (signal.aborted)
      return resolve({});
    const cancelled = () => resolve({});
    signal.addEventListener("abort", cancelled, { once: true });
    asked(TurnEnd2, change, fold(signal)).then(resolve, reject).finally(() => signal.removeEventListener("abort", cancelled));
  });
  const answeredStop = (below, answer, signal) => {
    if (signal.aborted)
      return below;
    return answer.refuse === undefined ? withNote(below, answer.note) : { ...below, block: answer.refuse };
  };
  const toolResultHook = (isFailure) => async (e, next) => {
    if (!await wants(ToolResult))
      return next(e);
    const where = await place();
    const name = String(e["tool_name"]);
    const callId = String(e["tool_use_id"]);
    const input = typeof e["tool_input"] === "object" && e["tool_input"] !== null ? e["tool_input"] : {};
    const task = typeof e["agent_id"] === "string" ? AgentId.parse(e["agent_id"]) : undefined;
    const result = { id: MessageId.parse(callId), at: now(), type: ToolResult, callId, name, input, cwd: String(e["cwd"]), files: noFiles, output: isFailure ? e["error"] : e["tool_response"], images: [], loadedTools: [], isError: isFailure };
    const answer = await asked(ToolResult, message(where, result, task), fold(next.signal));
    const below = await next(e);
    const rewritten = answer.output === undefined || isFailure ? {} : name.startsWith("mcp__") ? { updatedMCPToolOutput: answer.output } : { updatedToolOutput: answer.output };
    const failed = answer.isError === true && !isFailure ? { block: answer.note === undefined ? `${name} failed.` : untagged(answer.note) } : {};
    return { ...withNote(below, answer.isError === true ? undefined : answer.note), ...rewritten, ...failed };
  };
  const added = [
    router.add("prompt.submit", async (e, next) => {
      if (delivered.delete(e.text) || !await wants(Prompt))
        return next(e);
      const answer = await asked(Prompt, submitted(e)(await place()), fold(next.signal));
      if (answer.refuse !== undefined)
        return { drop: answer.refuse };
      const text = answer.text ?? e.text;
      if (answer.title !== undefined)
        titles.set(text, answer.title);
      const context = answer.note === undefined ? e.context : [...e.context ?? [], answer.note];
      const ran = await next({ ...e, text, ...context === undefined ? {} : { context } });
      const passed = titles.get(text);
      if (passed !== undefined && (("drop" in ran) || ran.text !== text)) {
        titles.delete(text);
        if (!("drop" in ran) && typeof ran.text === "string")
          titles.set(ran.text, passed);
      }
      return ran;
    }, (e, error, next) => {
      const refusal = refusedOnFailure(Prompt, submitted(e), error, next);
      return refusal === undefined ? undefined : { drop: refusal };
    }),
    router.add("classic.UserPromptSubmit", async (e, next) => {
      const named = titles.get(e.prompt);
      titles.delete(e.prompt);
      const below = await next(e);
      return named === undefined ? below : { ...below, sessionTitle: named };
    }),
    router.add("classic.PostToolUse", toolResultHook(false)),
    router.add("classic.PostToolUseFailure", toolResultHook(true)),
    router.add("session.receive", async (e, next) => {
      if (!await wants(Prompt) || relayOf(e) !== undefined)
        return next(e);
      const answer = await asked(Prompt, received(e)(await place()), fold(next.signal));
      if (answer.refuse !== undefined)
        return { consumed: answer.refuse };
      if (e.agentId === undefined)
        delivered.add(answer.text ?? e.text);
      if (e.agentId === undefined && answer.title !== undefined)
        titles.set(answer.text ?? e.text, answer.title);
      return next(answer.text === undefined ? e : { ...e, text: answer.text });
    }, (e, error, next) => {
      const refusal = relayOf(e) === undefined ? refusedOnFailure(Prompt, received(e), error, next) : undefined;
      return refusal === undefined ? undefined : { consumed: refusal };
    }),
    router.add("skill.prompt", async (e, next) => {
      if (!await wants(Skill))
        return next(e);
      const where = await place();
      const answer = await asked(Skill, message(where, { id: unsavedMessage, at: now(), type: Skill, name: e.skill, text: e.text }, undefined), fold(next.signal));
      return answer.text === undefined ? next(e) : { text: answer.text };
    }),
    router.add("prompt.attachment", async (given, next) => {
      const e = await withOfferedSkills(given, next.signal);
      const attachment = attachmentOf(e);
      if (attachment === undefined || !await wants(attachment.event))
        return next(e);
      const answer = await asked(attachment.event, message(await place(), attachment.found, agentOf(e.agentId)), fold(next.signal));
      if (answer.refuse !== undefined)
        return { text: null };
      return answer.text === undefined ? next(e) : { text: answer.text };
    }, (e, error, next) => {
      const attachment = attachmentOf(e);
      const refusal = attachment === undefined ? undefined : refusedOnFailure(attachment.event, (where) => message(where, attachment.found, agentOf(e.agentId)), error, next);
      return refusal === undefined ? undefined : { text: null };
    }),
    router.add("session.append", async (e, next) => {
      if (e.door === "queue")
        return next(e);
      const wanted = new Set((await Promise.all(appended.map(async (event) => await wants(event) ? [event] : []))).flat());
      if (wanted.size === 0)
        return next(e);
      const row = rowOfAppend({ uuid: e.uuid, door: e.door, origin: e.origin, message: e.message }, now(), "");
      const found = messagesOf(row, e.agentId !== undefined);
      if (!found.some((each) => wanted.has(each.type)))
        return next(e);
      const where = await place();
      const texts = new Map;
      const decide = fold(next.signal);
      for (const [part, unplaced] of found.entries()) {
        const event = appended.find((each) => each === unplaced.type);
        if (event === undefined || !wanted.has(event))
          continue;
        const answer = await asked(event, message(where, unplaced, agentOf(e.agentId)), decide);
        if (answer.text !== undefined)
          texts.set(part, answer.text);
      }
      return next(texts.size === 0 ? e : { ...e, message: { ...e.message, content: withTexts(row, texts) } });
    }),
    router.add("tool.offer", async (e, next) => {
      if (e.for === "call")
        return next(e);
      const answer = await refusedOffer("tool", e.tool, e.agentId, next.signal) === undefined ? await next(e) : { isOffered: false };
      return unlisted.has(e.agentId ?? "") ? { ...answer, breakPromptCache: true } : answer;
    }, (e, _error, next) => next(e)),
    router.add("turn.complete", async (e, next) => {
      unlisted.delete(e.agentId ?? "");
      return next(e);
    }),
    router.add("agent.offer", async (e, next) => await refusedOffer("agentType", e.agent, undefined, next.signal) === undefined ? next(e) : { isOffered: false }, (e, _error, next) => next(e)),
    router.add("tool.call", async (e, next) => {
      const skill = e.tool === "Skill" ? toolInputOf(e)["skill"] : undefined;
      const skillRefusal = typeof skill === "string" ? await refusedOffer("skill", skill, e.agentId, next.signal) : undefined;
      if (skillRefusal !== undefined)
        return { deny: skillRefusal };
      const toolRefusal = await refusedOffer("tool", e.tool, e.agentId, next.signal);
      if (toolRefusal !== undefined)
        return { deny: toolRefusal };
      if (!await wants(ToolCall))
        return next(e);
      const where = await place();
      const answer = await asked(ToolCall, toolCalled(e, await cwdOf(e.agentId))(where), fold(next.signal));
      if (answer.refuse !== undefined)
        return { deny: answer.refuse };
      if (answer.result !== undefined)
        return withContext({ result: answer.result }, answer.note);
      if (answer.input === undefined)
        return withContext(await next(e), answer.note);
      const input = toolInputOf(e);
      const reserved = Object.fromEntries(Object.entries(e).filter(([key]) => !(key in input)));
      return withContext(await next({ ...reserved, ...answer.input }), answer.note);
    }, async (e, error, next) => {
      const refusal = refusedOnFailure(ToolCall, toolCalled(e, await cwdOf(e.agentId)), error, next);
      return refusal === undefined ? undefined : { deny: refusal };
    }),
    router.add("agent.spawn", async (e, next) => {
      const agentRefusal = await refusedOffer("agentType", e.subagentType, e.parentAgentId, next.signal);
      if (agentRefusal !== undefined)
        return { deny: agentRefusal };
      spawned.set(e.tool_use_id, { prompt: e.prompt, agentType: e.subagentType });
      const start = async (args) => {
        const started = await next(args);
        if (started.agentId === undefined)
          spawned.delete(e.tool_use_id);
        else if (spawned.has(e.tool_use_id))
          startedBy.set(started.agentId, e.tool_use_id);
        const folder = args.isTeammate === true ? undefined : args.cwd ?? (args.parentAgentId === undefined ? undefined : agentFolders.get(args.parentAgentId));
        if (started.agentId !== undefined && folder !== undefined)
          agentFolders.set(started.agentId, ve(await claude.session.cwd(), folder));
        return started;
      };
      if (!await wants(SubagentStart))
        return start(e);
      const task = startedTask(e, await place());
      const answer = await asked(SubagentStart, { type: SubagentStart, task }, fold(next.signal));
      if (answer.refuse !== undefined) {
        spawned.delete(e.tool_use_id);
        return { deny: answer.refuse };
      }
      if (e.workflow !== undefined)
        return start(e);
      const isFork = task.forkedFrom !== undefined;
      const { agentType, model, cwd } = (isFork ? undefined : answer.owner) ?? {};
      const isAsync = isFork ? undefined : answer.isAsync;
      const answered = {
        ...e,
        ...answer.prompt === undefined ? {} : { prompt: answer.prompt },
        ...answer.title === undefined ? {} : { description: answer.title },
        ...agentType === undefined ? {} : { subagentType: agentType },
        ...model === undefined ? {} : { model },
        ...cwd === undefined ? {} : { cwd },
        ...isAsync === undefined ? {} : { background: isAsync }
      };
      spawned.set(e.tool_use_id, { prompt: answered.prompt, agentType: answered.subagentType });
      return start(answered);
    }, (e, error, next) => {
      const refusal = refusedOnFailure(SubagentStart, (where) => ({ type: SubagentStart, task: startedTask(e, where) }), error, next);
      if (refusal === undefined)
        return;
      spawned.delete(e.tool_use_id);
      return { deny: refusal };
    }),
    router.add("classic.SubagentStart", async (e, next) => {
      const where = await place();
      const openedBy = where.tasks[e.agent_id]?.openedBy ?? startingSpawn(e.agent_id, e.agent_type);
      const prompt = openedBy === undefined ? undefined : spawned.get(openedBy)?.prompt;
      if (openedBy !== undefined)
        spawned.delete(openedBy);
      startedBy.delete(e.agent_id);
      if (!await wants(Prompt))
        return next(e);
      const open = where.taskTurns[e.agent_id]?.prompt;
      const text = open?.text ?? prompt;
      if (text === undefined)
        return next(e);
      const answer = await asked(Prompt, message(where, { id: open?.id ?? unsavedMessage, at: now(), type: Prompt, text, from: open?.from ?? { type: Subagent }, images: open?.images ?? [] }, AgentId.parse(e.agent_id), false, where.tasks[e.agent_id]?.agentType ?? e.agent_type), fold(next.signal));
      return withNote(await next(e), answer.note);
    }),
    router.add("classic.SubagentStop", async (e, next) => {
      const stopped = (answer) => {
        if (answer.block === undefined)
          agentFolders.delete(e.agent_id);
        return answer;
      };
      if (next.signal.aborted || !await wants(TurnEnd2))
        return stopped(await next(e));
      const change = turnEnded((await place()).taskTurns[e.agent_id], e.stop_hook_active);
      if (change === undefined)
        return stopped(await next(e));
      const answer = await askedAtStop(change, next.signal);
      return stopped(answeredStop(await next(e), answer, next.signal));
    }, async (e, error, next) => {
      const refusal = refusedOnFailure(TurnEnd2, (where) => turnEnded(where.taskTurns[e.agent_id], e.stop_hook_active), error, next);
      return refusal === undefined ? undefined : { ...await next(e), block: refusal };
    }),
    router.add("classic.Stop", async (e, next) => {
      if (next.signal.aborted || !await wants(TurnEnd2))
        return next(e);
      const change = turnEnded((await place()).turn, e.stop_hook_active);
      if (change === undefined)
        return next(e);
      const answer = await askedAtStop(change, next.signal);
      return answeredStop(await next(e), answer, next.signal);
    }, async (e, error, next) => {
      const refusal = refusedOnFailure(TurnEnd2, (where) => turnEnded(where.turn, e.stop_hook_active), error, next);
      return refusal === undefined ? undefined : { ...await next(e), block: refusal };
    }),
    router.add("session.compact", async (e, next) => {
      if (!await wants(ContextEnd) || e.trigger === "precompute")
        return next(e);
      const change = contextClosed(e)(await place());
      if (change === undefined)
        return next(e);
      const answer = await asked(ContextEnd, change, fold(next.signal));
      if (answer.refuse !== undefined)
        return { skip: answer.refuse };
      return answer.summary === undefined ? next(e) : { messages: [{ role: "user", text: answer.summary, toolUses: [] }] };
    }, (e, error, next) => {
      const refusal = e.trigger === "precompute" ? undefined : refusedOnFailure(ContextEnd, contextClosed(e), error, next);
      return refusal === undefined ? undefined : { skip: refusal };
    })
  ];
  return {
    remove: () => added.forEach((each) => each.remove()),
    invalidateOffers: (agentIds, breakPromptCache) => {
      if (breakPromptCache)
        for (const agentId of ["", ...agentIds])
          unlisted.add(agentId);
      claude.ui.invalidate("tool.offer");
      for (const agentId of agentIds)
        claude.ui.invalidate("tool.offer", { agentId });
    }
  };
}
function closingContext(where, task, closedAt) {
  return task === undefined ? { number: where.context, openedAt: where.contextOpenedAt, closedAt } : { number: task.context, openedAt: task.contextOpenedAt ?? task.openedAt, closedAt, task: task.id };
}
function withAnswer(change, answer) {
  if (change.type === Message && answer.output !== undefined && change.message.type === ToolResult)
    return { ...change, message: { ...change.message, output: answer.output } };
  if (change.type === Message && answer.text !== undefined)
    return { ...change, message: { ...change.message, text: answer.text } };
  if (change.type === Message && answer.input !== undefined && change.message.type === ToolCall)
    return { ...change, message: { ...change.message, input: answer.input } };
  if (change.type === Mail)
    return answer.text === undefined ? change : { ...change, mail: { ...change.mail, text: answer.text } };
  if (change.type === SubagentStart) {
    const { agentType, model } = answer.owner ?? {};
    return { ...change, task: { ...change.task, ...answer.title === undefined ? {} : { title: answer.title }, ...agentType === undefined ? {} : { agentType }, ...model === undefined ? {} : { model } } };
  }
  return change;
}
var methodOf = (prefix, event) => `${prefix}${Object.entries(sessionEvents).find(([, each]) => each === event)?.[0] ?? event}`;
var beforeAnswerKeys = {
  prompt: ["text", "note", "title", "refuse"],
  note: ["text"],
  skill: ["text"],
  instructionFile: ["text", "refuse"],
  attachedFile: ["text", "refuse"],
  reply: ["text"],
  toolCall: ["input", "result", "refuse", "note"],
  toolResult: ["output", "isError", "note"],
  notice: ["text"],
  taskStart: ["prompt", "title", "owner", "isAsync", "refuse"],
  turnEnd: ["refuse", "note"],
  contextEnd: ["refuse", "summary"],
  mail: ["text", "session", "refuse"],
  offer: ["refuse"]
};
function foldBefore(event, change, askers, report) {
  return foldAnswers(methodOf("before", event), beforeAnswerKeys[event], ["refuse", "result", "session"], change, askers, report, withAnswer);
}
function takenAnswer(method, takes, answer) {
  if (answer === undefined || answer === null || answer === false)
    return;
  if (typeof answer !== "object" || Array.isArray(answer))
    throw new Error(`it answered ${JSON.stringify(answer)}, but ${method} takes an object or nothing: ${takes.map((key) => `{ ${key} }`).join(", ") || "no answer"}.`);
  const unread = Object.keys(answer).filter((key) => !takes.includes(key));
  if (unread.length > 0)
    throw new Error(`it answered ${unread.join(" and ")}, which ${method} does not take. It takes ${takes.map((key) => `{ ${key} }`).join(", ") || "no answer"}.`);
  return answer;
}
async function foldAnswers(method, takes, ends, change, askers, report, applied = (same) => same) {
  let latest = change;
  let result;
  for (const ask of askers) {
    try {
      const answer = takenAnswer(method, takes, await ask(latest));
      if (typeof answer !== "object" || answer === null)
        continue;
      const given = answer;
      const notes = [result?.["note"], given["note"]].filter((note) => typeof note === "string");
      result = { ...result, ...given, ...notes.length === 0 ? {} : { note: notes.join(`

`) } };
      if (ends.some((key) => given[key] !== undefined))
        return result;
      latest = applied(latest, answer);
    } catch (error) {
      report(error);
    }
  }
  return result;
}
function skillEntriesOf(text) {
  const entries = [{ lines: [] }];
  for (const line of text.split(`
`)) {
    const name = /^- ([^\s:(]+)(?: \([^)]*\))?:/.exec(line)?.[1];
    if (name !== undefined)
      entries.push({ name, lines: [line] });
    else
      entries.at(-1)?.lines.push(line);
  }
  return entries.filter(({ name, lines }) => name !== undefined || lines.length > 0);
}

// node_modules/@cmodjs/core/runtime/device.js
var cmodAppId = "1fd8a8ee972047c4a89640fd51048522";
var sha256Block = 64;
var systems = { Darwin: "darwin", Linux: "linux" };
var machines = { arm64: "arm64", aarch64: "arm64", x86_64: "x64", amd64: "x64" };
var platformUuid = /"IOPlatformUUID" = "([0-9A-Fa-f-]{36})"/;
var machineId = /^[0-9a-f]{32}$/;
var machineIdFiles = ["/etc/machine-id", "/var/lib/dbus/machine-id"];

class MissingMachineId extends Error {
}
async function readDevice(claude, store) {
  const text = await claude.fs.read(devicePath(store)).catch(ifMissing(undefined));
  return (text === undefined ? undefined : storedDevice(text)) ?? measureDevice(claude);
}
function storedDevice(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError)
      return;
    throw error;
  }
  if (!isObject(value))
    return;
  const { id, name, os, arch } = value;
  const isDevice = typeof id === "string" && machineId.test(id) && typeof name === "string" && Object.values(systems).includes(os) && Object.values(machines).includes(arch);
  return isDevice ? { id: DeviceId.parse(id), name, os, arch } : undefined;
}
async function measureDevice(claude) {
  const output = async (argv) => {
    const { exitCode, stdout, stderr } = await claude.process.run(argv);
    if (exitCode !== 0)
      throw new Error(`cmod could not read this computer: ${argv.join(" ")} ${formatExit(exitCode, stderr)}`);
    return stdout.trim();
  };
  const [system = "", node = "", machine = ""] = (await output(["uname", "-snm"])).split(/\s+/);
  const os = systems[system];
  const arch = machines[machine];
  if (os === undefined)
    throw new Error(`cmod reads the device of macOS and Linux, and this computer runs ${system}.`);
  if (arch === undefined)
    throw new Error(`cmod reads the device of arm64 and x64 computers, and this one is ${machine}.`);
  if (os === "linux")
    return { id: DeviceId.parse(await appSpecific(await linuxMachineId(claude.fs))), name: node, os, arch };
  const [platform, name] = await Promise.all([output(["ioreg", "-rd1", "-c", "IOPlatformExpertDevice"]), output(["scutil", "--get", "LocalHostName"])]);
  const uuid = platformUuid.exec(platform)?.[1];
  if (uuid === undefined)
    throw new Error("cmod could not read this computer: ioreg -rd1 -c IOPlatformExpertDevice names no IOPlatformUUID.");
  return { id: DeviceId.parse(await appSpecific(uuid.replaceAll("-", "").toLowerCase())), name, os, arch };
}
async function linuxMachineId(fs) {
  for (const path of machineIdFiles) {
    const id = (await fs.read(path).catch(ifMissing(""))).trim();
    if (machineId.test(id))
      return id;
  }
  throw new MissingMachineId(`cmod could not read this computer: neither ${machineIdFiles.join(" nor ")} holds a machine id.`);
}
async function appSpecific(machine) {
  if (!machineId.test(machine))
    throw new Error("cmod could not read this computer: its machine id is not 32 hex digits.");
  const id = (await hmacSha256(bytesOf(machine), bytesOf(cmodAppId))).slice(0, 16);
  id[6] = (id[6] ?? 0) & 15 | 64;
  id[8] = (id[8] ?? 0) & 63 | 128;
  return [...id].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function hmacSha256(key, message) {
  const sha256 = async (...parts) => new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(parts.flatMap((part) => [...part]))));
  const padded = new Uint8Array(sha256Block);
  padded.set(key);
  return sha256(padded.map((byte) => byte ^ 92), await sha256(padded.map((byte) => byte ^ 54), message));
}
function bytesOf(hex) {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

// node_modules/@cmodjs/core/runtime/claude-code-process.js
function processOf(data) {
  if (data.process === undefined)
    return;
  const { pid, startedAt } = data.process;
  const jobs = data.process.jobs ?? [];
  return {
    id: data.process.id ?? ProcessId.of(pid, startedAt),
    pid,
    startedAt,
    status: data.process.status ?? "starting",
    ...data.process.statusSince === undefined ? {} : { statusSince: data.process.statusSince },
    jobs,
    hasBackgroundWork: jobs.length > 0 || data.process.hasBackgroundWork === true,
    runner: data.process.runner ?? { kind: "detached" },
    isOwned: data.process.isOwned === true
  };
}

// node_modules/@cmodjs/core/runtime/release-policy.js
var defaultReleasePolicy = { idleAfterMs: 120000, holdWhileShownMs: 90000, maxBackgroundHoldMs: 14400000 };
function withRelease(global, override) {
  return { ...global, ...override };
}

// node_modules/@cmodjs/core/utils/parse-shell.js
var markerPattern = /\u0001(\d+)\u0001/g;
var descriptorPattern = /[0-9]+(?=[<>])/y;
var assignmentPattern = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;
var dynamicPattern = /[$`]/;
var homePrefix2 = /^\$HOME(?=\/|$)/;
var clusterPattern = /^-[A-Za-z0-9]{2,}$/;
var separators = ";&|()<>";
var redirectOperators = new Set([">", ">>", ">|", "&>", "&>>", ">&", "<", "<>", "<&", "<<<"]);
var writeRedirects = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);
var sequenceOperators = new Set([";", "&", "&&", "||", "|", "|&"]);
var casePatternStarts = new Set([";;", ";&", ";;&"]);
var reservedWords = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "esac", "{", "}", "!"]);
var shells = new Set(["sh", "bash", "zsh"]);
var findActions = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
var gitValuedOptions = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"]);
var nonGetoptPrograms = new Set([
  "find",
  "java",
  "javac",
  "go",
  "gcc",
  "g++",
  "clang",
  "clang++",
  "swift",
  "swiftc",
  "xcodebuild",
  "xcrun",
  "ffmpeg",
  "ffprobe",
  "openssl",
  "plutil",
  "defaults",
  "security",
  "codesign"
]);
var grep = {
  valued: "efmABCdD",
  longValued: ["--regexp", "--file", "--max-count", "--after-context", "--before-context", "--context", "--directories", "--devices", "--binary-files", "--label", "--include", "--exclude", "--exclude-dir", "--exclude-from"],
  scriptOptions: ["-e", "-f", "--regexp", "--file"]
};
var awk = {
  valued: "fFvi",
  longValued: ["--file", "--field-separator", "--assign", "--include", "--source"],
  scriptOptions: ["-f", "--file", "--source"],
  takesAssignments: true,
  inPlaceOptions: ["-i", "--include"]
};
var sed = {
  valued: "efl",
  optional: "iI",
  longValued: ["--expression", "--file", "--line-length"],
  scriptOptions: ["-e", "-f", "--expression", "--file"],
  inPlaceOptions: ["-i", "-I", "--in-place"]
};
var perl = {
  valued: "eEIMmF",
  optional: "ixdDC",
  scriptOptions: ["-e", "-E"],
  inPlaceOptions: ["-i"]
};
var fileWriters = new Map([
  ["tee", {}],
  ["rm", {}],
  ["touch", { valued: "drt", longValued: ["--date", "--reference", "--time"] }],
  ["truncate", { valued: "sr", longValued: ["--size", "--reference"] }]
]);
var copyTarget = { valued: "tS", longValued: ["--target-directory", "--suffix"], targetOptions: ["-t", "--target-directory"] };
var copyPrograms = new Map([
  ["cp", { ...copyTarget, sources: "reads" }],
  ["mv", { ...copyTarget, sources: "writes" }],
  ["ln", { ...copyTarget, sources: undefined, linksHere: true }],
  ["rsync", {
    valued: "efBTM",
    longValued: [
      "--rsh",
      "--rsync-path",
      "--filter",
      "--exclude",
      "--include",
      "--exclude-from",
      "--include-from",
      "--files-from",
      "--temp-dir",
      "--compare-dest",
      "--copy-dest",
      "--link-dest",
      "--backup-dir",
      "--suffix",
      "--chmod",
      "--chown",
      "--usermap",
      "--groupmap",
      "--timeout",
      "--contimeout",
      "--bwlimit",
      "--log-file",
      "--log-file-format",
      "--out-format",
      "--password-file",
      "--port",
      "--sockopts",
      "--max-size",
      "--min-size",
      "--max-delete",
      "--partial-dir",
      "--block-size",
      "--modify-window",
      "--iconv",
      "--checksum-choice",
      "--compress-choice",
      "--compress-level",
      "--remote-option",
      "--info",
      "--debug",
      "--address",
      "--write-batch",
      "--only-write-batch",
      "--read-batch",
      "--protocol",
      "--skip-compress"
    ],
    sources: "reads",
    skipsRemote: true
  }]
]);
var fetchers = new Map([
  ["curl", {
    valued: "AbcCdDeEFHKmoPQrTtuUwxXyYz",
    longValued: [
      "--url",
      "--data",
      "--data-raw",
      "--data-binary",
      "--data-urlencode",
      "--data-ascii",
      "--json",
      "--form",
      "--form-string",
      "--header",
      "--proxy-header",
      "--user",
      "--user-agent",
      "--referer",
      "--output",
      "--output-dir",
      "--cookie",
      "--cookie-jar",
      "--request",
      "--proxy",
      "--proxy-user",
      "--preproxy",
      "--noproxy",
      "--max-time",
      "--connect-timeout",
      "--retry",
      "--retry-delay",
      "--retry-max-time",
      "--range",
      "--continue-at",
      "--upload-file",
      "--write-out",
      "--cert",
      "--cert-type",
      "--key",
      "--key-type",
      "--cacert",
      "--capath",
      "--ciphers",
      "--config",
      "--dump-header",
      "--interface",
      "--limit-rate",
      "--max-filesize",
      "--max-redirs",
      "--resolve",
      "--connect-to",
      "--oauth2-bearer",
      "--aws-sigv4",
      "--unix-socket",
      "--abstract-unix-socket",
      "--variable",
      "--url-query",
      "--trace",
      "--trace-ascii",
      "--stderr",
      "--keepalive-time",
      "--local-port",
      "--dns-servers",
      "--doh-url",
      "--quote",
      "--telnet-option",
      "--time-cond",
      "--speed-limit",
      "--speed-time",
      "--etag-save",
      "--etag-compare",
      "--hsts",
      "--alt-svc",
      "--mail-from",
      "--mail-rcpt",
      "--mail-auth",
      "--pass",
      "--proto",
      "--proto-redir",
      "--pubkey",
      "--socks4",
      "--socks4a",
      "--socks5",
      "--socks5-hostname"
    ]
  }],
  ["wget", {
    valued: "aoeiBtOTwQPlARDIXU",
    longValued: [
      "--output-file",
      "--append-output",
      "--execute",
      "--input-file",
      "--base",
      "--tries",
      "--output-document",
      "--timeout",
      "--dns-timeout",
      "--connect-timeout",
      "--read-timeout",
      "--wait",
      "--waitretry",
      "--quota",
      "--limit-rate",
      "--directory-prefix",
      "--level",
      "--accept",
      "--reject",
      "--domains",
      "--exclude-domains",
      "--include-directories",
      "--exclude-directories",
      "--user-agent",
      "--header",
      "--user",
      "--password",
      "--http-user",
      "--http-password",
      "--post-data",
      "--post-file",
      "--body-data",
      "--body-file",
      "--method",
      "--referer",
      "--load-cookies",
      "--save-cookies",
      "--certificate",
      "--private-key",
      "--ca-certificate",
      "--ca-directory",
      "--bind-address",
      "--cut-dirs",
      "--default-page",
      "--restrict-file-names",
      "--local-encoding",
      "--remote-encoding"
    ]
  }]
]);
var su = { valued: "cgGsw", longValued: ["--command", "--session-command", "--group", "--supp-group", "--shell", "--whitelist-environment"] };
var suCodeOptions = ["-c", "--command", "--session-command"];
var fileReaders = new Map([
  ["cat", {}],
  ["head", { valued: "nc", longValued: ["--lines", "--bytes"] }],
  ["tail", { valued: "ncbs", longValued: ["--lines", "--bytes", "--pid", "--sleep-interval", "--max-unchanged-stats"] }],
  ["less", { valued: "bhjkoOpPtTxyz" }],
  ["grep", grep],
  ["egrep", grep],
  ["fgrep", grep],
  ["rg", {
    valued: "efgtTmABCjMrEd",
    longValued: ["--regexp", "--file", "--glob", "--iglob", "--type", "--type-not", "--type-add", "--max-count", "--after-context", "--before-context", "--context", "--threads", "--max-columns", "--replace", "--encoding", "--max-depth", "--max-filesize", "--sort", "--sortr", "--pre", "--pre-glob", "--engine", "--ignore-file", "--path-separator", "--context-separator", "--field-match-separator", "--field-context-separator"],
    scriptOptions: ["-e", "-f", "--regexp", "--file"]
  }],
  ["awk", awk],
  ["gawk", awk],
  ["sed", sed],
  ["gsed", sed]
]);
var wrappers = new Map([
  ["sudo", {
    valued: "CDghpRrTtUu",
    longValued: ["--close-from", "--chdir", "--group", "--host", "--prompt", "--chroot", "--role", "--type", "--command-timeout", "--other-user", "--user"],
    stops: ["-e", "--edit", "-l", "--list", "-v", "--validate", "-V", "--version", "-K", "--remove-timestamp"],
    folderOptions: ["-D", "--chdir"],
    takesAssignments: true
  }],
  ["env", {
    valued: "aCPSu",
    longValued: ["--argv0", "--chdir", "--split-string", "--unset"],
    folderOptions: ["-C", "--chdir"],
    codeOptions: ["-S", "--split-string"],
    takesAssignments: true
  }],
  ["doas", { valued: "aCu", stops: ["-C", "-L"] }],
  ["timeout", { valued: "ks", longValued: ["--kill-after", "--signal"], leadingOperands: 1 }],
  ["flock", { valued: "wEc", longValued: ["--timeout", "--wait", "--conflict-exit-code", "--command"], codeOptions: ["-c", "--command"], leadingOperands: 1 }],
  ["stdbuf", { valued: "ioe", longValued: ["--input", "--output", "--error"] }],
  ["watch", { valued: "nq", optional: "d", longValued: ["--interval", "--equexit"], shellUnless: ["-x", "--exec"] }],
  ["nohup", {}],
  ["nice", { valued: "n", longValued: ["--adjustment"] }],
  ["time", { valued: "fo", longValued: ["--format", "--output"] }],
  ["exec", { valued: "a" }],
  ["command", { stops: ["-v", "-V"] }],
  ["xargs", {
    valued: "aEdILnPs",
    optional: "eil",
    longValued: ["--arg-file", "--delimiter", "--max-args", "--max-chars", "--max-procs", "--process-slot-var"]
  }]
]);
var inlineCodeFlags = new Map([
  ["python", ["-c"]],
  ["python2", ["-c"]],
  ["python3", ["-c"]],
  ["node", ["-e", "--eval", "-p", "--print"]],
  ["bun", ["-e", "--eval", "-p", "--print"]],
  ["deno", ["eval"]],
  ["ruby", ["-e"]],
  ["perl", ["-e", "-E"]],
  ["php", ["-r"]],
  ["lua", ["-e"]],
  ["osascript", ["-e"]]
]);
function parseShell(line) {
  const result = { commands: [], writes: [], reads: [], fetches: [], isFullyParsed: true };
  parseLine(line, "", result);
  return result;
}
function parseLine(line, folder, result) {
  if (line.includes("\x01")) {
    result.isFullyParsed = false;
    return;
  }
  try {
    const { text, markers } = scan(line, 0, false);
    walk(Dt(text, (name) => name === "" ? undefined : `$${name}`), markers, folder, result);
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof Error && error.message.startsWith("Bad substitution: ")))
      throw error;
    result.isFullyParsed = false;
  }
}
function scan(source, start, isNested) {
  const markers = [];
  const heredocs = [];
  const mark = (marker) => `\x01${markers.push(marker) - 1}\x01`;
  let text = "";
  let depth = 0;
  let cases = 0;
  let index = start;
  let isWordStart = true;
  while (index < source.length) {
    const char = source.charAt(index);
    const next = source.charAt(index + 1);
    if (char === `
`) {
      text += " ; ";
      index = readHeredocBodies(source, index + 1, heredocs.splice(0));
      isWordStart = true;
      continue;
    }
    if (char === " " || char === "\t") {
      text += char;
      index += 1;
      isWordStart = true;
      continue;
    }
    if (char === "#") {
      if (isWordStart)
        index = lineEnd(source, index);
      else {
        text += "\\#";
        index += 1;
      }
      continue;
    }
    if (char === "\\") {
      if (next === "")
        throw new SyntaxError("The line ends with a backslash.");
      if (next !== `
`) {
        text += char + next;
        isWordStart = false;
      }
      index += 2;
      continue;
    }
    if (char === "'" || char === "$" && next === "'") {
      const close = closingQuote(source, index + (char === "$" ? 2 : 1), "'", char === "$");
      text += source.slice(index, close + 1);
      index = close + 1;
      isWordStart = false;
      continue;
    }
    if (char === '"') {
      const quoted = readDoubleQuoted(source, index, mark);
      text += quoted.text;
      index = quoted.end;
      isWordStart = false;
      continue;
    }
    const expansion = expansionAt(source, index);
    if (expansion !== undefined) {
      text += mark(expansion);
      index = expansion.end;
      isWordStart = false;
      continue;
    }
    if ((char === "<" || char === ">") && next === "(") {
      const close = scan(source, index + 2, true).end;
      text += mark({ raw: source.slice(index, close + 1), code: [source.slice(index + 2, close)] });
      index = close + 1;
      isWordStart = false;
      continue;
    }
    if (char === "(" && next === "(" && isWordStart) {
      const end = arithmeticEnd(source, index + 2);
      if (end !== undefined) {
        if (substitutionsIn(source.slice(index + 2, end - 2)).length > 0)
          throw new SyntaxError("An arithmetic command runs a substitution.");
        index = end;
        continue;
      }
    }
    if (source.startsWith("<<<", index)) {
      text += "<<<";
      index += 3;
      isWordStart = true;
      continue;
    }
    if (char === "<" && next === "<") {
      const heredoc = readHeredocOperator(source, index);
      heredocs.push(heredoc);
      text += ` <<< ${mark(heredoc.marker)} `;
      index = heredoc.end;
      isWordStart = true;
      continue;
    }
    if (isWordStart) {
      descriptorPattern.lastIndex = index;
      const descriptor = descriptorPattern.exec(source);
      if (descriptor !== null) {
        index += descriptor[0].length;
        continue;
      }
      if (startsWord(source, index, "case"))
        cases += 1;
      if (startsWord(source, index, "esac") && cases > 0)
        cases -= 1;
    }
    if (char === "(")
      depth += 1;
    if (char === ")") {
      if (depth > 0)
        depth -= 1;
      else if (cases === 0) {
        if (!isNested)
          throw new SyntaxError("The line closes a parenthesis it never opened.");
        if (heredocs.length > 0)
          throw new SyntaxError("A heredoc inside a substitution has no body.");
        return { text, markers, end: index };
      }
    }
    text += char;
    index += 1;
    isWordStart = separators.includes(char);
  }
  if (isNested)
    throw new SyntaxError("A substitution is never closed.");
  if (depth > 0)
    throw new SyntaxError("A parenthesis is never closed.");
  if (heredocs.length > 0)
    throw new SyntaxError("A heredoc has no body.");
  return { text, markers, end: index };
}
function readDoubleQuoted(source, start, mark) {
  let text = '"';
  let index = start + 1;
  while (index < source.length) {
    const char = source.charAt(index);
    if (char === '"')
      return { text: `${text}"`, end: index + 1 };
    if (char === "\\") {
      if (source.charAt(index + 1) !== `
`)
        text += source.slice(index, index + 2);
      index += 2;
      continue;
    }
    const expansion = expansionAt(source, index);
    if (expansion !== undefined) {
      text += mark(expansion);
      index = expansion.end;
      continue;
    }
    text += char;
    index += 1;
  }
  throw new SyntaxError("A double quote is never closed.");
}
function expansionAt(source, index) {
  if (source.startsWith("$((", index)) {
    const end = arithmeticEnd(source, index + 3);
    if (end !== undefined)
      return { raw: source.slice(index, end), code: substitutionsIn(source.slice(index + 3, end - 2)), end };
  }
  if (source.startsWith("$(", index)) {
    const close = scan(source, index + 2, true).end;
    return { raw: source.slice(index, close + 1), code: [source.slice(index + 2, close)], end: close + 1 };
  }
  if (source.charAt(index) === "`") {
    const close = closingQuote(source, index + 1, "`", true);
    return { raw: source.slice(index, close + 1), code: [source.slice(index + 1, close).replace(/\\([\\`$])/g, "$1")], end: close + 1 };
  }
  return;
}
function substitutionsIn(text) {
  const code = [];
  let index = 0;
  while (index < text.length) {
    if (text.charAt(index) === "\\") {
      index += 2;
      continue;
    }
    const expansion = expansionAt(text, index);
    if (expansion === undefined)
      index += 1;
    else {
      code.push(...expansion.code);
      index = expansion.end;
    }
  }
  return code;
}
function arithmeticEnd(source, from) {
  let depth = 0;
  for (let index = from;index < source.length; index += 1) {
    const char = source.charAt(index);
    if (char === "(")
      depth += 1;
    if (char !== ")")
      continue;
    if (depth > 0)
      depth -= 1;
    else
      return source.charAt(index + 1) === ")" ? index + 2 : undefined;
  }
  throw new SyntaxError("An arithmetic expansion is never closed.");
}
function closingQuote(source, from, quote, isEscapable) {
  for (let index = from;index < source.length; index += 1) {
    const char = source.charAt(index);
    if (isEscapable && char === "\\")
      index += 1;
    else if (char === quote)
      return index;
  }
  throw new SyntaxError(`A ${quote} quote is never closed.`);
}
function lineEnd(source, index) {
  const end = source.indexOf(`
`, index);
  return end < 0 ? source.length : end;
}
function startsWord(source, index, word) {
  return source.startsWith(word, index) && /^$|[\s;&|()<>]/.test(source.charAt(index + word.length));
}
function readHeredocOperator(source, index) {
  let end = index + 2;
  const stripsTabs = source.charAt(end) === "-";
  if (stripsTabs)
    end += 1;
  while (source.charAt(end) === " " || source.charAt(end) === "\t")
    end += 1;
  let delimiter = "";
  let isQuoted = false;
  while (end < source.length && !/[\s;&|()<>]/.test(source.charAt(end))) {
    const char = source.charAt(end);
    if (char === "'" || char === '"') {
      const close = closingQuote(source, end + 1, char, char === '"');
      delimiter += source.slice(end + 1, close);
      isQuoted = true;
      end = close + 1;
    } else if (char === "\\") {
      delimiter += source.charAt(end + 1);
      isQuoted = true;
      end += 2;
    } else {
      delimiter += char;
      end += 1;
    }
  }
  if (delimiter === "")
    throw new SyntaxError("A heredoc has no delimiter.");
  return { delimiter, stripsTabs, isQuoted, marker: { raw: "", code: [] }, end };
}
function readHeredocBodies(source, from, heredocs) {
  let index = from;
  for (const heredoc of heredocs) {
    const lines = [];
    for (;; ) {
      if (index >= source.length)
        throw new SyntaxError(`The heredoc ${heredoc.delimiter} never ends.`);
      const end = lineEnd(source, index);
      const line = heredoc.stripsTabs ? source.slice(index, end).replace(/^\t+/, "") : source.slice(index, end);
      index = end + 1;
      if (line === heredoc.delimiter)
        break;
      lines.push(line);
    }
    heredoc.marker.raw = lines.join(`
`);
    heredoc.marker.code = heredoc.isQuoted ? [] : substitutionsIn(heredoc.marker.raw);
  }
  return index;
}
function walk(tokens, markers, start, result) {
  let folder = start;
  const subshells = [];
  let command = newCommand(undefined);
  let caseState;
  for (let index = 0;index < tokens.length; index += 1) {
    const token = tokens[index];
    if (typeof token !== "string" && "comment" in token)
      throw new SyntaxError("The line holds a comment the scanner left.");
    if (isWordToken(token)) {
      const word = wordOf(token, markers, folder, result);
      if (caseState === "header") {
        if (word.text === "in")
          caseState = "pattern";
      } else if (caseState === "pattern") {
        if (word.text === "esac")
          caseState = undefined;
      } else if (word.text === "case" && command.words.every((earlier) => reservedWords.has(earlier.text))) {
        caseState = "header";
      } else
        command.words.push(word);
      continue;
    }
    const operator = token.op;
    if (redirectOperators.has(operator)) {
      const target = tokens[index + 1];
      if (target === undefined || !isWordToken(target))
        throw new SyntaxError(`The redirection ${operator} has no target.`);
      index += 1;
      command.redirects.push({ operator, target: wordOf(target, markers, folder, result) });
      continue;
    }
    if (caseState !== undefined) {
      if (caseState === "pattern" && operator === ")")
        caseState = undefined;
      continue;
    }
    const following = tokens[index + 1];
    if (operator === "(" && command.words.length === 1 && following !== undefined && !isWordToken(following) && "op" in following && following.op === ")") {
      command = newCommand(undefined);
      index += 1;
      continue;
    }
    const before = result.commands.length;
    folder = finish(command, operator, folder, result);
    const writer = result.commands.length > before ? result.commands.length - 1 : undefined;
    command = newCommand(operator === "|" || operator === "|&" ? { writer } : undefined);
    if (operator === "(")
      subshells.push(folder);
    else if (operator === ")") {
      const outer = subshells.pop();
      if (outer === undefined)
        throw new SyntaxError("The line closes a subshell it never opened.");
      folder = outer;
    } else if (casePatternStarts.has(operator))
      caseState = "pattern";
    else if (!sequenceOperators.has(operator))
      throw new SyntaxError(`The parser does not know the operator ${operator}.`);
  }
  finish(command, ";", folder, result);
}
function newCommand(pipe) {
  return { words: [], redirects: [], pipe };
}
function isWordToken(token) {
  return typeof token === "string" || "op" in token && token.op === "glob";
}
function wordOf(token, markers, folder, result) {
  const raw = typeof token === "string" ? token : token.pattern;
  for (const match of raw.matchAll(markerPattern)) {
    for (const code of markers[Number(match[1])].code)
      parseLine(code, folder, result);
  }
  return {
    text: raw.replace(markerPattern, (_, index) => markers[Number(index)].raw),
    isGlob: typeof token !== "string",
    isDynamic: /[$\u0001]/.test(ft(raw))
  };
}
function finish(command, operator, folder, result) {
  for (const redirect of command.redirects)
    addRedirect(redirect, folder, result);
  const words = withoutPrefixes(command.words);
  const [first, ...args] = words;
  if (first === undefined || first.text === "for" || first.text === "select")
    return folder;
  const here = command.redirects.findLast((redirect) => redirect.operator === "<<<");
  const stdin = here !== undefined ? { type: "text", text: here.target.text } : command.pipe !== undefined ? { type: "pipe" } : undefined;
  const reader = result.commands.length;
  const changed = addCommand(first, args, folder, stdin, result);
  const read = result.commands[reader];
  const writer = command.pipe?.writer;
  if (read !== undefined && writer !== undefined && here === undefined)
    result.commands[reader] = { ...read, input: writer };
  const isPiped = command.pipe !== undefined || operator === "|" || operator === "|&" || operator === "&";
  return changed === undefined || isPiped ? folder : changed;
}
function withoutPrefixes(words) {
  let start = 0;
  for (;; ) {
    const text = words[start]?.text;
    if (text === undefined)
      break;
    if (text === "function")
      start += 2;
    else if (reservedWords.has(text) || assignmentPattern.test(text))
      start += 1;
    else
      break;
  }
  return words.slice(start);
}
function addRedirect({ operator, target }, folder, result) {
  if (operator === "<" || operator === "<>")
    addPath(result, "reads", target, folder);
  if (writeRedirects.has(operator) || operator === ">&" && !/^([0-9]+|-)$/.test(target.text))
    addPath(result, "writes", target, folder);
}
function addCommand(first, args, folder, stdin, result) {
  if (first.isDynamic || first.isGlob)
    result.isFullyParsed = false;
  const program = ft(first.text);
  if (program === "git")
    addGit(first, args, folder, result);
  else if (program === "find")
    addFind(first, args, folder, result);
  else if (wrappers.has(program))
    addWrapper(first, program, args, folder, stdin, result);
  else {
    const flags = expandFlags(program, args);
    const runner = result.commands.push({ argv: [first.text, ...flags], folder }) - 1;
    addEffects(program, args, flags, folder, stdin, result);
    runBy(runner, result);
    if (program === "cd")
      return changedFolder(args, folder);
  }
  return;
}
function addGit(first, args, folder, result) {
  let index = 0;
  let gitFolder = folder;
  for (let text = args[0]?.text;text?.startsWith("-") === true; text = args[index]?.text) {
    if (text === "-C")
      gitFolder = joinFolder(gitFolder, args[index + 1]?.text ?? "");
    if (text === "-c" && /^alias\.[^=]*=\s*!/i.test(args[index + 1]?.text ?? ""))
      result.isFullyParsed = false;
    index += gitValuedOptions.has(text) ? 2 : 1;
  }
  result.commands.push({ argv: [first.text, ...expandFlags("git", args.slice(index))], folder: gitFolder });
}
function addFind(first, args, folder, result) {
  const own = [];
  const actions = [];
  for (let index = 0;index < args.length; index += 1) {
    const text = args[index].text;
    if (!findActions.has(text)) {
      own.push(text);
      continue;
    }
    const end = args.findIndex((word, at) => at > index && (word.text === ";" || word.text === "+"));
    actions.push(args.slice(index + 1, end < 0 ? args.length : end));
    index = end < 0 ? args.length : end;
  }
  const runner = result.commands.push({ argv: [first.text, ...own], folder }) - 1;
  const starts = findStarts(args);
  if (own.includes("-delete"))
    for (const start of starts)
      addPath(result, "writes", start, folder);
  for (const action of actions)
    addFindAction(action, starts, folder, result);
  runBy(runner, result);
}
function addFindAction(action, starts, folder, result) {
  const [first, ...args] = action;
  if (first === undefined)
    return;
  const reads = result.reads.length;
  const writes = result.writes.length;
  addCommand(first, args, folder, undefined, result);
  if (!action.some((word) => word.text.includes("{}")))
    return;
  result.reads.splice(reads);
  result.writes.splice(writes);
  for (const start of starts) {
    const found = { commands: [], reads: result.reads, writes: result.writes, fetches: [], isFullyParsed: true };
    const [foundFirst, ...foundArgs] = action.map((word) => foundWord(word, start));
    addCommand(foundFirst, foundArgs, folder, undefined, found);
    if (!found.isFullyParsed)
      result.isFullyParsed = false;
  }
}
function foundWord(word, start) {
  if (!word.text.includes("{}"))
    return word;
  return { text: word.text.replaceAll("{}", start.text), isGlob: word.isGlob || start.isGlob, isDynamic: word.isDynamic || start.isDynamic };
}
function findStarts(args) {
  let index = 0;
  for (let text = args[0]?.text;text === "-D" || /^-([HLP]|O\d*)$/.test(text ?? ""); text = args[index]?.text)
    index += text === "-D" ? 2 : 1;
  const end = args.findIndex((word, at) => at >= index && /^[-(!),]/.test(word.text));
  const starts = args.slice(index, end < 0 ? args.length : end);
  return starts.length > 0 ? starts : [literal(".")];
}
function addWrapper(first, program, args, folder, stdin, result) {
  const wrapper = wrappers.get(program);
  if (program === "xargs" && stdin?.type !== "text")
    result.isFullyParsed = false;
  const { options, operands } = readArguments(args, wrapper, true);
  let start = args.length - operands.length;
  if (options.some((option) => wrapper.stops?.includes(option.name) === true))
    start = args.length;
  start += wrapper.leadingOperands ?? 0;
  while (wrapper.takesAssignments === true && assignmentPattern.test(args[start]?.text ?? ""))
    start += 1;
  const hasTrailingCode = wrapper.codeOptions?.includes(args[start]?.text ?? "") === true;
  const runner = result.commands.push({ argv: [first.text, ...expandFlags(program, args.slice(0, start))], folder }) - 1;
  const innerFolder = options.findLast((option) => wrapper.folderOptions?.includes(option.name) === true)?.value;
  const wrappedFolder = innerFolder === undefined ? folder : joinFolder(folder, innerFolder.text);
  const code = hasTrailingCode ? args[start + 1] : options.findLast((option) => wrapper.codeOptions?.includes(option.name) === true)?.value;
  const rest = args.slice(hasTrailingCode ? start + 2 : start);
  const isShell = wrapper.shellUnless !== undefined && !options.some((option) => wrapper.shellUnless?.includes(option.name) === true);
  const [innerFirst, ...innerArgs] = rest;
  if (code !== undefined || isShell)
    parseLine([...code === undefined ? [] : [code], ...rest].map((word) => word.text).join(" "), wrappedFolder, result);
  else if (innerFirst !== undefined)
    addCommand(innerFirst, innerArgs, wrappedFolder, stdin, result);
  runBy(runner, result);
}
function runBy(runner, result) {
  for (const command of result.commands.slice(runner + 1))
    command.runner ??= runner;
}
function addEffects(program, args, flags, folder, stdin, result) {
  const fileProgram = fileReaders.get(program);
  const fileWriter = fileWriters.get(program);
  const copyProgram = copyPrograms.get(program);
  const fetcher = fetchers.get(program);
  const inlineFlags = inlineCodeFlags.get(program);
  if (program === "eval")
    result.isFullyParsed = false;
  else if (shells.has(program))
    addShell(args, folder, stdin, result);
  else if (program === "ssh")
    addSsh(args, stdin, result);
  else if (program === "su")
    addSu(args, folder, result);
  else if (program === "source" || program === ".")
    addPath(result, "reads", readArguments(args, {}, true).operands[0], folder);
  else if (program === "dd")
    for (const word of args.filter((arg) => arg.text.startsWith("of=")))
      addPath(result, "writes", { ...word, text: word.text.slice(3) }, folder);
  else if (fileWriter !== undefined)
    for (const operand of readArguments(args, fileWriter, false).operands)
      addPath(result, "writes", operand, folder);
  else if (copyProgram !== undefined)
    addCopy(copyProgram, args, folder, result);
  else if (fileProgram !== undefined)
    addFileArguments(fileProgram, args, folder, result);
  else if (fetcher !== undefined)
    addFetches(fetcher, args, result);
  else if (inlineFlags !== undefined) {
    if (program === "perl" && readArguments(args, perl, false).options.some((option) => option.name === "-i"))
      addFileArguments(perl, args, folder, result);
    const script = args.find((word) => !word.text.startsWith("-") || word.text === "-");
    const readsCodeFromPipe = stdin?.type === "pipe" && (script === undefined || script.text === "-");
    if (flags.some((flag) => inlineFlags.includes(flag)) || stdin?.type === "text" || readsCodeFromPipe)
      result.isFullyParsed = false;
  }
}
function addShell(args, folder, stdin, result) {
  const { options, operands } = readArguments(args, { valued: "oO", longValued: ["--rcfile", "--init-file"] }, true);
  const script = operands[0];
  if (options.some((option) => option.name === "-c")) {
    if (script !== undefined)
      parseLine(script.text, folder, result);
  } else if (script === undefined || options.some((option) => option.name === "-s"))
    addStdinCode(stdin, folder, result);
}
function addSsh(args, stdin, result) {
  const { operands } = readArguments(args, { valued: "BbcDEeFIiJLlmOoPpQRSWw" }, true);
  const remote = operands.slice(1);
  if (remote.length > 0)
    parseLine(remote.map((word) => word.text).join(" "), "~", result);
  else if (operands.length > 0)
    addStdinCode(stdin, "~", result);
}
function addSu(args, folder, result) {
  const code = readArguments(args, su, false).options.findLast((option) => suCodeOptions.includes(option.name))?.value;
  if (code !== undefined)
    parseLine(code.text, folder, result);
}
function addFetches(fetcher, args, result) {
  const { options, operands } = readArguments(args, fetcher, false);
  const urls = [...options.filter((option) => option.name === "--url").flatMap((option) => option.value === undefined ? [] : [option.value]), ...operands];
  for (const url of urls)
    result.fetches.push(/^[a-z][a-z0-9+.-]*:\/\//i.test(url.text) ? url.text : `http://${url.text}`);
}
function addStdinCode(stdin, folder, result) {
  if (stdin?.type === "text")
    parseLine(stdin.text, folder, result);
  if (stdin?.type === "pipe")
    result.isFullyParsed = false;
}
function addCopy(program, args, folder, result) {
  const { options, operands } = readArguments(args, program, false);
  const target = options.findLast((option) => program.targetOptions?.includes(option.name) === true)?.value;
  const only = operands[0];
  if (program.linksHere === true && target === undefined && operands.length === 1 && only !== undefined) {
    addPath(result, "writes", { ...only, text: ft(only.text) }, folder);
    return;
  }
  const destination = target ?? operands.at(-1);
  const sources = target === undefined ? operands.slice(0, -1) : operands;
  if (destination === undefined || sources.length === 0)
    return;
  const isLocal = (word) => program.skipsRemote !== true || !/^[^/]*:/.test(word.text);
  for (const source of sources.filter(isLocal)) {
    if (program.sources !== undefined)
      addPath(result, program.sources, source, folder);
    if (isLocal(destination) && !source.isGlob && !destination.isGlob)
      addPathText(result, "writes", `${destination.text.replace(/\/+$/, "")}/${ft(source.text)}`, folder);
  }
  if (isLocal(destination))
    addPath(result, "writes", destination, folder);
}
function addFileArguments(program, args, folder, result) {
  const { options, operands } = readArguments(args, program, false);
  const inPlace = options.find((option) => program.inPlaceOptions?.includes(option.name) === true && (program !== awk || option.value?.text === "inplace"));
  let files = operands;
  if (program === sed && inPlace !== undefined && inPlace.value === undefined) {
    const suffix = files[0]?.text;
    const hasScriptOption = options.some((option) => program.scriptOptions?.includes(option.name) === true);
    if (suffix === "" || !hasScriptOption && suffix !== undefined && /^\.[\w.-]*$/.test(suffix))
      files = files.slice(1);
  }
  if (program.scriptOptions !== undefined && !options.some((option) => program.scriptOptions?.includes(option.name) === true))
    files = files.slice(1);
  if (program.takesAssignments === true)
    files = files.filter((file) => !assignmentPattern.test(file.text));
  for (const file of files)
    addPath(result, inPlace === undefined ? "reads" : "writes", file, folder);
}
function readArguments(args, spec, stopsAtOperand) {
  const options = [];
  const operands = [];
  for (let index = 0;index < args.length; index += 1) {
    const word = args[index];
    const text = word.text;
    if (text === "--") {
      operands.push(...args.slice(index + 1));
      break;
    }
    if (word.isGlob || text === "-" || !text.startsWith("-")) {
      if (stopsAtOperand) {
        operands.push(...args.slice(index));
        break;
      }
      operands.push(word);
      continue;
    }
    if (text.startsWith("--")) {
      const equals = text.indexOf("=");
      if (equals >= 0)
        options.push({ name: text.slice(0, equals), value: literal(text.slice(equals + 1)) });
      else if (spec.longValued?.includes(text) === true) {
        options.push({ name: text, value: args[index + 1] });
        index += 1;
      } else
        options.push({ name: text, value: undefined });
      continue;
    }
    for (let at = 1;at < text.length; at += 1) {
      const letter = text.charAt(at);
      const rest = text.slice(at + 1);
      if (spec.optional?.includes(letter) === true) {
        options.push({ name: `-${letter}`, value: rest === "" ? undefined : literal(rest) });
        break;
      }
      if (spec.valued?.includes(letter) === true) {
        if (rest !== "")
          options.push({ name: `-${letter}`, value: literal(rest) });
        else {
          options.push({ name: `-${letter}`, value: args[index + 1] });
          index += 1;
        }
        break;
      }
      options.push({ name: `-${letter}`, value: undefined });
    }
  }
  return { options, operands };
}
function expandFlags(program, args) {
  const texts = args.map((word) => word.text);
  if (nonGetoptPrograms.has(program))
    return texts;
  const spec = fileReaders.get(program) ?? wrappers.get(program);
  const takesValue = `${spec?.valued ?? ""}${spec?.optional ?? ""}`;
  const end = texts.indexOf("--");
  return texts.flatMap((text, index) => end >= 0 && index > end || !clusterPattern.test(text) ? [text] : expandCluster(text, takesValue));
}
function expandCluster(cluster, takesValue) {
  const flags = [];
  for (let index = 1;index < cluster.length; index += 1) {
    const letter = cluster.charAt(index);
    if (takesValue.includes(letter) && index < cluster.length - 1)
      return [...flags, `-${cluster.slice(index)}`];
    flags.push(`-${letter}`);
  }
  return flags;
}
function changedFolder(args, folder) {
  const target = args.find((word) => !word.text.startsWith("-") || word.text === "-");
  if (target === undefined)
    return "~";
  return joinFolder(folder, target.text === "-" ? "$OLDPWD" : target.text);
}
function addPath(result, access, word, folder) {
  if (word !== undefined && !word.isGlob)
    addPathText(result, access, word.text, folder);
}
function addPathText(result, access, path, folder) {
  if (path === "" || path.startsWith("/dev/"))
    return;
  const joined = joinFolder(folder, path);
  if (dynamicPattern.test(joined.replace(homePrefix2, "")))
    result.isFullyParsed = false;
  result[access].push(joined);
}
function joinFolder(folder, path) {
  return folder === "" || /^(\/|~|\$HOME(\/|$))/.test(path) ? path : `${folder}/${path}`;
}
function literal(text) {
  return { text, isGlob: false, isDynamic: false };
}

// node_modules/@cmodjs/core/utils/call-effects.js
function callEffects(use, workspace) {
  const { fs } = workspace;
  const absolute = (path, folder = workspace.cwd) => ve(folder, expandHome(path, workspace.home, workspace.configRoot));
  const access = (path) => ({ path: absolute(path), contents: undefined });
  const effects = { shell: undefined, reads: [], writes: [], urls: [], subagent: undefined };
  if (use.tool === "Bash") {
    const line = textField(use, "command");
    const parsed = parseShell(line);
    const commands = parsed.commands.map(({ argv, folder }) => ({ argv, folder: absolute(folder) }));
    effects.shell = { line, commands, isFullyParsed: parsed.isFullyParsed };
    effects.reads = parsed.reads.map(access);
    effects.writes = parsed.writes.map(access);
    effects.urls = parsed.fetches;
  } else if (use.tool === "PowerShell") {
    effects.shell = { line: textField(use, "command"), commands: [], isFullyParsed: false };
  } else if (use.tool === "Edit") {
    const path = absolute(textField(use, "file_path"));
    effects.writes = [{ path, contents: once(() => editedContents(use, path, fs)) }];
  } else if (use.tool === "Write") {
    const path = absolute(textField(use, "file_path"));
    const content = textField(use, "content");
    effects.writes = [{ path, contents: once(async () => contentsOf(content, await previousContentOf(path, fs))) }];
  } else if (use.tool === "NotebookEdit") {
    const path = absolute(textField(use, "notebook_path"));
    effects.writes = [{ path, contents: once(async () => contentsOf(undefined, await previousContentOf(path, fs))) }];
  } else if (use.tool === "Read") {
    effects.reads = [access(textField(use, "file_path"))];
  } else if (use.tool === "Grep") {
    effects.reads = [access(optionalTextField(use, "path") ?? "")];
  } else if (use.tool === "Glob") {
    const folder = absolute(optionalTextField(use, "path") ?? "");
    effects.reads = [{ path: absolute(textField(use, "pattern"), folder), contents: undefined }];
  } else if (use.tool === "WebFetch") {
    effects.urls = [textField(use, "url")];
  } else if (use.tool === "Agent") {
    effects.subagent = optionalTextField(use, "subagent_type") ?? "general-purpose";
  }
  return effects;
}
async function editedContents(use, path, fs) {
  const previousContent = await previousContentOf(path, fs);
  const oldString = textField(use, "old_string");
  const newString = textField(use, "new_string");
  if (oldString === "")
    return contentsOf(previousContent === undefined || previousContent === "" ? newString : undefined, previousContent);
  if (previousContent === undefined || !previousContent.includes(oldString))
    return contentsOf(undefined, previousContent);
  const content = fieldOf(use, "replace_all") === true ? previousContent.split(oldString).join(newString) : previousContent.replace(oldString, () => newString);
  return contentsOf(content, previousContent);
}
async function previousContentOf(path, fs) {
  const stat = await fs.stat(path).catch(ifMissing(undefined));
  return stat?.kind === "file" ? fs.read(path) : undefined;
}
function contentsOf(content, previousContent) {
  return { ...content === undefined ? {} : { content }, ...previousContent === undefined ? {} : { previousContent } };
}
function once(load) {
  let loaded;
  return () => loaded ??= load();
}
function fieldOf(use, name) {
  return use.input[name];
}

class InvalidCall extends Error {
}
function textField(use, name) {
  const value = fieldOf(use, name);
  if (typeof value !== "string")
    throw new InvalidCall(`The ${use.tool} call has no text field ${name}.`);
  return value;
}
function optionalTextField(use, name) {
  return fieldOf(use, name) === undefined ? undefined : textField(use, name);
}

// node_modules/@cmodjs/core/runtime/hooks.js
function classicHook(event, hook, report) {
  const routed = async (e, next) => {
    const ours = await Promise.resolve().then(() => hook(e, next.signal)).catch((error) => {
      report({ id: `hook:${event}`, message: `The ${event} listener failed`, error });
      return;
    });
    if (ours === undefined)
      return next(e);
    return mergeClassic(await next(e), ours);
  };
  return routed;
}
function classicFailure(failed) {
  const routed = async (e, error, next) => {
    const ours = await failed(e, error);
    return ours === undefined ? undefined : mergeClassic(await next(e), ours);
  };
  return routed;
}
var frontmatter = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
var baseDirectoryLine = /^Base directory for this skill: [^\n]*\n\n/;
function userSkillHook(claude) {
  return async (e, next) => {
    const { name, root } = claude.plugin;
    if (!e.skill.startsWith(`${name}:`))
      return next(e);
    const skill = e.skill.slice(name.length + 1);
    const skills = `${root}/skills`;
    if (!await claude.fs.exists(skills) || !(await claude.fs.list(skills)).some((entry) => entry.name === skill))
      return next(e);
    if ((await claude.fs.stat(`${skills}/${skill}`)).kind !== "dir")
      return next(e);
    const env = { HOME: await claude.env.home(), CLAUDE_CONFIG_DIR: await claude.env.configHome() };
    for (const { folder } of configFolders(env, name, await claude.session.root()).toReversed()) {
      const path = `${folder}/skills/${skill}/SKILL.md`;
      if (await claude.fs.exists(path))
        return { text: `${baseDirectoryLine.exec(e.text)?.[0] ?? ""}${(await claude.fs.read(path)).replace(frontmatter, "")}` };
    }
    return next(e);
  };
}
async function callFiles(name, claude, folders, use, cwd) {
  try {
    const { home, configRoot } = await folders;
    if (home === undefined)
      throw new Error("HOME is not set, so ~ in a path has no meaning.");
    const { shell, reads, writes } = callEffects(use, { cwd, home, ...configRoot === undefined ? {} : { configRoot }, fs: claude.fs });
    const known = (accesses) => accesses.map(({ path }) => path).filter((path) => shell === undefined || !dynamicPattern.test(path));
    const unchecked = (path) => (error) => {
      if (!isMissing(error))
        claude.ui.warn("call:files", `${name}: the ${use.tool} call reads ${path}, which could not be checked: ${messageOf(error)}`);
      return;
    };
    const read = await Promise.all(known(reads).map(async (path) => (await claude.fs.stat(path).catch(unchecked(path)))?.kind === "file" ? [path] : []));
    return { read: read.flat(), changed: known(writes) };
  } catch (error) {
    if (!(error instanceof InvalidCall))
      claude.ui.warn("call:files", `${name}: the ${use.tool} call lists no files: ${messageOf(error)}`);
    return { read: [], changed: [] };
  }
}
function mergeClassic(below, ours) {
  const merged = { ...below, ...ours };
  const context = [...below["additionalContext"] ?? [], ...ours["additionalContext"] ?? []];
  if (context.length > 0)
    merged["additionalContext"] = context;
  return merged;
}

// node_modules/@cmodjs/core/runtime/sessions.js
var everySession = "*";
var conversationMethods = {
  sessions: "cmod:sessions",
  session: "cmod:session",
  search: "cmod:search",
  messages: "cmod:messages",
  turns: "cmod:turns",
  contexts: "cmod:contexts",
  tasks: "cmod:tasks",
  goal: "cmod:goal",
  mail: "cmod:mail",
  updateGoal: "cmod:updateGoal",
  subscribe: "cmod:subscribe",
  subscribeSession: "cmod:subscribeSession",
  watchBefore: "cmod:watchBefore",
  invalidateOffers: "cmod:invalidateOffers",
  act: "cmod:act",
  changed: "cmod:changed",
  before: "cmod:before",
  reply: "cmod:reply",
  sessionColor: "cmod:sessionColor",
  sessionMetadata: "cmod:sessionMetadata",
  harnesses: "cmod:harnesses",
  start: "cmod:start"
};
var resetColors = ["default", "reset", "none", "gray", "grey"];
var sessionFields = { id: true, title: true, color: true, project: true, cwd: true, model: true, parent: true, isHeadless: true, metadata: true, startedAt: true, lastAt: true, forkedFrom: true, isRunning: true, agentType: true, effort: true, contextPercent: true, visitedAt: true, device: true, waitingFor: true, lastTurn: true, openCall: true, restore: true, task: true };
function pickedColor(args) {
  const picked = args.trim().toLowerCase();
  return resetColors.includes(picked) ? undefined : picked;
}
var acts = ["send", "startTask", "fork", "clone", "startBackgroundTask", "callTool", "usage", "surfaces", "abort", "end", "visit", "delete", "compact", "reloadPlugins", "reloadSkills", "restart", "forkSession", "update", "open", "release", "askMail", "tellMail"];
var isAct = (action) => acts.includes(action);
async function usageOf(claude) {
  const [model, usage] = await Promise.all([claude.session.model(), claude.session.usage()]);
  const { tokens, window, percent } = usage.context;
  const rateLimits = usage.rateLimits.map(({ kind, percentUsed, resetsAt }) => ({ type: kind, percent: percentUsed, ...resetsAt === undefined ? {} : { resetsAt } }));
  return { model, contextWindow: { ...tokens === undefined ? {} : { tokenCount: tokens }, size: window, ...percent === undefined ? {} : { percent } }, rateLimits, ...usage.cost === undefined ? {} : { cost: { usd: usage.cost.usd } } };
}
function payloadOf(change) {
  if (change.type === Message)
    return change.message;
  if ("turn" in change)
    return change.turn;
  if ("context" in change)
    return change.context;
  if ("task" in change) {
    const { id, title, agentType, model, openedBy, openedAt, closedAt, isBackground, forkedFrom } = change.task;
    const owner = { id, title, ...agentType === undefined ? {} : { agentType }, ...model === undefined ? {} : { model }, ...forkedFrom === undefined ? {} : { forkedFrom }, startedAt: openedAt };
    return { id, title, openedBy, openedAt, ...closedAt === undefined ? {} : { closedAt }, ...isBackground === true ? { isBackground } : {}, owner };
  }
  if ("usage" in change)
    return change.usage;
  if ("mail" in change)
    return change.mail;
  if ("offer" in change)
    return change.offer;
  return change.goal;
}
function isHeardBy(event, matcher, change) {
  const named = change.type === Message ? event === Message || event === change.message.type : event === change.type;
  return named && (matcher === undefined || matches(payloadOf(change), matcher));
}
function ownedSession(data) {
  return data.id === unsavedTask ? noSession : SessionId.parse(data.id);
}
function taskOfChange(change) {
  if (change.type === Message)
    return change.message.task;
  if (change.type === SubagentStart || change.type === SubagentEnd)
    return change.task.id === "" ? change.task.parent : change.task.id;
  if (change.type === TurnStart || change.type === TurnEnd2)
    return change.turn.prompt.task;
  if (change.type === ContextStart || change.type === ContextEnd)
    return change.context.task;
  if (change.type === GoalChange)
    return change.goal.task;
  if (change.type === Offer)
    return change.offer.task;
  return;
}
function ownerOfChange(change) {
  if (change.type === SubagentStart || change.type === SubagentEnd)
    return change.task.parent;
  return taskOfChange(change);
}
function contextOfChange(change) {
  if (change.type === Message)
    return change.message.context;
  if (change.type === TurnStart || change.type === TurnEnd2)
    return change.turn.context;
  if (change.type === ContextStart || change.type === ContextEnd)
    return change.context.number;
  if (change.type === SubagentStart || change.type === SubagentEnd)
    return change.task.context;
  return;
}
function isInScope(scope, session, change, isUnder) {
  if (scope.session !== undefined && scope.session !== session)
    return false;
  const task = taskOfChange(change);
  if (scope.isAgent === true)
    return (change.type === SubagentStart || change.type === SubagentEnd ? change.task.parent : task) === scope.task;
  if (scope.task !== undefined && (task === undefined || !isUnder(task, scope.task)))
    return false;
  if (scope.context !== undefined && (contextOfChange(change) !== scope.context || ownerOfChange(change) !== scope.task))
    return false;
  if (scope.turn === undefined)
    return true;
  if (change.type === Message)
    return change.message.turn === scope.turn;
  return (change.type === TurnStart || change.type === TurnEnd2) && change.turn.prompt.id === scope.turn;
}
function withoutPermissionCheck(name, hearer) {
  return `${name}: ${hearer} hears Claude Code's permission check, so hooks/register.ts must call registerPermissionCheck(addHook) after registerMod.`;
}
function createSessionsClient({ name, claude, report, hearChanges, hookOn, routeOn, permissionRoutes }) {
  const call = async (method, input) => await claude.cmod.call({ to: cmodPluginName, method, input });
  const listening = new Map;
  const deciding = new Map;
  const queued = new Set;
  const parents = new Map;
  const readingParents = new Map;
  const known = new Map;
  let current = { id: noSession, title: "", project: "", cwd: "", model: "", harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: "", lastAt: "", isRunning: true };
  let told = { session: noSession };
  let described;
  const ownOnly = (method) => new Error(`${name}: ${method} works only in a mod's own session.`);
  const colored = ({ color: _color, ...data }) => told.session === data.id && told.color !== undefined ? { ...data, color: told.color } : data;
  const describedAs = ({ parent: _parent, ...data }, { session: _session, ...metadata }) => ({ ...data, ...metadata });
  const withMetadata = (data) => described?.session === data.id ? describedAs(data, described) : data;
  const relist = (told) => {
    const listed = known.get(told.session);
    if (listed !== undefined)
      known.set(told.session, describedAs(listed, told));
  };
  const redescribe = (next) => {
    described = next;
    current = withMetadata(current);
    relist(next);
  };
  const keyOf = (scope) => scope.session ?? current.id;
  const subscribe = (key) => {
    if (queued.has(key))
      return;
    queued.add(key);
    Promise.resolve().then(async () => {
      queued.delete(key);
      const heard = (from) => [...from.get(key) ?? []].map(({ event, matcher, options, scope }) => ({ event, matcher: matcher === undefined ? undefined : sentMatcher(matcher), scope, ...options.onFailure === "refuse" ? { onFailure: "refuse" } : {}, ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs } }));
      const tracksTasks = [...listening.get(key) ?? [], ...deciding.get(key) ?? []].some(({ scope }) => scope.task !== undefined || scope.isEveryAgent === true);
      const subscriptions = [...heard(listening), ...tracksTasks ? [{ event: SubagentStart }] : []];
      await call(conversationMethods.subscribe, { session: key, subscriptions }).catch((error) => report(`sessions:${key}`, `Hears nothing from session ${key}`, error));
      await call(conversationMethods.watchBefore, { session: key, subscriptions: heard(deciding) }).catch((error) => report(`before:${key}`, `Changes nothing in session ${key}`, error));
      if (tracksTasks)
        await Promise.resolve(parentsOf(SessionId.parse(key))).catch((error) => report(`tasks:${key}`, "Could not read the tasks it listens under", error));
    });
  };
  const parentsOf = (session) => {
    const known = parents.get(session);
    if (known !== undefined)
      return known;
    const reading = readingParents.get(session);
    if (reading !== undefined)
      return reading;
    const read = call(conversationMethods.tasks, { session, all: true }).then((tasks) => {
      const tree = new Map(tasks.map((task) => [task.id, task.parent]));
      parents.set(session, tree);
      return tree;
    }).finally(() => readingParents.delete(session));
    readingParents.set(session, read);
    return read;
  };
  const isUnderIn = (tree) => (task, ancestor) => {
    for (let at = task, steps = 0;at !== undefined && steps < 64; at = tree?.get(at), steps += 1)
      if (at === ancestor)
        return true;
    return false;
  };
  const inScope = ({ scope }, session, change) => {
    if (scope.task === undefined || scope.isAgent === true)
      return isInScope(scope, session, change, isUnderIn(undefined));
    const tree = parentsOf(session);
    if (tree instanceof Map)
      return isInScope(scope, session, change, isUnderIn(tree));
    return tree.then((read) => isInScope(scope, session, change, isUnderIn(read)), (error) => {
      report(`tasks:${session}`, "Could not read the tasks it listens under", error);
      return false;
    });
  };
  const remember = (session, change) => {
    if (change.type !== SubagentStart)
      return;
    parents.get(session)?.set(change.task.id, change.task.parent);
    readingParents.get(session)?.then((tree) => tree.set(change.task.id, change.task.parent), (error) => claude.ui.warn("tasks:read", `${name}: the tasks of ${session} stay unread until the next change: ${messageOf(error)}`));
  };
  const add = (into, scope, event, method, args, onChange) => {
    const key = keyOf(scope);
    const entry = { scope, event, method, ...listenerOf(name, method, args) };
    const set = into.get(key) ?? new Set;
    set.add(entry);
    into.set(key, set);
    onChange(key);
    return {
      remove() {
        for (const [at, held] of into) {
          if (!held.delete(entry))
            continue;
          if (held.size === 0)
            into.delete(at);
          onChange(at);
          return;
        }
      }
    };
  };
  const refusalOf = (options, takes, error) => options.onFailure === "refuse" && takes.includes("refuse") ? { refuse: `${name}: ${messageOf(error)}` } : undefined;
  const invoke = (method, options, cancel, run, takes = []) => withinTime(claude.clock, method, options, cancel, run).catch((error) => {
    if (cancel.aborted || error instanceof PassedTimeout && !method.startsWith("before"))
      return;
    report(`session:${method}`, `The ${method} listener failed`, error);
    return refusalOf(options, takes, error);
  });
  const decidersOf = (session, event) => [...deciding.get(session) ?? []].filter((entry) => entry.event === event);
  const decides = async (entry, session, change) => (entry.matcher === undefined || matches(payloadOf(change), entry.matcher)) && await inScope(entry, session, change);
  const combined = async (session, event, change, cancel) => {
    const askers = decidersOf(session, event).map((entry) => async (latest) => {
      if (!await decides(entry, session, latest))
        return;
      const payload = await payloadFor(session, latest);
      return invoke(entry.method, entry.options, cancel, async (time) => takenAnswer(entry.method, beforeAnswerKeys[event], await entry.listener(payload, time)), beforeAnswerKeys[event]);
    });
    const answer = await foldBefore(event, change, askers, (error) => report(`session:${methodOf("before", event)}`, `The ${methodOf("before", event)} listener failed`, error));
    return answer?.note === undefined ? answer : { ...answer, note: modNote(name, answer.note) };
  };
  const eventMethods = (scopeOf, hasBefore, ended) => {
    const method = (into, named, event) => (...args) => {
      if (ended !== undefined)
        throw new Error(`${name}: ${ended} has ended, so its ${named} never fires. Listen on its Session.`);
      const scope = scopeOf();
      if (routeOn === undefined || keyOf(scope) !== current.id)
        throw ownOnly(named);
      return add(into, scope, event, named, args, subscribe);
    };
    return Object.fromEntries([
      ...Object.entries(sessionEvents).filter(([named]) => named !== "Offer").map(([named, event]) => [`on${named}`, method(listening, `on${named}`, event)]),
      ...hasBefore ? beforeEvents.map((named) => [`before${named}`, method(deciding, `before${named}`, sessionEvents[named])]) : []
    ]);
  };
  let folders;
  const withFiles = async (message) => {
    if (message.type !== ToolCall && message.type !== ToolResult)
      return message;
    folders ??= Promise.all([claude.env.home(), claude.env.configHome()]).then(([home, configRoot]) => ({ home, configRoot }));
    return { ...message, files: await callFiles(name, claude, folders, { tool: message.name, input: message.input }, message.cwd) };
  };
  const messagesFrom = async (method, input) => Promise.all((await call(method, input)).map(withFiles));
  const searched = (request, matcher) => ({
    async* [Symbol.asyncIterator]() {
      let before = request["before"];
      for (;; ) {
        const page = await messagesFrom(conversationMethods.search, { ...request, ...before === undefined ? {} : { before } });
        for (const message of page)
          if (matcher === undefined || matches(message, matcher))
            yield message;
        const last = page.at(-1);
        if (last === undefined || page.length < searchLimit)
          return;
        before = { session: last.session, id: last.id };
      }
    }
  });
  const recordPart = (scope, ended) => ({
    search: (text, matcher) => searched({ text, ...scope }, matcher),
    ...eventMethods(() => scope, true, ended)
  });
  const turnOf = (scope, data) => {
    const task = data.prompt.task ?? scope.task;
    return {
      ...data,
      ...recordPart({ ...scope, ...task === undefined ? {} : { task }, turn: data.prompt.id }, data.closedAt === undefined ? undefined : `turn ${data.prompt.id}`),
      messages: () => messagesFrom(conversationMethods.messages, { session: scope.session, turn: data.prompt.id, ...task === undefined ? {} : { task } }),
      stop: async () => {
        if (data.closedAt !== undefined)
          throw new Error(`${name}: turn ${data.prompt.id} has ended, so there is nothing to stop.`);
        const session = scope.session ?? current.id;
        await act(session, "abort", { turn: data.prompt.id }, task === undefined ? undefined : { session, task });
      }
    };
  };
  const contextOf = (scope, data) => {
    const owned = { ...scope.session === undefined ? {} : { session: scope.session }, ...data.task === undefined ? {} : { task: data.task } };
    return {
      ...data,
      ...recordPart({ ...owned, context: data.number }, data.closedAt === undefined ? undefined : `context ${data.number}`),
      turns: async () => (await call(conversationMethods.turns, { ...owned, context: data.number })).map((turn) => turnOf(owned, turn))
    };
  };
  const subagentOf = (session, data) => {
    const record = data.isBackground === true ? { session: ownedSession(data) } : { session, task: data.id };
    return {
      id: data.id,
      title: data.title,
      openedBy: data.openedBy,
      openedAt: data.openedAt,
      ...data.closedAt === undefined ? {} : { closedAt: data.closedAt },
      ...data.status === undefined ? {} : { status: data.status },
      ...data.name === undefined ? {} : { name: data.name },
      ...data.spawnedBy === undefined ? {} : { spawnedBy: data.spawnedBy },
      ...data.isBackground === true ? { isBackground: true } : {},
      owner: ownerOf(session, data),
      ...recordPart({ session, task: data.id }),
      search: (text, matcher) => searched({ text, ...record }, matcher),
      subagents: async () => (await call(conversationMethods.tasks, record)).map((task) => subagentOf(record.session, task)),
      messages: () => messagesFrom(conversationMethods.messages, record)
    };
  };
  const payloadFor = async (session, change) => {
    const scope = { session };
    if (change.type === Message)
      return withFiles(change.message);
    if ("turn" in change)
      return turnOf(scope, change.turn);
    if ("context" in change)
      return contextOf(scope, change.context);
    if ("task" in change)
      return subagentOf(session, change.task);
    if ("usage" in change)
      return change.usage;
    if ("mail" in change)
      return change.mail;
    if ("offer" in change)
      return change.offer;
    return change.goal;
  };
  const act = (session, action, input, owned) => call(conversationMethods.act, { session: owned?.session ?? session, action, input, ...owned === undefined ? {} : { task: owned.task } });
  const sendHere = async ({ type, text, as }) => {
    if (type === Note) {
      if (as !== undefined)
        throw new Error(`${name}: a Note is always from this mod, so it takes no as.`);
      const added = await claude.session.append({ message: { type: "user", content: [{ type: "text", text: modNote(name, text) }] } });
      if (added.deny !== undefined)
        throw new Error(`${name}: Claude Code refused the note: ${added.deny}`);
      return;
    }
    const submitted = await claude.prompt.submit({ text, ...as === Person ? { asUser: true } : {} });
    if ("drop" in submitted && typeof submitted.drop === "string")
      throw new Error(`${name}: Claude Code dropped the prompt: ${submitted.drop}`);
  };
  const surfacesHere = async () => [...await claude.session.surfaces()];
  const isPast = (sequence, last) => Sequence.epochOf(sequence) !== Sequence.epochOf(last) || Sequence.countOf(sequence) > Sequence.countOf(last);
  const subscribeTo = (session, after, stop) => ({
    async* [Symbol.asyncIterator]() {
      if (hearChanges === undefined)
        throw new Error(`${name}: subscribe needs a connection to cmod serve, which this code lacks.`);
      const heard = [];
      let wake;
      stop?.addEventListener("abort", () => wake?.(), { once: true });
      const subscribed = (since) => call(conversationMethods.subscribeSession, { session, ...since === undefined ? {} : { after: since } });
      const first = await subscribed(after);
      const listening = hearChanges(session, first.provider, (change) => {
        heard.push(change);
        wake?.();
      });
      try {
        await listening.ready;
        const caught = await subscribed(first.sequence);
        let last = first.sequence;
        for (const answer of [first, caught]) {
          if (answer.snapshot !== undefined) {
            const snapshot = answer.snapshot;
            yield { kind: "snapshot", sequence: answer.sequence, session: sessionOf(() => snapshot, undefined, false, false) };
            last = answer.sequence;
          } else
            for (const { sequence, part } of answer.changes) {
              if (!isPast(sequence, last) && answer === caught)
                continue;
              yield { kind: "change", sequence, part };
              last = sequence;
            }
        }
        for (;; ) {
          if (stop?.aborted === true)
            return;
          const next = heard.shift();
          if (next === undefined) {
            await new Promise((resolve) => wake = resolve);
            wake = undefined;
            continue;
          }
          if (!isPast(next.sequence, last))
            continue;
          last = next.sequence;
          yield { kind: "change", sequence: next.sequence, part: next.part };
        }
      } finally {
        listening.remove();
      }
    }
  });
  const sessionOf = (read, owned, isOwner = owned !== undefined, hears = true) => {
    const id = () => read().id;
    const isHere = () => owned === undefined && id() === current.id;
    const scope = () => owned === undefined ? { session: id(), isAgent: true } : { session: owned.session, task: owned.task, isAgent: true };
    const where = () => owned === undefined ? { session: id() } : { session: owned.session, task: owned.task };
    const turnsOf = async (options = {}) => (await call(conversationMethods.turns, { ...where(), ...options })).map((turn) => turnOf(where(), turn));
    const contextsOf = async () => (await call(conversationMethods.contexts, where())).map((context) => contextOf(where(), context));
    const field = (get) => ({ get, enumerable: true, configurable: true });
    const data = Object.defineProperties({}, {
      ...Object.fromEntries(Object.keys(sessionFields).map((key) => [key, field(() => read()[key])])),
      native: field(() => nativeOf(read().harness, read().id)),
      process: field(() => processOf(read())),
      releasePolicy: field(() => withRelease(defaultReleasePolicy, read().release))
    });
    const session = Object.assign(data, {
      search: (text, matcher) => recordPart(scope()).search(text, matcher),
      ...hears ? eventMethods(scope, true) : {},
      context: async () => {
        const all = await contextsOf();
        const last = all.at(-1);
        if (last === undefined)
          throw new Error(`${name}: session ${id()} has no context yet.`);
        return last;
      },
      contexts: contextsOf,
      turn: async () => {
        const [last] = await turnsOf({ last: 1 });
        return last?.closedAt === undefined ? last : undefined;
      },
      turns: turnsOf,
      messages: (options = {}) => messagesFrom(conversationMethods.messages, { ...where(), ...options }),
      subagents: async () => (await call(conversationMethods.tasks, where())).map((each) => subagentOf(id(), each)),
      subagent: async (subagentId) => {
        const found = (await call(conversationMethods.tasks, where())).find((each) => each.id === subagentId);
        return found === undefined ? undefined : subagentOf(id(), found);
      },
      update: async (changes) => {
        try {
          updateOf(changes);
          if (changes.metadata !== undefined)
            withMetadataEntry(read().metadata, name, changes.metadata);
        } catch (error) {
          throw new Error(`${name}: ${messageOf(error)}`);
        }
        const told = await act(id(), "update", changes, owned);
        if (changes.release !== undefined)
          listed(await call(conversationMethods.session, { session: id() }));
        if (told === null)
          return;
        if (told.session === current.id)
          redescribe(told);
        else
          relist(told);
      },
      usage: async () => isHere() ? usageOf(claude) : act(id(), "usage", null, owned),
      surfaces: async () => isHere() ? surfacesHere() : act(id(), "surfaces", null, owned),
      async send(message) {
        if (message.text.trim() === "")
          throw new Error(`${name}: send needs text.`);
        if (message.as === Session && isHere())
          throw new Error(`${name}: session ${id()} cannot send as itself to itself.`);
        if (message.as === Session && current.id === "")
          throw new Error(`${name}: as: Session sends from the session the code runs in, and a cmod run script runs in none.`);
        if (isHere()) {
          await sendHere(message);
          return { state: "delivered" };
        }
        return await act(id(), "send", message, owned) ?? { state: "delivered" };
      },
      async end(request = {}) {
        await act(id(), "end", request.message === undefined ? null : { message: request.message }, owned);
      },
      async wait({ condition = ["ended"], heldMs = 0, timeoutMs } = {}) {
        const goal = condition.join(" or ");
        const fixed = (data) => sessionOf(() => data, undefined, false, false);
        const stop = new AbortController;
        const timers = [];
        let status = "unread";
        let reached;
        let matched;
        let held;
        const finish = (result) => {
          reached ??= result;
          stop.abort();
        };
        if (timeoutMs !== undefined)
          timers.push(claude.clock.after(timeoutMs, () => finish(new Error(`${name}: session ${id()} did not reach ${goal} within ${timeoutMs} ms, and its status is ${status}.`))));
        try {
          for await (const event of subscribeTo(id(), undefined, stop.signal)) {
            const read = event.kind === "snapshot" ? event.session : fixed(await call(conversationMethods.session, { session: id() }));
            if (stop.signal.aborted)
              break;
            status = read.isRunning ? read.process?.status ?? "starting" : "ended";
            if (!condition.includes(status)) {
              held?.cancel();
              held = undefined;
              if (status === "ended")
                finish(new Error(`${name}: session ${id()} ended before it reached ${goal}.`));
              continue;
            }
            matched = read;
            if (held !== undefined)
              continue;
            if (heldMs === 0)
              finish(read);
            else
              timers.push(held = claude.clock.after(heldMs, () => finish(matched ?? read)));
          }
        } finally {
          for (const timer of timers)
            timer.cancel();
        }
        if (reached instanceof Error)
          throw reached;
        if (reached === undefined)
          throw new Error(`${name}: waiting on session ${id()} ended with no answer.`);
        return reached;
      },
      open: () => act(id(), "open", null, owned),
      subscribe: (options = {}) => subscribeTo(id(), options.after),
      async release() {
        await act(id(), "release", null, owned);
      },
      async visit(at) {
        await act(id(), "visit", at ?? new Date().toISOString(), owned);
      }
    });
    if (isOwner)
      return session;
    return Object.assign(session, {
      delete: async () => {
        await act(id(), "delete", null);
      },
      compact: async (options = {}) => {
        const isTurning = await session.turn() !== undefined;
        await act(id(), "compact", options);
        return { runs: isTurning ? "afterTurn" : "now" };
      },
      reloadPlugins: () => act(id(), "reloadPlugins", null),
      reloadSkills: () => act(id(), "reloadSkills", null),
      restart: () => act(id(), "restart", null),
      callTool: async (toolCall) => await withFiles(await act(id(), "callTool", toolCall))
    });
  };
  const ownerOf = (session, data) => {
    const parent = session === current.id ? current : known.get(session);
    const isBackground = data.isBackground === true;
    return sessionOf(() => {
      return {
        id: ownedSession(data),
        title: data.title,
        project: parent?.project ?? "",
        ...data.agentType === undefined ? {} : { agentType: data.agentType },
        model: data.model ?? "",
        harness: claudeCodeHarness,
        ...isBackground ? { parent: session } : {},
        isHeadless: isBackground ? known.get(data.id)?.isHeadless ?? false : parent?.isHeadless ?? false,
        metadata: (isBackground ? known.get(data.id)?.metadata : undefined) ?? {},
        cwd: parent?.cwd ?? "",
        isRunning: data.closedAt === undefined && (isBackground || (parent?.isRunning ?? true)),
        startedAt: data.openedAt,
        lastAt: data.closedAt ?? data.openedAt,
        ...data.forkedFrom === undefined ? {} : { forkedFrom: data.forkedFrom }
      };
    }, isBackground ? undefined : { session, task: data.id }, true);
  };
  const processListeners = new Map;
  const processHearers = (method, payload) => [...processListeners.get(method) ?? []].filter(({ matcher, isEveryAgent }) => (payload["task"] === undefined || isEveryAgent) && (matcher === undefined || matches(payload, matcher)));
  const raise = async (method, payload, cancel) => {
    const heard = processHearers(method, payload);
    if (!method.startsWith("before")) {
      await Promise.all(heard.map(({ listener, options }) => invoke(method, options, cancel, (time) => listener(payload, time))));
      return;
    }
    const takes = takesOf(method);
    const askers = heard.map(({ listener, options }) => () => invoke(method, options, cancel, async (time) => takenAnswer(method, takes, await listener(payload, time)), takes));
    return foldAnswers(method, takes, ["refuse"], undefined, askers, (error) => report(`session:${method}`, `The ${method} listener failed`, error));
  };
  const takesOf = (method) => answerKeys[method.slice("before".length)] ?? [];
  const refusalFor = (method, payload, error) => processHearers(method, payload).map((entry) => refusalOf(entry.options, takesOf(method), error)).find((answer) => answer !== undefined);
  const commandRun = async (e) => {
    const source = (await claude.command.list()).find((command) => command.name === e.command)?.source;
    return { session: current.id, cwd: current.cwd, name: e.command, args: e.args, ...defined({ source }), from: senderOf(e.origin, false) };
  };
  const commandListeners = { beforeRun: new Set, onRun: new Set };
  for (const [method, held] of Object.entries(commandListeners))
    processListeners.set(method, held);
  routeOn?.("command.run", async (e, next) => {
    if (commandListeners.beforeRun.size === 0 && commandListeners.onRun.size === 0)
      return next(e);
    const run = await commandRun(e);
    const answer = commandListeners.beforeRun.size === 0 ? undefined : await raise("beforeRun", run, next.signal);
    if (typeof answer?.["refuse"] === "string")
      return { text: answer["refuse"] };
    if (typeof answer?.["result"] === "string")
      return { text: answer["result"], ...typeof answer["exitCode"] === "number" ? { exitCode: answer["exitCode"] } : {} };
    const args = typeof answer?.["args"] === "string" ? answer["args"] : e.args;
    const ran = await next(args === e.args ? e : { ...e, args });
    raise("onRun", { ...run, args }, next.signal);
    return typeof answer?.["note"] === "string" ? { ...ran, context: [...ran.context ?? [], modNote(name, answer["note"])] } : ran;
  }, async (e, error) => {
    const refusal = commandListeners.beforeRun.size === 0 ? undefined : refusalFor("beforeRun", await commandRun(e), error);
    return refusal === undefined ? undefined : { text: refusal.refuse };
  });
  const listenTo = (method, named) => {
    if (hookOn === undefined || routeOn === undefined)
      throw ownOnly(method);
    const isBefore = method.startsWith("before");
    if (named === "PermissionCheck" || named === "PermissionRequest") {
      const routes = permissionRoutes?.();
      if (routes === undefined)
        throw new Error(withoutPermissionCheck(name, method));
      return routes(method, { name, raise, refusalFor, hookOn, routeOn, current: () => current });
    }
    const event = processEvents[named];
    const hook = (isBefore ? event.before : undefined) ?? event.on;
    if (method === "beforeSessionStart")
      routeOn("session.compact", trackCompaction);
    if (method === "beforeModelChange")
      hookOn(event.on, () => {
        const notes = modelNotes.splice(0);
        return notes.length === 0 ? undefined : { additionalContext: notes };
      });
    const failed = (input, error) => {
      const refusal = refusalFor(method, processPayloadOf(named, input), error);
      return refusal === undefined ? undefined : hookAnswerOf(name, named, refusal);
    };
    return hookOn(hook, async (input, signal) => {
      const payload = processPayloadOf(named, input);
      if (named === "SessionStart" && payload["source"] === "compact") {
        if (!isBefore)
          return;
        const task = compacting?.agentId;
        const model = task === undefined ? await claude.session.model() : undefined;
        const answer = await raise(method, { ...payload, ...defined({ task, model, title: current.title || undefined }) }, signal);
        if (answer === undefined)
          return;
        return hookAnswerOf(name, named, task === undefined ? answer : defined({ note: answer["note"] }));
      }
      if (!isBefore) {
        raise(method, payload, signal);
        return;
      }
      if (named === "ModelChange")
        modelNotes.splice(0);
      const answer = await raise(method, payload, signal);
      if (answer === undefined)
        return;
      if (named === "ModelChange" && typeof answer["note"] === "string" && answer["refuse"] === undefined)
        modelNotes.push(modNote(name, answer["note"]));
      return hookAnswerOf(name, named, answer);
    }, isBefore ? failed : undefined);
  };
  const modelNotes = [];
  let compacting;
  const trackCompaction = async (e, next) => {
    compacting = e;
    try {
      return await next(e);
    } finally {
      if (compacting === e)
        compacting = undefined;
    }
  };
  const listen = (method, args, isEveryAgent = false) => {
    const heard = listenerOf(name, method, args);
    const entry = { ...heard, options: method === "beforePermissionRequest" ? { ...heard.options, onFailure: "refuse" } : heard.options, isEveryAgent };
    const held = processListeners.get(method) ?? new Set;
    if (!processListeners.has(method)) {
      listenTo(method, method.replace(/^(on|before)/, ""));
      processListeners.set(method, held);
    }
    held.add(entry);
    return { remove: () => void held.delete(entry) };
  };
  const processMethods = () => Object.fromEntries(Object.entries(processEvents).flatMap(([named, event]) => [`on${named}`, ..."before" in event ? [`before${named}`] : []]).map((method) => [method, (...args) => listen(method, args)]));
  const here = sessionOf(() => current);
  const everyAgent = Object.assign({ search: (text, matcher) => recordPart({ session: current.id }).search(text, matcher) }, eventMethods(() => ({ session: current.id, isEveryAgent: true }), true), { beforeSessionStart: (...args) => listen("beforeSessionStart", args, true) });
  const currentSession = Object.assign(here, processMethods(), {
    agents: everyAgent,
    async scrollTo(message, options) {
      const { deny } = await claude.ui.scroll({ to: { requestId: message.id }, ...options?.block === undefined ? {} : { block: options.block } });
      if (deny !== undefined)
        throw new Error(`${name}: Claude Code did not scroll to the message: ${deny}`);
    },
    caption: (toolCall, text) => claude.ui.notice(toolCall.callId, text),
    async invalidateOffers(options = {}) {
      await call(conversationMethods.invalidateOffers, { breakPromptCache: options.breakPromptCache === true });
    }
  });
  const failedBefore = (session, event, change, error) => {
    const asked = decidersOf(session, event).filter((entry) => isInScope(entry.scope, session, change, isUnderIn(parents.get(session))) && (entry.matcher === undefined || matches(payloadOf(change), entry.matcher)));
    return asked.map((entry) => refusalOf(entry.options, beforeAnswerKeys[event], error)).find((answer) => answer !== undefined);
  };
  const listed = (data) => {
    if (data.id !== current.id) {
      known.set(data.id, data);
      return sessionOf(() => known.get(data.id) ?? data, undefined, false, false);
    }
    current = { ...current, title: current.title || data.title, device: data.device, ...data.effort === undefined ? {} : { effort: data.effort }, ...data.release === undefined ? {} : { release: data.release }, ...data.process === undefined ? {} : { process: data.process } };
    return currentSession;
  };
  return {
    sessions: {
      get current() {
        return currentSession;
      },
      list: async (options = {}) => (await call(conversationMethods.sessions, options)).map(listed),
      harnesses: () => call(conversationMethods.harnesses, {}),
      start: async (start) => listed(await call(conversationMethods.start, start.metadata === undefined ? start : { ...start, metadata: withMetadataEntry({}, name, start.metadata) }).catch((error) => Promise.reject(new Error(`${name}: ${messageOf(error)}`)))),
      get: async (id) => listed(await call(conversationMethods.session, { session: id })),
      search: (text, matcher, options = {}) => searched({ text, ...searchOptionsOf(options) }, matcher)
    },
    changed(session, change, cancel) {
      remember(session, change);
      let payload;
      for (const entry of listening.get(session) ?? []) {
        const { event, method, matcher, listener, options } = entry;
        const deliver = () => {
          payload ??= payloadFor(session, change);
          payload.then((heard) => invoke(method, options, cancel, (time) => listener(heard, time))).catch((error) => report(`session:${method}`, `The ${method} listener failed`, error));
        };
        const isHeard = isHeardBy(event, matcher, change) && inScope(entry, session, change);
        if (isHeard === true)
          deliver();
        else if (isHeard !== false)
          isHeard.then((isIn) => isIn && deliver());
      }
    },
    answerBefore(session, event, change, cancel, process) {
      if (process !== undefined && session === current.id)
        current = { ...current, process };
      return combined(session, event, change, cancel);
    },
    failedBefore,
    raise,
    listen,
    turn: (data) => turnOf({ session: current.id }, data),
    follow(next) {
      const moved = next.id !== current.id && current.id !== "";
      const previous = current.id;
      current = withMetadata(colored({ device: current.device, ...moved || current.release === undefined ? {} : { release: current.release }, ...next, title: next.title || (next.id === current.id ? current.title : ""), isRunning: true, lastAt: new Date().toISOString() }));
      if (!moved)
        return;
      for (const into of [listening, deciding]) {
        const kept = into.get(previous);
        if (kept === undefined)
          continue;
        into.delete(previous);
        for (const entry of kept)
          if (entry.scope.session === previous)
            entry.scope = { ...entry.scope, session: current.id };
        into.set(current.id, new Set([...into.get(current.id) ?? [], ...kept]));
      }
      parents.delete(previous);
      subscribe(previous);
      subscribe(current.id);
    },
    recolor(next) {
      told = next;
      current = colored(current);
    },
    redescribe
  };
}
var recordOf = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
var defined = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
var placementOf = (input) => defined({ session: input["session_id"], task: input["agent_id"], agentType: input["agent_type"], cwd: input["cwd"], permissionMode: input["permission_mode"] });
var mcpServerOf = (server) => server === undefined ? undefined : { name: String(recordOf(server)["name"]), source: String(recordOf(server)["source"]) };
var modelChangeOf = (input) => ({
  model: input["to_model"],
  previous: input["from_model"],
  requested: input["requested_model"] ?? undefined,
  source: input["source"],
  contextTokenCount: input["context_tokens"],
  isCacheWarm: input["prompt_cache_warm"],
  cacheTtl: input["cache_ttl"],
  cacheWriteUsd: input["estimated_cache_write_usd"],
  pricing: input["pricing"]
});
var answerKeys = {
  Run: ["args", "note", "result", "exitCode", "refuse"],
  ProjectSetup: ["note"],
  SessionStart: ["note", "title", "reloadSkills", "firstPrompt"],
  ModelChange: ["ask", "refuse", "note"],
  WorktreeCreate: ["result"],
  Elicitation: ["refuse"],
  ElicitationResponse: ["refuse"],
  PermissionCheck: ["allow", "ask", "refuse", "note"],
  PermissionRequest: ["allow", "input", "updates", "refuse", "interrupt"],
  PermissionDenial: ["retry"],
  ToolBatch: ["note"],
  TodoCreate: ["refuse"],
  TodoComplete: ["refuse"],
  ReplyDisplay: ["text"]
};
var todoOf = (input) => ({ id: input["task_id"], subject: input["task_subject"], description: input["task_description"], teammate: input["teammate_name"] });
var processFields = {
  ProjectSetup: (input) => ({ trigger: input["trigger"] }),
  SessionStart: (input) => ({
    source: input["source"],
    model: input["model"],
    title: input["session_title"] || undefined,
    idleSeconds: input["seconds_since_last_response"],
    contextTokenCount: input["context_tokens"],
    isCacheWarm: input["prompt_cache_likely_expired"] === undefined ? undefined : input["prompt_cache_likely_expired"] !== true,
    cacheWriteUsd: input["estimated_cache_write_usd"]
  }),
  SessionEnd: (input) => ({ reason: input["reason"] === "prompt_input_exit" ? "exit" : input["reason"] }),
  ModelChange: modelChangeOf,
  CwdChange: (input) => ({ cwd: input["new_cwd"] ?? input["cwd"], previous: input["old_cwd"] }),
  DirectoryAdd: (input) => ({ directory: input["directory"], source: input["source"] === "slash_command" ? "command" : "sdk" }),
  WorktreeCreate: (input) => ({ name: input["name"] }),
  WorktreeRemove: (input) => ({ path: input["worktree_path"] }),
  Notification: (input) => ({ text: input["message"], title: input["title"], type: input["notification_type"] }),
  Elicitation: (input) => ({ id: input["elicitation_id"], server: input["mcp_server_name"], text: input["message"], mode: input["mode"], url: input["url"], schema: input["requested_schema"] }),
  ElicitationResponse: (input) => ({ id: input["elicitation_id"], server: input["mcp_server_name"], mode: input["mode"], action: input["action"], content: input["content"] }),
  PermissionRequest: (input) => ({ name: input["tool_name"], input: recordOf(input["tool_input"]), suggestions: input["permission_suggestions"] ?? [], mcpServer: mcpServerOf(input["mcp_server"]) }),
  PermissionDenial: (input) => ({ name: input["tool_name"], input: recordOf(input["tool_input"]), callId: input["tool_use_id"], reason: input["reason"], mcpServer: mcpServerOf(input["mcp_server"]) }),
  ToolBatch: (input) => ({
    calls: (Array.isArray(input["tool_calls"]) ? input["tool_calls"] : []).map((call) => {
      const fields = recordOf(call);
      return defined({ callId: fields["tool_use_id"], name: fields["tool_name"], input: recordOf(fields["tool_input"]), output: fields["tool_response"] });
    })
  }),
  TodoCreate: todoOf,
  TodoComplete: todoOf,
  ReplyDisplay: (input) => ({ replyId: input["message_id"], index: input["index"], isLast: input["final"], text: input["delta"] })
};
async function spawnTask(claude, task, forkedFrom) {
  if (task.title.trim() === "")
    throw new Error("a task needs a title.");
  if (task.metadata !== undefined)
    throw new Error("metadata belongs to a session, so a task with metadata runs as a background session. Add isBackground: true.");
  const { agentType, model, cwd } = forkedFrom === undefined ? task : { prompt: task.prompt, title: task.title, agentType: forkAgentType };
  const started = await claude.agent.spawn({
    prompt: task.prompt,
    description: task.title,
    ...agentType === undefined ? {} : { subagentType: agentType },
    ...model === undefined ? {} : { model },
    ...cwd === undefined ? {} : { cwd }
  });
  if (started.deny !== undefined)
    throw new Error(`Claude Code refused the task: ${started.deny}`);
  if (started.agentId === undefined)
    throw new Error("Claude Code answered without starting a task.");
  return { id: AgentId.parse(started.agentId), title: task.title, ...forkedFrom === undefined ? { agentType: agentType ?? "general-purpose" } : { forkedFrom }, model: started.model, openedBy: "", openedAt: new Date().toISOString() };
}
function processPayloadOf(named, input) {
  const fields = recordOf(input);
  return { ...placementOf(fields), ...defined(processFields[named](fields)) };
}
function hookAnswerOf(name, named, answer) {
  const refuse = typeof answer["refuse"] === "string" ? answer["refuse"] : undefined;
  const note = typeof answer["note"] === "string" ? [modNote(name, answer["note"])] : undefined;
  if (named === "SessionStart")
    return defined({ additionalContext: note, sessionTitle: answer["title"], reloadSkills: answer["reloadSkills"] === true ? true : undefined, initialUserMessage: answer["firstPrompt"] });
  if (named === "ModelChange") {
    if (refuse !== undefined)
      return { permissionDecision: "deny", permissionDecisionReason: refuse };
    return typeof answer["ask"] === "string" ? { permissionDecision: "ask", permissionDecisionReason: answer["ask"] } : undefined;
  }
  if (named === "ProjectSetup")
    return defined({ additionalContext: note });
  if (named === "WorktreeCreate")
    return defined({ worktreePath: answer["result"] });
  if (named === "PermissionDenial")
    return answer["retry"] === true ? { retry: true } : undefined;
  if (named === "ToolBatch")
    return defined({ additionalContext: note });
  if (named === "ReplyDisplay")
    return defined({ displayContent: answer["text"] });
  return refuse === undefined ? undefined : { block: refuse };
}
function resultOf2(where, call, answered) {
  const base = { id: unsavedMessage, type: ToolResult, at: new Date().toISOString(), session: where.session, context: where.context, ...where.turn === undefined ? {} : { turn: where.turn.prompt.id }, callId: "", name: call.name, input: call.input, cwd: call.cwd, files: noFiles, images: [], loadedTools: [] };
  if (answered.deny !== undefined)
    return { ...base, output: answered.deny, isError: true };
  return { ...base, output: answered.result ?? answered.text, isError: answered.isError === true };
}
function searchOptionsOf({ running, since, everyProject, metadata, before }) {
  return {
    ...running === undefined ? {} : { running },
    ...since === undefined ? {} : { since },
    ...everyProject === undefined ? {} : { everyProject },
    ...metadata === undefined ? {} : { metadata },
    ...before === undefined ? {} : { before: { session: before.session, id: before.id } }
  };
}

// node_modules/@cmodjs/core/runtime/router.js
var unaborted = new AbortController().signal;
function createRouter() {
  const routes = new Map;
  return {
    add(event, hook, failed) {
      const route = { hook, ...failed === undefined ? {} : { failed } };
      routes.set(event, [...routes.get(event) ?? [], route]);
      return {
        remove() {
          const chain = (routes.get(event) ?? []).filter((each) => each !== route);
          if (chain.length === 0)
            routes.delete(event);
          else
            routes.set(event, chain);
        }
      };
    },
    dispatch(event, e, next, signal = unaborted) {
      const chain = routes.get(event);
      const call = async (index, current) => {
        const route = chain?.[index];
        if (route === undefined)
          return next(current);
        return route.hook(current, Object.assign((passed) => call(index + 1, passed), { signal }));
      };
      return call(0, e);
    },
    dispatchFailure(event, e, error, next, called) {
      const chain = routes.get(event);
      const fail = async (index, current) => {
        const route = chain?.[index];
        if (route === undefined)
          return next(current);
        const answer = await route.failed?.(current, error, Object.assign((passed) => fail(index + 1, passed), { signal: unaborted, called }));
        return answer === undefined ? fail(index + 1, current) : answer;
      };
      return fail(0, e);
    }
  };
}

// node_modules/@cmodjs/core/runtime/rpc.js
var rpcCodes = {
  parse: -32700,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  closed: -32099,
  notHeld: -32098,
  notProvided: -32097,
  cancelled: -32800
};

class RpcError extends Error {
  code;
  data;
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}
var cancelMethod = "$/cancelRequest";
var partMethod = "$/part";
var pollChars = 1e6;
function partOf(message) {
  if (typeof message !== "object" || message === null)
    return;
  const fields = message;
  const params = fields["params"];
  return fields["method"] === partMethod && typeof params === "object" && params !== null ? params : undefined;
}
function createPeer({ send, handle }) {
  const closing = new AbortController;
  const waiting = new Map;
  const running = new Map;
  let nextId = 0;
  const reply = (id, run) => {
    const cancel = new AbortController;
    running.set(id, cancel);
    (async () => run(cancel.signal))().then((result) => ({ jsonrpc: "2.0", id, result: result ?? null }), (error) => ({ jsonrpc: "2.0", id, error: errorDataOf(cancel.signal.aborted ? new RpcError(rpcCodes.cancelled, "The caller cancelled the request.") : error) })).then((answer) => {
      running.delete(id);
      if (!closing.signal.aborted)
        send(answer);
    });
  };
  const receiveOne = (message) => {
    if (typeof message !== "object" || message === null)
      return;
    const fields = message;
    const id = fields["id"];
    const isId = typeof id === "number" || typeof id === "string";
    if (typeof fields["method"] === "string") {
      const method = fields["method"];
      if (method === cancelMethod) {
        const cancelled = fields["params"]?.id;
        if (cancelled !== undefined)
          running.get(cancelled)?.abort();
        return;
      }
      if (!isId) {
        (async () => handle(method, fields["params"], closing.signal))().catch(() => {
          return;
        });
        return;
      }
      reply(id, (signal) => handle(method, fields["params"], signal));
      return;
    }
    if (!isId)
      return;
    const waiter = waiting.get(id);
    if (waiter === undefined)
      return;
    waiting.delete(id);
    const error = fields["error"];
    if (error !== undefined)
      waiter.reject(new RpcError(error.code, error.message, error.data));
    else
      waiter.resolve(fields["result"]);
  };
  return {
    signal: closing.signal,
    request(method, params, signal) {
      if (closing.signal.aborted)
        return Promise.reject(closedError(closing.signal.reason));
      const id = nextId += 1;
      return new Promise((resolve, reject) => {
        const cancel = () => {
          if (!waiting.delete(id))
            return;
          send({ jsonrpc: "2.0", method: cancelMethod, params: { id } });
          reject(new RpcError(rpcCodes.cancelled, `${method} was cancelled.`));
        };
        waiting.set(id, {
          resolve: (value) => {
            signal?.removeEventListener("abort", cancel);
            resolve(value);
          },
          reject: (error) => {
            signal?.removeEventListener("abort", cancel);
            reject(error);
          }
        });
        if (signal?.aborted === true)
          return cancel();
        signal?.addEventListener("abort", cancel, { once: true });
        send({ jsonrpc: "2.0", id, method, ...params === undefined ? {} : { params } });
      });
    },
    notify(method, params) {
      if (!closing.signal.aborted)
        send({ jsonrpc: "2.0", method, ...params === undefined ? {} : { params } });
    },
    receive(message) {
      if (Array.isArray(message))
        for (const each of message)
          receiveOne(each);
      else
        receiveOne(message);
    },
    close(reason) {
      if (closing.signal.aborted)
        return;
      closing.abort(reason);
      for (const cancel of running.values())
        cancel.abort();
      running.clear();
      for (const waiter of waiting.values())
        waiter.reject(closedError(reason));
      waiting.clear();
    }
  };
}
function closedError(reason) {
  return new RpcError(rpcCodes.closed, `The connection closed: ${reason instanceof Error ? reason.message : String(reason)}`);
}
function errorDataOf(error) {
  if (error instanceof RpcError)
    return { code: error.code, message: error.message, ...error.data === undefined ? {} : { data: error.data } };
  return { code: rpcCodes.internal, message: error instanceof Error ? error.message : String(error) };
}
var rpcPath = "/rpc";
var timers2 = globalThis;
var wallClock = {
  after: (ms, run) => {
    const timer = timers2.setTimeout(run, ms);
    return { cancel: () => timers2.clearTimeout(timer) };
  }
};
class RpcUnreached extends Error {
}
var goneStatus = 410;
function isConnectionGone(error) {
  return error instanceof RpcUnreached || error instanceof RpcError && error.code === rpcCodes.closed;
}
function addressCall(fetch, address) {
  const socketPath = address.startsWith("unix:") ? address.slice("unix:".length) : address.startsWith("/") ? address : undefined;
  const base = socketPath !== undefined ? "http://localhost" : /^https?:\/\//.test(address) ? address.replace(/\/+$/, "") : `http://${address}`;
  return async (path, init) => {
    const answer = await fetch(`${base}${path}`, { method: init.method, ...init.body === undefined ? {} : { body: init.body, headers: { "content-type": "application/json" } }, ...socketPath === undefined ? {} : { socketPath } });
    return { status: answer.status, text: answer.text };
  };
}
function connectRpc({ call, handle, onConnect, onError, onLost, clock, fetchClock = wallClock, retryMs = 2000, keepsConnecting = false }) {
  let current;
  let connecting;
  let isClosed = false;
  let queued = [];
  let flushing;
  const answered = (path, init) => new Promise((resolve) => {
    const timer = fetchClock.after(callDeadline.ms, () => resolve({ status: 0, text: `cmod serve did not answer ${init.method} ${path} within ${callDeadline.ms / 1000} s` }));
    call(path, init).then((answer) => (timer.cancel(), resolve(answer)), (error) => (timer.cancel(), resolve({ status: 0, text: String(error) })));
  });
  const asked = (messages) => messages.flatMap((message) => ("method" in message) && ("id" in message) ? [message.id] : []);
  const flush = (link) => {
    flushing ??= (async () => {
      await Promise.resolve();
      while (queued.length > 0 && current === link) {
        const batch = queued;
        queued = [];
        const answer = await answered(`${rpcPath}/${link.id}`, { method: "POST", body: JSON.stringify(batch) });
        if (answer.status !== 204) {
          if (answer.status === goneStatus)
            for (const id of asked(batch))
              link.undelivered.add(id);
          lose(link, new RpcUnreached(`cmod serve answered ${answer.status}: ${answer.text}`));
          return;
        }
      }
    })().finally(() => {
      flushing = undefined;
      if (queued.length > 0 && current === link)
        flush(link);
    });
  };
  const lose = (link, reason) => {
    if (current !== link)
      return;
    current = undefined;
    for (const id of asked(queued))
      link.undelivered.add(id);
    queued = [];
    link.peer.close(reason);
    reconnect();
    onLost?.();
  };
  const pollLoop = async (link) => {
    while (current === link && !isClosed) {
      const answer = await answered(`${rpcPath}/${link.id}?chars=${pollChars}`, { method: "GET" });
      if (current !== link)
        return;
      if (answer.status !== 200)
        return lose(link, new RpcUnreached(`cmod serve answered the poll with ${answer.status}: ${answer.text}`));
      for (const message of [JSON.parse(answer.text)].flat()) {
        const part = partOf(message);
        if (part === undefined) {
          link.peer.receive(message);
          continue;
        }
        link.part += String(part["text"]);
        if (part["isLast"] !== true)
          continue;
        const whole = link.part;
        link.part = "";
        link.peer.receive(JSON.parse(whole));
      }
    }
  };
  let hasConnected = false;
  let isRetrying = false;
  const waiting = new Set;
  const reconnect = () => {
    if (isClosed || isRetrying || !(keepsConnecting || hasConnected))
      return;
    isRetrying = true;
    clock.after(retryMs, () => {
      isRetrying = false;
      Promise.allSettled([connecting]).then(() => {
        if (!isClosed && current === undefined)
          connection().catch(() => {
            return;
          });
      });
    });
  };
  const open = async () => {
    if (isClosed)
      throw new Error("The connection is closed.");
    try {
      const answer = await answered(`${rpcPath}/connect`, { method: "POST" });
      if (answer.status !== 200)
        throw new Error(`cmod serve answered the connect with ${answer.status}: ${answer.text}`);
      const { connection: id } = JSON.parse(answer.text);
      const link = {
        id,
        peer: createPeer({
          send: (message) => {
            link.lastAsked = asked([message])[0] ?? link.lastAsked;
            queued.push(message);
            flush(link);
          },
          handle
        }),
        lastAsked: undefined,
        undelivered: new Set,
        part: ""
      };
      current = link;
      hasConnected = true;
      pollLoop(link);
      (async () => onConnect?.(client))().catch((error) => onError?.(error));
      for (const each of waiting)
        each.resolve(link);
      return current;
    } catch (error) {
      onError?.(error);
      reconnect();
      throw new RpcUnreached(error instanceof Error ? error.message : String(error), { cause: error });
    }
  };
  const connection = () => {
    if (current !== undefined)
      return Promise.resolve(current);
    connecting ??= open().finally(() => {
      connecting = undefined;
    });
    return connecting;
  };
  const nextLink = (method, signal) => {
    if (current !== undefined)
      return Promise.resolve(current);
    if (isClosed || !(keepsConnecting || hasConnected))
      return connection();
    if (!isRetrying)
      connection().catch(() => {
        return;
      });
    return beforeDeadline(clock, callDeadline, method, (passed) => new Promise((resolve, reject) => {
      const settled = () => {
        waiting.delete(waiter);
        signal?.removeEventListener("abort", stop);
        passed.removeEventListener("abort", stop);
      };
      const waiter = {
        resolve: (link) => (settled(), resolve(link)),
        reject: (error) => (settled(), reject(error))
      };
      const stop = () => waiter.reject(passed.aborted ? passed.reason : new RpcError(rpcCodes.cancelled, `${method} was cancelled.`));
      if (signal?.aborted === true)
        return stop();
      signal?.addEventListener("abort", stop, { once: true });
      passed.addEventListener("abort", stop, { once: true });
      waiting.add(waiter);
    }));
  };
  const client = {
    get isConnected() {
      return current !== undefined;
    },
    async request(method, params, signal) {
      const link = await nextLink(method, signal);
      const answer = link.peer.request(method, params, signal);
      const sent = link.lastAsked;
      try {
        return await answer;
      } catch (error) {
        if (sent === undefined || !link.undelivered.has(sent) || !isConnectionGone(error))
          throw error;
        return client.request(method, params, signal);
      }
    },
    notify(method, params) {
      connection().then(({ peer }) => peer.notify(method, params)).catch(() => {
        return;
      });
    },
    async close() {
      isClosed = true;
      for (const each of waiting)
        each.reject(closedError(new Error("the client closed it")));
      const was = current;
      current = undefined;
      if (was === undefined)
        return;
      was.peer.close(new Error("the client closed it"));
      call(`${rpcPath}/${was.id}`, { method: "DELETE" }).catch(() => {
        return;
      });
    }
  };
  if (keepsConnecting)
    connection().catch(() => {
      return;
    });
  return client;
}

// node_modules/@cmodjs/core/runtime/interfaces.js
var listenMethod = "$/listen";
var unlistenMethod = "$/unlisten";
var onMethod = "$/on";
var beforeMethod = "$/before";
var sessionsInterface = "cmod/Sessions";
var styleInterface = "cmod/Style";
var uiInterface = "cmod/UI";
var uiParts = ["widgets", "views", "pages"];
var sessionActs = {
  register: "$/registerSession",
  stop: "$/stop",
  act: "$/act",
  changed: "$/changed",
  status: "$/status",
  end: "$/sessionEnd",
  ui: "$/ui",
  uiEvent: "$/uiEvent",
  tasks: "$/tasks"
};
var terminalInterface = "cmod/Terminal";
var providersInterface = "cmod/Providers";
var storeInterface = "cmod/Store";
var programsInterface = "cmod/Programs";
var filesInterface = "cmod/Files";
var boardInterface = "cmod/Board";
var interfaceMethods = { providers: "cmod:providers", provider: "cmod:provider", provided: "cmod:provided", listen: "cmod:listenProvided", unlisten: "cmod:unlistenProvided", tell: "cmod:tellProvided", ask: "cmod:askProvided", heard: "cmod:heard" };
var providerActs = { provide: "$/provide", unprovide: "$/unprovide", providers: "$/providers", provider: "$/provider", call: "$/call", link: "$/link" };
var providerHoldMs = hookMs / 4;
function checkInterfaceName(name) {
  if (!interfaceName.test(name))
    throw new Error(`${name} is no interface name, such as demo/Platform.`);
}
function methodName(name, method) {
  return `${name}.${method}`;
}
function isHeardAt(listening, args, payload) {
  const wanted = listening.args ?? [];
  if (wanted.some((each, index) => each !== undefined && each !== "*" && each !== args[index]))
    return false;
  return listening.matcher === undefined || matches(payload, receivedMatcher(listening.matcher));
}
var cancellableMark = Symbol("cancellable");
function argumentsOf(run, params, signal) {
  const given = Array.isArray(params) ? params : [];
  if (!(cancellableMark in run))
    return given;
  const own = Math.max(run.length - 1, 0);
  return [...given.slice(0, own), ...Array(Math.max(own - given.length, 0)), signal];
}
var keptEvents = 500;
function interfaceServer({ implementations, onListen, extraMethod, hears = () => true }) {
  const held = new Map;
  const recent = new Map;
  const keyOf = (name, event) => `${name}
${event}`;
  const isHeard = (listening, args, payload) => listening.kind === "on" && isHeardAt(listening, args, payload) && hears(listening, payload);
  const listeningOf = (params) => {
    if (!isObject(params) || typeof params["id"] !== "string" || typeof params["interface"] !== "string" || typeof params["event"] !== "string" || params["kind"] !== "on" && params["kind"] !== "before")
      throw new RpcError(rpcCodes.invalidParams, `${listenMethod} takes { id, interface, event, kind }.`);
    if (implementations[params["interface"]] === undefined)
      throw new RpcError(rpcCodes.methodNotFound, `This program provides no ${params["interface"]}.`);
    return params;
  };
  const replay = (connection, listening) => {
    if (listening.kind !== "on" || listening.after === undefined)
      return;
    const after = Number(listening.after);
    for (const each of recent.get(keyOf(listening.interface, listening.event))?.kept ?? []) {
      if (each.cursor > after && isHeard(listening, each.args, each.payload))
        connection.notify(onMethod, { id: listening.id, payload: each.payload, cursor: String(each.cursor) });
    }
  };
  const server = {
    handler: (connection) => async (method, params, signal) => {
      if (method === listenMethod) {
        const listening = listeningOf(params);
        await onListen?.(connection, listening);
        const list = held.get(connection) ?? new Map;
        list.set(listening.id, listening);
        held.set(connection, list);
        replay(connection, listening);
        return {};
      }
      if (method === unlistenMethod) {
        const id = isObject(params) ? params["id"] : undefined;
        if (typeof id === "string")
          held.get(connection)?.delete(id);
        return {};
      }
      const extra = await extraMethod?.(connection, method, params, signal);
      if (extra !== undefined)
        return extra.result;
      const dot = method.lastIndexOf(".");
      const implementation = dot === -1 ? undefined : implementations[method.slice(0, dot)];
      const run = implementation === undefined ? undefined : Object.hasOwn(implementation, method.slice(dot + 1)) ? implementation[method.slice(dot + 1)] : undefined;
      if (run === undefined)
        throw new RpcError(rpcCodes.methodNotFound, `This program answers no ${method}.`);
      return run(...argumentsOf(run, params, signal));
    },
    emit(name, event, payload, args = []) {
      const key = keyOf(name, event);
      const log = recent.get(key) ?? { cursor: 0, kept: [] };
      log.cursor += 1;
      log.kept.push({ cursor: log.cursor, args, payload });
      if (log.kept.length > keptEvents)
        log.kept.shift();
      recent.set(key, log);
      for (const listening of server.listeners(name, event)) {
        if (isHeard(listening, args, payload))
          listening.connection.notify(onMethod, { id: listening.id, payload, cursor: String(log.cursor) });
      }
    },
    listeners: (name, event) => [...held].flatMap(([connection, list]) => [...list.values()].filter((each) => each.interface === name && (event === undefined || each.event === event)).map((each) => ({ ...each, connection }))),
    closed(connection) {
      held.delete(connection);
    }
  };
  return server;
}
function interfaceListeners({ report: reportAll }) {
  const registered = new Map;
  const shared = new Map;
  let next = 0;
  const sharedKey = ({ interface: name, event, args, matcher, provider }) => JSON.stringify([name, event, args ?? [], matcher ?? null, provider ?? null], (_key, value) => isObject(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1)) : value);
  const report = (error) => {
    if (!isConnectionGone(error))
      reportAll(error);
  };
  const send = (request, each) => request.request(listenMethod, { ...each.listening, ...each.cursor === undefined ? {} : { after: each.cursor } }).then(() => void (each.isPending = false), (error) => {
    each.isPending = error instanceof RpcError && error.code === rpcCodes.notProvided;
    if (!each.isPending)
      report(error);
  });
  const listeners = {
    listen(request, listening, listener) {
      const key = listening.kind === "on" ? sharedKey(listening) : undefined;
      const each = (key === undefined ? undefined : shared.get(key)) ?? { listening: { ...listening, id: `${next += 1}` }, joined: new Set, cursor: undefined, isPending: false, sending: Promise.resolve() };
      const mine = { listener };
      each.joined.add(mine);
      if (!registered.has(each.listening.id)) {
        registered.set(each.listening.id, each);
        if (key !== undefined)
          shared.set(key, each);
        each.sending = send(request, each);
      }
      return {
        ready: each.sending,
        remove() {
          if (!each.joined.delete(mine) || each.joined.size > 0)
            return;
          registered.delete(each.listening.id);
          if (key !== undefined)
            shared.delete(key);
          request.request(unlistenMethod, { id: each.listening.id }).catch(report);
        }
      };
    },
    handler(method, params, signal) {
      if (method !== onMethod && method !== beforeMethod)
        return;
      const heard = params;
      const each = registered.get(heard.id);
      if (each === undefined)
        return method === beforeMethod ? Promise.resolve({ result: null }) : undefined;
      if (heard.cursor !== undefined)
        each.cursor = heard.cursor;
      const answers = [...each.joined].map(({ listener }) => (async () => listener(heard.payload, signal))());
      if (method === onMethod) {
        for (const answer of answers)
          answer.catch(report);
        return;
      }
      return Promise.all(answers).then(([result]) => ({ result: result ?? null }));
    },
    async replay(request) {
      await Promise.all([...registered.values()].map((each) => send(request, each)));
    },
    followProviders: (request) => listeners.listen(request, listeningOf(providersInterface, "on", "Change", [], undefined), (told) => {
      for (const each of registered.values())
        if (each.isPending && each.listening.interface === told.interface)
          send(request, each);
    })
  };
  return listeners;
}
function listeningOf(name, kind, event, args, matcher, options = {}) {
  return {
    interface: name,
    event,
    kind,
    ...args.length === 0 ? {} : { args },
    ...matcher === undefined ? {} : { matcher: sentMatcher(matcher) },
    ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs },
    ...options.onFailure === undefined ? {} : { onFailure: options.onFailure }
  };
}
function providerClient(name, identity, call, listen) {
  return new Proxy(identity, {
    get: (known, key) => {
      if (typeof key !== "string" || key === "then")
        return;
      if (key === "mod" || key === "program" || key === "session" || key === "device")
        return known[key];
      const event = /^(on|before)([A-Z]\w*)$/.exec(key);
      if (event === null)
        return (...args) => call(key, args);
      return (...args) => {
        const { matcher, listener, options } = listenerOf(name, key, args);
        return listen(event[1], event[2] ?? "", matcher, listener, options);
      };
    }
  });
}
var acceptMs = callDeadline.ms;
var mailTtlMs = longestMs;
var sweepMs = mailTtlMs / 10;
async function findSession(ask, id, scope = {}) {
  const isAnswer = (error, code) => error instanceof RpcError && error.code === code;
  try {
    return await ask("session", [id]) ?? undefined;
  } catch (error) {
    if (isAnswer(error, rpcCodes.notHeld))
      return;
    if (!isAnswer(error, rpcCodes.methodNotFound))
      throw error;
  }
  return (await ask("sessions", [{ everyProject: true, ...scope }])).find((each) => each.id === id);
}
function mailLineOf(text) {
  const opening = new RegExp(`^<${mailTag} ([^>]*)>`).exec(text)?.[1];
  if (opening === undefined)
    return;
  const attribute = (name) => {
    const value = new RegExp(`(?:^| )${name}="([^"]*)"`).exec(opening)?.[1];
    return value?.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
  };
  const from = attribute("from");
  const id = attribute("id") ?? /--reply-to (\d+)$/.exec(attribute("reply") ?? "")?.[1];
  if (id === undefined)
    return;
  if (from === undefined)
    return `Message ${id}`;
  const title = attribute("title");
  return `Message ${id} from ${title === undefined ? from.slice(0, 8) : `${title} (${from.slice(0, 8)})`}`;
}
function providerPeer(serve, identity) {
  return {
    request: (method, params, signal) => {
      if (method.startsWith("$/"))
        return serve.request(method, params, signal);
      const dot = method.lastIndexOf(".");
      return serve.request(providerActs.call, { interface: method.slice(0, dot), method: method.slice(dot + 1), args: Array.isArray(params) ? params : [], ...identity }, signal);
    }
  };
}
function askListeners(server, name, event, payload, after, report) {
  return askInTurn(server.listeners(name, event).filter((listening) => listening.kind === "before" && isHeardAt(listening, [], payload)).map((listening) => ({ ...listening, ask: (signal) => listening.connection.request(beforeMethod, { id: listening.id, payload }, signal) })), after, report);
}
async function askInTurn(asked, after, report) {
  const answers = [];
  for (const { event, timeoutMs = listenerMs, onFailure, listener, ask } of asked) {
    const passed = new AbortController;
    let timer;
    const answer = await new Promise((resolve, reject) => {
      timer = after(timeoutMs, () => {
        passed.abort();
        reject(new Error(`before${event} passed its ${timeoutMs / 1000} s timeout`));
      });
      ask(passed.signal).then(resolve, reject);
    }).catch((error) => {
      const failed = new Error(listener === undefined ? messageOf(error) : `${listener}: ${messageOf(error)}`);
      report(failed);
      return onFailure === "refuse" ? { refuse: failed.message } : null;
    });
    timer?.cancel();
    if (answer === null || answer === undefined)
      continue;
    answers.push(answer);
    if (isObject(answer) && typeof answer["refuse"] === "string")
      break;
  }
  return answers;
}
function sessionCodeListeners(hear, after, report) {
  const held = new Map;
  const heldFor = (provider, { interface: named, event, payload }, kind) => [...held.values()].filter(({ listening }) => listening.mod === provider && listening.interface === named && listening.event === event && listening.kind === kind && isHeardAt(listening, [], payload));
  return {
    listen(caller, listening) {
      held.set(`${caller}
${listening.id}`, { caller, listening });
      return null;
    },
    unlisten(caller, id) {
      held.delete(`${caller}
${id}`);
      return null;
    },
    tell(provider, told) {
      for (const { caller, listening } of heldFor(provider, told, "on"))
        hear(caller, { id: listening.id, payload: told.payload }, unaborted).catch(report);
      return null;
    },
    ask: (provider, asked) => askInTurn(heldFor(provider, asked, "before").map(({ caller, listening }) => ({ ...listening, listener: caller, ask: (signal) => hear(caller, { id: listening.id, payload: asked.payload }, signal) })), after, report)
  };
}
function createProviders({ name, call, changed, after, report }) {
  const provided = new Map;
  const heard = new Map;
  let nextListener = 0;
  const run = async ({ interface: named, method, args }) => {
    const runs = provided.get(named)?.[method];
    if (runs === undefined)
      throw new Error(`${name} provides no ${named}.${method}.`);
    return await runs(...args) ?? null;
  };
  const replying = async (replyTo, running) => {
    const reply = await running.then((value) => ({ replyTo, value }), (error) => ({ replyTo, error: messageOf(error) }));
    await call(cmodPluginName, conversationMethods.reply, reply).catch(report);
  };
  const answer = (method, asked, caller, signal) => {
    if (method === interfaceMethods.heard && caller === cmodPluginName) {
      const run = async () => await heard.get(asked.id)?.(asked.payload, signal) ?? null;
      if (asked.replyTo === undefined)
        return run();
      replying(asked.replyTo, new Promise((resolve) => after(0, resolve)).then(run));
      return Promise.resolve({ isReplying: true });
    }
    return method === interfaceMethods.provided && asked.program === undefined ? run(asked) : undefined;
  };
  const client = (named, identity) => providerClient(named, identity, (method, args) => {
    const asked = { interface: named, method, args, ...identity };
    return beforeDeadline({ after }, callDeadline, methodName(named, method), () => identity.mod === name && identity.program === undefined ? run(asked) : call(identity.program === undefined ? identity.mod : cmodPluginName, interfaceMethods.provided, asked));
  }, (kind, event, matcher, listener, options) => {
    const id = `${named}#${nextListener += 1}`;
    heard.set(id, listener);
    const ready = call(cmodPluginName, interfaceMethods.listen, { id, interface: named, kind, event, ...identity, ...matcher === undefined ? {} : { matcher: sentMatcher(matcher) }, ...options }).then(() => {
      return;
    }, (error) => {
      heard.delete(id);
      report(error);
    });
    return {
      ready,
      remove() {
        if (heard.delete(id))
          call(cmodPluginName, interfaceMethods.unlisten, { id }).catch(report);
      }
    };
  });
  return {
    provided: () => [...provided.keys()],
    provide(named, methods) {
      checkInterfaceName(named);
      provided.set(named, methods);
      changed();
      const send = (method, event, payload) => call(cmodPluginName, method, { interface: named, event, payload });
      return {
        remove() {
          if (provided.get(named) === methods && provided.delete(named))
            changed();
        },
        tell: (event, payload) => void send(interfaceMethods.tell, event, payload).catch(report),
        ask: (event, payload) => send(interfaceMethods.ask, event, payload)
      };
    },
    async providers(named) {
      const listed = await call(cmodPluginName, interfaceMethods.providers, { name: named });
      return [...listed.mods.map((mod) => client(named, { mod, device: listed.device })), ...listed.programs.map((identity) => client(named, identity))];
    },
    serveProvider: (named, at) => client(named, at ?? { mod: cmodPluginName, program: cmodPluginName }),
    answer
  };
}
function serveProviders({ serve, listeners, provider, tell, sessionCode, device, session, after, report, changed = () => {
  return;
} }) {
  const implementations = {};
  const server = interfaceServer({ implementations });
  const handle = server.handler(serve);
  const held = new Map;
  const reported = (error) => {
    if (!isConnectionGone(error))
      report(error);
  };
  const announce = (name) => serve.request(providerActs.provide, { interface: name, ...provider }).catch(reported);
  const listen = (caller, { id, interface: named, kind, event, matcher, timeoutMs, onFailure, mod, program, session: providerSession, device: providerDevice }) => {
    if (caller === undefined)
      throw new Error("cmod hears no caller for this listener.");
    const key = `${caller}
${id}`;
    held.get(key)?.remove();
    const listening = { interface: named, kind, event, ...matcher === undefined ? {} : { matcher }, ...timeoutMs === undefined ? {} : { timeoutMs }, ...onFailure === undefined ? {} : { onFailure }, provider: { mod, ...program === undefined ? {} : { program }, ...providerSession === undefined ? {} : { session: providerSession }, ...providerDevice === undefined ? {} : { device: providerDevice } } };
    const subscription = listeners.listen(serve, listening, (payload, signal) => tell(caller, { id, payload }, signal));
    held.set(key, subscription);
    return subscription.ready.then(() => null);
  };
  const unlisten = (caller, id) => {
    const key = `${caller}
${id}`;
    held.get(key)?.remove();
    held.delete(key);
    return null;
  };
  const sessionListeners = sessionCodeListeners(tell, after, report);
  const kept = new Map;
  const listenFor = (caller, listening) => {
    const answer = listening.program === undefined ? sessionListeners.listen(String(caller), listening) : listen(caller, listening);
    kept.set(`${caller}
${listening.id}`, { caller: String(caller), listen: listening });
    changed();
    return answer;
  };
  const stopListening = (caller, id) => {
    sessionListeners.unlisten(String(caller), id);
    unlisten(caller, id);
    if (kept.delete(`${caller}
${id}`))
      changed();
    return null;
  };
  const ask = (name, event, payload) => askListeners(server, name, event, payload, after, report);
  const listed = async (named) => {
    const mods = sessionCode(named);
    const asking = session?.();
    const programs = await serve.request(providerActs.providers, { interface: named, ...asking === undefined ? {} : { session: asking } });
    return { mods, programs, ...mods.length === 0 || device === undefined ? {} : { device: await device() } };
  };
  const waitForProvider = async ({ interface: named, mod, program, session: waited }) => {
    const held = new AbortController;
    const timer = after(providerHoldMs, () => held.abort());
    try {
      return await serve.request(providerActs.provider, { interface: named, mod, program, ...typeof waited === "string" ? { session: waited } : {} }, held.signal);
    } catch (error) {
      if (!held.signal.aborted && !isConnectionGone(error))
        throw error;
      await new Promise((resolve) => held.signal.aborted ? resolve() : held.signal.addEventListener("abort", () => resolve(), { once: true }));
      return null;
    } finally {
      timer.cancel();
    }
  };
  return {
    answer(method, input, caller) {
      const asked = isObject(input) ? input : {};
      if (method === interfaceMethods.providers)
        return listed(String(asked["name"]));
      if (method === interfaceMethods.provider)
        return waitForProvider(asked);
      if (method === interfaceMethods.listen)
        return new Promise((resolve) => resolve(listenFor(caller, input)));
      if (method === interfaceMethods.unlisten)
        return Promise.resolve(stopListening(caller, String(asked["id"])));
      if (method === interfaceMethods.tell)
        return Promise.resolve(sessionListeners.tell(String(caller), input));
      if (method === interfaceMethods.ask)
        return sessionListeners.ask(String(caller), input);
      const call = asked;
      if (method !== interfaceMethods.provided || call.program === undefined || call.mod === undefined)
        return;
      return beforeDeadline({ after }, callDeadline, methodName(String(call.interface), String(call.method)), (signal) => serve.request(providerActs.call, call, signal));
    },
    provide(name, methods) {
      checkInterfaceName(name);
      if (provider === undefined)
        throw new Error(`${name}: this connection to cmod serve provides nothing.`);
      implementations[name] = methods;
      announce(name);
      return {
        remove() {
          if (implementations[name] !== methods)
            return;
          delete implementations[name];
          serve.request(providerActs.unprovide, { interface: name }).catch(reported);
        },
        tell: (event, payload) => server.emit(name, event, payload),
        ask: (event, payload) => ask(name, event, payload)
      };
    },
    tell: (name, event, payload) => server.emit(name, event, payload),
    ask,
    listened: () => [...kept.values()],
    async providersChanged(name) {
      if (device === undefined)
        return;
      const here = await device();
      const payload = { interface: name, device: here };
      const isHere = (listened) => listened.mod === cmodPluginName && listened.program === cmodPluginName && (listened.device === undefined || listened.device.id === here.id);
      for (const { caller, listen } of kept.values()) {
        if (listen.interface === providersInterface && listen.event === "Change" && listen.kind === "on" && isHere(listen) && isHeardAt(listen, [], payload))
          tell(caller, { id: listen.id, payload }, unaborted).catch(reported);
      }
    },
    forget(caller) {
      for (const each of [...kept.values()].filter((listened) => listened.caller === caller))
        stopListening(caller, each.listen.id);
    },
    handler(method, params, signal) {
      const isProvided = method === listenMethod || method === unlistenMethod || !method.startsWith("$/") && method.includes(".");
      return isProvided ? Promise.resolve(handle(method, params, signal)) : undefined;
    },
    async replay() {
      await Promise.all(Object.keys(implementations).map(announce));
    }
  };
}

// node_modules/@cmodjs/core/runtime/state.js
var lifetimes = ["memory", "session", "project", "global"];
var keptProjects = 20;
var listeners = new WeakMap;
function sessionKeyOf(name, key, session) {
  return `${name}.${key}.sessions.${session}`;
}
async function sessionsWith(claude, name, key, value) {
  const prefix = sessionKeyOf(name, key, "");
  const found = [];
  for (const stored of (await claude.store.keys()).filter((each) => each.startsWith(prefix))) {
    if (await claude.store.get(stored) === value)
      found.push(stored.slice(prefix.length));
  }
  return found;
}
function createState({ name, initial, session, root, claude, report, changed: redraw, forkParent }) {
  const changed = () => {
    redraw();
    for (const listener of listeners.get(state) ?? [])
      listener();
  };
  const declared = declaredGroups(name, initial);
  const current = copied(declared);
  let projectRoot = root;
  let sessionId = session;
  let turn = Promise.resolve();
  const inTurn = (task) => {
    const run = turn.then(task);
    turn = Promise.allSettled([run]);
    return run;
  };
  const ownersKey = (lifetime, key) => lifetime === "project" ? `${name}.${key}.projects.` : sessionKeyOf(name, key, "");
  const storeKey = (lifetime, key, owner) => lifetime === "global" ? `${name}.${key}` : `${ownersKey(lifetime, key)}${owner}`;
  const read = (lifetime, key, owner) => claude.store.get(storeKey(lifetime, key, owner));
  const write = async (lifetime, key, value, owner) => {
    if (lifetime !== "project")
      return claude.store.set(storeKey(lifetime, key, owner), value);
    await claude.store.delete(storeKey(lifetime, key, owner));
    await claude.store.set(storeKey(lifetime, key, owner), value);
    const owners = (await claude.store.keys()).filter((stored) => stored.startsWith(ownersKey(lifetime, key)));
    for (const oldest of owners.slice(0, -keptProjects))
      await claude.store.delete(oldest);
  };
  const transcriptsKey = `${name}.$transcripts.`;
  const forgetEndedSessions = async (current) => {
    const stored = await claude.store.keys();
    const ended = async (recorded) => {
      const transcript = await claude.store.get(recorded);
      return typeof transcript !== "string" || !await claude.fs.exists(transcript);
    };
    const owners = stored.filter((key) => key.startsWith(transcriptsKey) && key !== `${transcriptsKey}${current}`);
    await Promise.all(owners.map(async (recorded) => {
      if (!await ended(recorded))
        return;
      const owner = recorded.slice(transcriptsKey.length);
      await Promise.all(stored.filter((key) => key.startsWith(`${name}.`) && key.endsWith(`.sessions.${owner}`)).map((value) => claude.store.delete(value)));
      await claude.store.delete(recorded);
    }));
  };
  const loadGroups = async (only, next) => {
    const loaded = [];
    for (const lifetime of only) {
      for (const key of Object.keys(declared[lifetime]))
        loaded.push([lifetime, key, lifetime === "memory" ? undefined : await read(lifetime, key, lifetime === "project" ? next.root : next.session)]);
    }
    projectRoot = next.root;
    sessionId = next.session;
    for (const [lifetime, key, saved] of loaded)
      current[lifetime][key] = saved === undefined ? declared[lifetime][key] : frozen(name, `${lifetime}.${key}`, saved);
    changed();
  };
  const copySession = async (from, to) => {
    for (const key of Object.keys(declared.session)) {
      const saved = await read("session", key, from);
      if (saved !== undefined)
        await write("session", key, saved, to);
    }
  };
  const hasSaved = async (owner) => (await claude.store.keys()).some((key) => key.startsWith(`${name}.`) && key.endsWith(`.sessions.${owner}`));
  const group = (lifetime) => new Proxy(current[lifetime], {
    set(target, key, value) {
      if (typeof key !== "string")
        throw new Error(`${name}: mod.state.${lifetime} keys are text, not ${String(key)}.`);
      if (!Object.hasOwn(declared[lifetime], key))
        throw new Error(`${name}: mod.state.${lifetime}.${key} is not declared. Add it to state.${lifetime} in defineMod with its starting value.`);
      if (Object.is(target[key], value))
        return true;
      target[key] = frozen(name, `${lifetime}.${key}`, value);
      if (lifetime !== "memory") {
        const owner = lifetime === "project" ? projectRoot : sessionId;
        inTurn(() => write(lifetime, key, value, owner)).catch((error) => {
          report({ id: `state:${lifetime}.${key}`, message: `Could not keep state.${lifetime}.${key}`, error });
        });
      }
      changed();
      return true;
    }
  });
  const state = Object.freeze(Object.fromEntries(Object.keys(initial).map((lifetime) => [lifetime, group(lifetime)])));
  return {
    state,
    get root() {
      return projectRoot;
    },
    changed,
    load: () => inTurn(async () => {
      if (Object.keys(declared.session).length > 0 && !await hasSaved(sessionId)) {
        const parent = await forkParent();
        if (parent !== undefined)
          await copySession(parent, sessionId);
      }
      return loadGroups(lifetimes, { root: projectRoot, session: sessionId });
    }),
    moveTo: (nextRoot) => inTurn(async () => nextRoot === projectRoot ? undefined : loadGroups(["project"], { root: nextRoot, session: sessionId })),
    switchSession: (nextSession, source, transcript) => inTurn(async () => {
      if (Object.keys(declared.session).length > 0) {
        await claude.store.set(`${transcriptsKey}${nextSession}`, transcript);
        forgetEndedSessions(nextSession).catch((error) => report({ id: "state:sessions", message: "Could not forget the session values of ended sessions", error }));
      }
      if (nextSession === sessionId)
        return;
      if (source === "fork")
        await copySession(sessionId, nextSession);
      return loadGroups(["memory", "session"], { root: projectRoot, session: nextSession });
    })
  };
}
function declaredGroups(name, initial) {
  const groups = { memory: {}, session: {}, project: {}, global: {} };
  for (const [lifetime, values] of Object.entries(initial)) {
    if (!isLifetime(lifetime))
      throw new Error(`${name}: state.${lifetime} is not a lifetime. Put each value in state.memory, state.session, state.project, or state.global.`);
    if (!isPlainObject(values))
      throw new Error(`${name}: state.${lifetime} is not an object of values. Write state: { ${lifetime}: { key: value } }.`);
    for (const [key, value] of Object.entries(values))
      groups[lifetime][key] = frozen(name, `${lifetime}.${key}`, value);
  }
  return groups;
}
function copied(groups) {
  return { memory: { ...groups.memory }, session: { ...groups.session }, project: { ...groups.project }, global: { ...groups.global } };
}
function isLifetime(group) {
  return lifetimes.includes(group);
}
function frozen(name, path, value) {
  const isArray = Array.isArray(value);
  if (!isArray && !isPlainObject(value))
    return value;
  const copy = isArray ? value.map((item) => frozen(name, path, item)) : Object.fromEntries(Object.entries(value).map(([field, item]) => [field, frozen(name, path, item)]));
  const example = isArray ? `mod.state.${path} = [...mod.state.${path}, item]` : `mod.state.${path} = { ...mod.state.${path}, field: value }`;
  const refuse = () => {
    throw new Error(`${name}: mod.state.${path} cannot change in place. Assign it a new value, such as ${example}, so the mod redraws and keeps it.`);
  };
  return new Proxy(Object.freeze(copy), { set: refuse, defineProperty: refuse, deleteProperty: refuse });
}
function isPlainObject(value) {
  if (typeof value !== "object" || value === null)
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// node_modules/@cmodjs/core/runtime/conversations.js
var relayKinds = new Set(["act", "goal", "taskEnd"]);
var isRelay = (value) => isObject(value) && relayKinds.has(value["kind"]);
var bufferedTaskRows = 200;
var questionTool = "AskUserQuestion";
var permissionPrompt = "permission prompt";
var carryOn = "The conversation was compacted. Carry on with the work from before the compaction.";
var devCommands = { reloadPlugins: "reload-plugins", reloadSkills: "reload-skills", restart: "restart" };
var carriedOn = (command) => `cmod ran /${command}. Carry on with the work from before it.`;
var isReplying = (answer) => isObject(answer) && answer["isReplying"] === true;
function createReplies(after) {
  const expected = new Map;
  const waited = (slot, mod, method, ms, cancel) => {
    let timer;
    let stop = () => {
      return;
    };
    return new Promise((resolve, reject) => {
      timer = after(ms, () => reject(new Error(`${mod} did not reply to ${method} within ${ms / 1000} s.`)));
      stop = () => reject(cancel?.reason);
      if (cancel?.aborted === true)
        stop();
      else
        cancel?.addEventListener("abort", stop, { once: true });
      slot.settle = resolve;
    }).finally(() => {
      timer?.cancel();
      cancel?.removeEventListener("abort", stop);
    });
  };
  return {
    async ask(mod, method, ms, cancel, call) {
      const replyTo = globalThis.crypto.randomUUID();
      const slot = { mod };
      expected.set(replyTo, slot);
      try {
        const answered = await call(replyTo);
        if (!isReplying(answered))
          return answered;
        const reply = slot.reply ?? await waited(slot, mod, method, ms, cancel);
        if (reply.error !== undefined)
          throw new Error(reply.error);
        return reply.value ?? null;
      } finally {
        expected.delete(replyTo);
      }
    },
    take(caller, input) {
      if (!isObject(input) || typeof input["replyTo"] !== "string")
        throw new Error("cmod:reply takes { replyTo, value } or { replyTo, error }.");
      const slot = expected.get(input["replyTo"]);
      if (slot === undefined || slot.mod !== caller)
        return;
      const reply = { replyTo: input["replyTo"], ...input["value"] === undefined ? {} : { value: input["value"] }, ...typeof input["error"] === "string" ? { error: input["error"] } : {} };
      if (slot.settle === undefined)
        slot.reply = reply;
      else
        slot.settle(reply);
    }
  };
}
var keptClosings = 200;
var keptMessages = 200;
var noneKept = { subscribed: {}, watched: {}, provided: [] };
function serveConversations({ claude, router, store, project, report, clear, keepsConnecting = true, sessionCode = () => [], provider, tell: toldBy }) {
  const folder = dataFolder(store, cmodPluginName);
  const goals = `${folder}/goals`;
  const listeners = `${folder}/listeners`;
  const replies = createReplies((ms, run) => claude.clock.after(ms, run));
  const tell = toldBy ?? ((caller, heard, signal) => replies.ask(caller, interfaceMethods.heard, longestMs + callDeadline.ms, signal, (replyTo) => new Promise((resolve) => claude.clock.after(0, () => resolve(claude.cmod.call({ to: caller, method: interfaceMethods.heard, input: { ...heard, replyTo } }))))));
  const heard = new Map;
  const subscribed = new Map;
  const watched = new Map;
  let listenerFiles = Promise.resolve();
  let session = noSession;
  let conversation = createConversation(emptyConversation(noSession));
  let starting = Promise.resolve();
  let listening = Promise.resolve();
  let hasHeardListeners = false;
  let live = [];
  const liveIds = new Set;
  const waitingRows = new Map;
  const engineTurns = new Map;
  let endsAfterTurn = false;
  let compactsAfterTurn;
  const commandsAfterTurn = new Set;
  const settingsAfterTurn = new Map;
  let reloadPlugins = async () => {
    await claude.command.run({ command: devCommands.reloadPlugins });
  };
  let isWorking = false;
  let waitingFor;
  let waitingOn;
  let contextPercent;
  let endedTurn;
  let failedWith;
  let repliedWith;
  let permissionMode;
  const openCalls = new Map;
  const intoTurn = [];
  const submitMail = async (text) => {
    const line = mailLineOf(text);
    if (line === undefined)
      return claude.prompt.submit({ text });
    const appended = await claude.session.append({ message: { type: "user", content: [{ type: "text", text }] } });
    if ("deny" in appended && typeof appended.deny === "string")
      throw new Error(`Claude Code refused the message: ${appended.deny}`);
    take(rowOfAppend({ uuid: appended.uuid, door: "note", origin: { kind: "plugin", name: cmodPluginName }, message: appended.message }, new Date().toISOString(), ""), undefined).catch((error) => report("append", "Missed a message", error));
    return claude.prompt.submit({ text: line });
  };
  const reportedJobs = new Map;
  const jobOf = (summary) => ({
    id: summary.id,
    type: summary.type,
    status: summary.status,
    description: summary.description,
    ...summary.command === undefined ? {} : { command: summary.command },
    ...summary.agent_type === undefined ? {} : { agentType: summary.agent_type },
    ...summary.server === undefined ? {} : { server: summary.server },
    ...summary.tool === undefined ? {} : { tool: summary.tool },
    ...summary.name === undefined ? {} : { name: summary.name }
  });
  const jobsNow = () => {
    const reported = [...reportedJobs.values()].flat();
    const known = new Set(reported.map((job) => job.id));
    const tracked = openTasks().filter((task) => !known.has(task.id)).map((task) => ({ id: task.id, type: "subagent", status: "running", description: task.title, ...task.agentType === undefined ? {} : { agentType: task.agentType }, startedAt: task.openedAt }));
    return [...reported, ...tracked];
  };
  const reportJobs = (agent, summaries) => {
    if (summaries === undefined)
      return;
    reportedJobs.set(agent, summaries.map(jobOf));
    tellStatus();
  };
  const endJobOf = (row) => {
    const text = textOf(row.content).trim();
    if (!text.startsWith("<task-notification"))
      return;
    const id = tagOf(text, "task-id");
    if (id === undefined)
      return;
    for (const [agent, jobs] of reportedJobs)
      if (jobs.some((job) => job.id === id))
        reportedJobs.set(agent, jobs.filter((job) => job.id !== id));
    tellStatus();
  };
  const tellStatus = () => {
    if (session === "")
      return;
    const open = [...openCalls.values()].at(-1);
    const openCall = open === undefined ? undefined : { tool: open.name, summary: callSummary(open.input) };
    const jobs = jobsNow();
    local.client.notify(sessionActs.status, { session, status: waitingFor !== undefined ? "waiting" : isWorking ? "busy" : "idle", hasBackgroundWork: jobs.length > 0, jobs, ...waitingFor === undefined ? {} : { waitingFor }, ...contextPercent === undefined ? {} : { contextPercent }, ...endedTurn === undefined ? {} : { lastTurn: endedTurn }, ...openCall === undefined ? {} : { openCall }, ...permissionMode === undefined ? {} : { permissionMode } });
  };
  const heardMode = (e) => {
    if (e.agent_id !== undefined || e.permission_mode === undefined || e.permission_mode === permissionMode)
      return;
    permissionMode = e.permission_mode;
    tellStatus();
  };
  router.add("classic.UserPromptSubmit", async (e, next) => {
    heardMode(e);
    return next(e);
  });
  const waitFor = (callId) => {
    const call = openCalls.get(callId);
    if (call === undefined)
      return;
    const question = call.name === questionTool ? questionOf(call.input) : undefined;
    waitingFor = question !== undefined ? { dialog: permissionPrompt, question } : { dialog: permissionPrompt, tool: call.name, input: call.input };
    waitingOn = callId;
    tellStatus();
  };
  const turnMoved = (isStarted) => {
    isWorking = isStarted;
    if (isStarted) {
      endedTurn = undefined;
      failedWith = undefined;
      repliedWith = undefined;
    }
    waitingFor = undefined;
    waitingOn = undefined;
    openCalls.clear();
    tellStatus();
  };
  router.add("turn.start", async (e, next) => {
    const agent = e.agentId ?? "";
    engineTurns.set(agent, e.turnId);
    if (agent === "")
      turnMoved(true);
    return next(e);
  });
  router.add("session.end", async (e, next) => {
    if (session !== "")
      local.client.notify(sessionActs.end, { session, reason: e.reason });
    return next(e);
  });
  router.add("turn.complete", async (e, next) => {
    const completed = await next(e);
    if (e.agentId !== undefined)
      return completed;
    const reason = e.reason === "answer" ? "answered" : e.reason === "aborted" ? "stopped" : "failed";
    const failure = e.reason === "refusal" ? e.refusal.explanation ?? e.refusal.category ?? "Claude refused to answer." : failedWith;
    endedTurn = { reason, at: new Date().toISOString(), ...reason === "failed" && failure !== undefined ? { failure } : {}, ...reason === "answered" && repliedWith !== undefined ? { reply: repliedWith } : {} };
    turnMoved(false);
    if (engineTurns.has(""))
      endTurn({ reason: "stopped" })({}, true);
    for (const { text, enter } of intoTurn.splice(0))
      enter(submitMail(text));
    return completed;
  });
  router.add("tool.call", async (e, next) => {
    if (e.agentId !== undefined)
      return next(e);
    openCalls.set(e.tool_use_id, { name: e.tool, input: toolInputOf(e) });
    if (e.tool === questionTool)
      waitFor(e.tool_use_id);
    else
      tellStatus();
    try {
      const result = await next(e);
      if (result.deny !== undefined || intoTurn.length === 0)
        return result;
      const taken = intoTurn.splice(0);
      for (const { text, enter } of taken)
        enter({ text });
      return { ...result, context: [...result.context ?? [], ...taken.map(({ text }) => text)] };
    } finally {
      openCalls.delete(e.tool_use_id);
      if (waitingOn === e.tool_use_id) {
        waitingFor = undefined;
        waitingOn = undefined;
      }
      tellStatus();
    }
  });
  router.add("classic.Notification", async (e, next) => {
    heardMode(e);
    const last = [...openCalls.keys()].at(-1);
    if (e.notification_type === "permission_prompt" && last !== undefined)
      waitFor(last);
    return next(e);
  });
  const endTurn = (ending, task) => (below, isInterrupted = false) => {
    if (below.block !== undefined)
      return below;
    engineTurns.delete(task ?? "");
    if (!isInterrupted)
      dispatch(conversation.endTurn(new Date().toISOString(), ending, task));
    if (task === undefined && endsAfterTurn)
      endSoon();
    if (task === undefined && compactsAfterTurn !== undefined && !isInterrupted)
      claude.clock.after(1, () => void compactNow());
    if (task === undefined && commandsAfterTurn.size > 0 && !isInterrupted)
      claude.clock.after(1, () => void runAfterTurn());
    if (task === undefined && settingsAfterTurn.size > 0 && !isInterrupted)
      claude.clock.after(1, () => void changeSettings());
    return below;
  };
  const compactNow = async () => {
    const asked = compactsAfterTurn;
    compactsAfterTurn = undefined;
    if (asked === undefined)
      return;
    try {
      await claude.command.run({ command: "compact", ...asked.keep === undefined ? {} : { args: asked.keep } });
      await claude.prompt.submit({ text: carryOn });
    } catch (error) {
      report("compact", "Could not compact the conversation", error);
    }
  };
  const carriesOnKey = () => sessionKeyOf(cmodPluginName, "carriesOn", session);
  const runCommand = async (command, carriesOn) => {
    const outlivesPlugin = command !== devCommands.reloadSkills;
    if (carriesOn && outlivesPlugin)
      await claude.store.set(carriesOnKey(), command);
    try {
      if (command === devCommands.reloadPlugins)
        await reloadPlugins();
      else if (command === devCommands.restart)
        await typeInTerminal("/restart\r");
      else
        await claude.command.run({ command });
    } catch (error) {
      if (carriesOn && outlivesPlugin)
        await claude.store.delete(carriesOnKey());
      throw error;
    }
    if (carriesOn && !outlivesPlugin)
      await claude.prompt.submit({ text: carriedOn(command) });
    if (carriesOn && command === devCommands.reloadPlugins)
      await carryOnAfterCommand();
  };
  const changeSettings = async () => {
    const asked = [...settingsAfterTurn];
    settingsAfterTurn.clear();
    for (const [command, args] of asked)
      await claude.command.run({ command, args }).catch((error) => report(command, `Could not run /${command}`, error));
  };
  const typeInTerminal = async (keys) => {
    const terminals = (await local.client.request(providerActs.providers, { interface: terminalInterface })).map((identity) => providerPeer(local.client, identity));
    const refused = [];
    for (const terminal of terminals) {
      try {
        await terminal.request(`${terminalInterface}.press`, [session, keys]);
        return;
      } catch (error) {
        refused.push(messageOf(error));
      }
    }
    throw new Error(`Claude Code restarts a session only when its terminal types /restart, and ${terminals.length === 0 ? `no program on this computer provides ${terminalInterface}` : `no terminal runs session ${session}: ${refused.join(" ")}`}.`);
  };
  const runAfterTurn = async () => {
    const asked = [...commandsAfterTurn];
    commandsAfterTurn.clear();
    for (const command of asked)
      await runCommand(command, true).catch((error) => report(command, `Could not run /${command}`, error));
  };
  const carryOnAfterCommand = async () => {
    const command = await claude.store.get(carriesOnKey());
    if (typeof command !== "string")
      return;
    await claude.store.delete(carriesOnKey());
    await claude.prompt.submit({ text: carriedOn(command) });
  };
  router.add("classic.Stop", async (e, next) => {
    reportJobs("", e.background_tasks);
    return endTurn({ reason: "answered", ...e.last_assistant_message === undefined ? {} : { answer: e.last_assistant_message } })(await next(e), next.signal.aborted);
  });
  router.add("classic.StopFailure", async (e, next) => {
    const text = e.error_details ?? e.last_assistant_message ?? String(e.error);
    failedWith = text;
    if (endedTurn?.reason === "failed" && endedTurn.failure === undefined) {
      endedTurn = { ...endedTurn, failure: text };
      tellStatus();
    }
    return endTurn({ reason: "failed", failure: text })(await next(e));
  });
  router.add("classic.SubagentStop", async (e, next) => {
    reportJobs(e.agent_id, e.background_tasks);
    return endTurn({ reason: "answered", ...e.last_assistant_message === undefined ? {} : { answer: e.last_assistant_message } }, AgentId.parse(e.agent_id))(await next(e), next.signal.aborted);
  });
  router.add("classic.Stop", async (e, next) => {
    const below = await next(e);
    if (below.block === undefined && !next.signal.aborted) {
      repliedWith = firstLine(e.last_assistant_message ?? "") || undefined;
    }
    return below;
  });
  const ended = (id) => new Error(`session ${id} has ended`);
  const call = (address) => addressCall((url, init) => claude.http.fetch(url, init), address);
  const held = interfaceListeners({ report: (error) => report("listen", "Missed a change a sessions provider told", error) });
  let ui = {};
  const liveTasksOver = async (saved, request) => {
    await starting;
    const closed = new Map(saved.flatMap((task) => task.closedAt === undefined ? [] : [[task.id, task]]));
    const kept = liveTasks().filter((task) => request["all"] === true || task.parent === request["task"]).map((task) => task.closedAt === undefined ? closed.get(task.id) ?? task : task);
    const running = await claude.agent.list().catch((error) => (claude.ui.warn("tasks:status", `cmod: the tasks show no status, because Claude Code listed no agents: ${messageOf(error)}`), []));
    const endedHere = new Map(kept.flatMap((task) => task.closedAt === undefined || task.status === undefined ? [] : [[task.id, task.status]]));
    const background = saved.flatMap(({ id, status, isBackground }) => status === undefined || isBackground !== true ? [] : [{ id, status: endedHere.get(id) ?? status }]);
    return tasksWithAgents(merged(saved, kept, (task) => task.id), [...running, ...background]);
  };
  const handle = async (method, params, signal) => {
    const answered = await held.handler(method, params, signal);
    if (answered !== undefined)
      return answered.result;
    if (method === sessionActs.tasks) {
      const { saved, options } = isObject(params) ? params : {};
      return liveTasksOver(Array.isArray(saved) ? saved : [], isObject(options) ? options : {});
    }
    if (method === sessionActs.act) {
      const { action, input, caller, task } = params;
      if (!isAct(action))
        throw new RpcError(rpcCodes.methodNotFound, (await unknownTo(`"${action}" action`)).message);
      if (action === "update" && caller === undefined && isObject(input) && input["metadata"] !== undefined)
        throw new RpcError(rpcCodes.invalidParams, "update takes the calling mod as its caller, the name of the metadata entry it sets.");
      return perform(caller ?? cmodPluginName, action, input, task);
    }
    if (method === sessionActs.ui) {
      const { method: called, args } = params;
      if (args[0] !== session)
        throw new RpcError(rpcCodes.notHeld, `The cmod plugin of session ${session} shows no UI of session ${String(args[0])}.`);
      const run = Object.hasOwn(ui, called) ? ui[called] : undefined;
      if (run === undefined)
        throw new RpcError(rpcCodes.methodNotFound, `The cmod plugin of session ${session} answers no ${uiInterface}.${called}.`);
      return run(...args);
    }
    const provided = served.handler(method, params, signal);
    if (provided !== undefined)
      return provided;
    throw new RpcError(rpcCodes.methodNotFound, `The cmod plugin of session ${session} answers no ${method}.`);
  };
  let ownPid;
  const processId = () => ownPid ??= claude.process.hookEnv().then((env) => {
    const pid = Number(env["CLAUDE_PID"]);
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  });
  const shellParent = async () => {
    const pid = await processId();
    if (pid === undefined)
      return;
    const listed = await claude.process.run(["/bin/ps", "-A", "-o", "pid=,ppid=,lstart="], { env: { TZ: "UTC", LC_ALL: "C" } });
    if (listed.exitCode !== 0) {
      claude.ui.warn("parent:ps", `cmod reads no parent of session ${session}, because ps exited ${listed.exitCode}: ${listed.stderr.trim()}`);
      return;
    }
    const processes = new Map(listed.stdout.split(`
`).flatMap((line) => {
      const [each, parent, ...started] = line.trim().split(/\s+/);
      return each === undefined || parent === undefined ? [] : [[Number(each), { parent: Number(parent), startedAt: started.join(" ") }]];
    }));
    const configRoot = await claude.env.configHome() ?? `${await claude.env.home()}/.claude`;
    for (let each = processes.get(pid)?.parent, steps = 0;each !== undefined && each > 1 && steps < 64; each = processes.get(each)?.parent, steps += 1) {
      const text = await claude.fs.read(`${configRoot}/sessions/${each}.json`).catch(ifMissing(undefined));
      const record = text === undefined ? undefined : JSON.parse(text);
      if (!isObject(record) || !SessionId.is(record["sessionId"]))
        continue;
      if (typeof record["procStart"] !== "string" || record["procStart"].replace(/\s+/g, " ") === processes.get(each)?.startedAt)
        return record["sessionId"];
    }
    return;
  };
  const branching = new Set;
  const branchAway = (id, olderProcess) => {
    if (branching.has(id))
      return;
    branching.add(id);
    claude.clock.after(0, () => void (async () => {
      await claude.command.run({ command: "branch" });
      const fork = await claude.session.id();
      claude.ui.toast(`Session ${id} already runs in Claude Code process ${olderProcess}, so this process continues as its fork ${fork}.`);
    })().catch((error) => report("branch", `Session ${id} runs in Claude Code process ${olderProcess} too, and this process could not fork away from it`, error)));
  };
  const registerSession = async (client) => {
    if (session === "")
      return;
    const id = session;
    const pid = await processId();
    const isHeadless = !await claude.session.isInteractive();
    const registered = await client.request(sessionActs.register, { session: id, project: project(), cwd: await claude.session.cwd(), acceptsMail: true, asksMail: true, ...isHeadless ? { isHeadless } : {}, ...pid === undefined ? {} : { pid } });
    if (registered?.olderProcess !== undefined && session === id)
      branchAway(id, registered.olderProcess);
  };
  let serveChanges;
  let isUnreached = false;
  let unreached = () => {
    return;
  };
  let storeChanged = () => {
    return;
  };
  const local = {
    client: connectRpc({
      call: call(`unix:${serveSocketPath(store)}`),
      handle,
      onConnect: async (client) => {
        isUnreached = false;
        await registerSession(client);
        tellStatus();
        await served.replay();
        await held.replay(client);
        storeChanged(undefined);
        await readEndedTasks();
      },
      onError: (error) => {
        if (!isUnreached)
          claude.ui.warn("serve:connect", `cmod: this session waits for cmod serve: ${messageOf(error)}`);
        isUnreached = true;
        unreached();
      },
      clock: claude.clock,
      keepsConnecting
    })
  };
  held.followProviders(local.client);
  held.listen(local.client, listeningOf(storeInterface, "on", "Change", [], undefined), (told) => storeChanged(told.part));
  const served = serveProviders({
    serve: local.client,
    listeners: held,
    ...provider === undefined ? {} : { provider },
    tell,
    sessionCode,
    session: () => session === noSession ? undefined : session,
    device: async () => {
      const { id, name } = await claude.device.read().catch((error) => {
        if (error instanceof MissingMachineId)
          return { id: noDevice, name: "" };
        throw error;
      });
      return { id, name };
    },
    after: (ms, run) => claude.clock.after(ms, run),
    report: (error) => report("providers", "A provider listener failed", error),
    changed: () => void saveListeners().catch((error) => report("listeners", "Could not keep the provider listeners of this session", error))
  });
  const otherProviders = async () => (await local.client.request(providerActs.providers, { interface: sessionsInterface })).map((identity) => ({ identity, peer: providerPeer(local.client, identity) }));
  const providers = async () => [local.client, ...(await otherProviders()).map((other) => other.peer)];
  async function* serveFirst() {
    yield local.client;
    for (const other of await otherProviders())
      yield other.peer;
  }
  const isNotHeld = (error) => error instanceof RpcError && error.code === rpcCodes.notHeld;
  const sessionsAsk = (client) => (method, args) => client.request(`${sessionsInterface}.${method}`, args);
  const firstHolding = async (items, ask) => {
    let last = new RpcError(rpcCodes.notHeld, "No sessions provider answers.");
    for await (const item of items) {
      try {
        return await ask(item);
      } catch (error) {
        if (!isNotHeld(error))
          throw error;
        last = error;
      }
    }
    throw last;
  };
  const read = async (id, part, options = {}) => firstHolding(serveFirst(), (client) => client.request(`${sessionsInterface}.read`, [id, part, { project: project(), ...options }])).catch((error) => {
    throw isNotHeld(error) ? new Error(`no session ${id} on any of your devices.`) : error;
  });
  const listAll = async (scope) => {
    const lists = await Promise.all((await providers()).map((client) => client.request(`${sessionsInterface}.sessions`, [scope]).catch((error) => client === local.client ? Promise.reject(error) : (report("store", "Lists no sessions of another sessions provider", error), []))));
    const seen = new Set;
    return lists.flat().filter((each) => !seen.has(each.id) && Boolean(seen.add(each.id)));
  };
  const actOn = async (target, action, input, context) => firstHolding(serveFirst(), (client) => client.request(`${sessionsInterface}.${action}`, [target, input, { project: project(), ...context }]));
  let color = { session: noSession };
  let onColor = () => {
    return;
  };
  const recolor = (id, picked) => {
    if (session !== id)
      return;
    color = { session: id, ...picked === undefined ? {} : { color: picked } };
    onColor(color);
  };
  const readColor = (id) => void listAll({ project: project(), everyProject: true, running: true }).then((running) => recolor(id, running.find((each) => each.id === id)?.color)).catch((error) => report("color", `Could not read the color of session ${id}`, error));
  router.add("command.run", async (e, next) => {
    const answer = await next(e);
    if (e.command !== "color" || session === "")
      return answer;
    if (e.args.trim() === "")
      readColor(session);
    else
      recolor(session, pickedColor(e.args));
    return answer;
  });
  const isUnderHere = (task, ancestor) => {
    for (let at = task, steps = 0;at !== undefined && steps < 64; at = conversation.state.tasks[at]?.parent, steps += 1)
      if (at === ancestor)
        return true;
    return false;
  };
  let lastTurn;
  const closings = new Map;
  let onTurnClosed = () => {
    return;
  };
  const dispatch = (changes) => {
    if (session !== "" && changes.some((change) => change.type === SubagentStart || change.type === SubagentEnd)) {
      local.client.notify(sessionActs.changed, { session, part: "tasks" });
      tellStatus();
    }
    for (const change of changes) {
      if ((change.type === TurnStart || change.type === TurnEnd2) && change.turn.prompt.task === undefined)
        lastTurn = change.turn;
      if (change.type === Message && !liveIds.has(change.message.id)) {
        live.push(change.message);
        liveIds.add(change.message.id);
        if (live.length > keptMessages)
          liveIds.delete(live.shift()?.id ?? "");
      }
      for (const [mod, sessions] of heard) {
        const subscriptions = [...sessions.get(session) ?? [], ...sessions.get(everySession) ?? []];
        if (!subscriptions.some(({ event, matcher }) => isHeardBy(event, matcher, change)))
          continue;
        claude.cmod.call({ to: mod, method: conversationMethods.changed, input: { session, change, isInProject: true } }).then(() => clear(`changed:${mod}`), (error) => isNotInstalled(mod, error) ? forgetMod(mod) : report(`changed:${mod}`, `Could not tell ${mod} about session ${session}`, error));
      }
    }
  };
  const post = async (to, relay) => {
    const sent = await claude.session.send({ to: { sessionId: to }, text: `<cmod-relay>${JSON.stringify(relay)}</cmod-relay>` });
    if (sent.isDelivered !== true)
      throw ended(to);
  };
  const onListenerFiles = (work) => {
    const next = listenerFiles.then(work);
    listenerFiles = next.catch((error) => claude.ui.warn("listeners:files", `cmod: reading or writing the mods' listeners failed: ${messageOf(error)}`));
    return next;
  };
  const keptOf = () => ({
    subscribed: Object.fromEntries([...subscribed].map(([caller, lists]) => [caller, Object.fromEntries(lists)])),
    watched: [...watched.values()].reduce((all, watch) => ({ ...all, [watch.mod]: { ...all[watch.mod], [watch.target]: watch.list } }), {}),
    provided: served.listened()
  });
  const saveListeners = (isEnding = false) => {
    const at = session;
    if (at === "")
      return Promise.resolve();
    return onListenerFiles(() => claude.fs.write(`${listeners}/${at}.json`, JSON.stringify(isEnding ? noneKept : keptOf())));
  };
  const restoreListeners = () => {
    const at = session;
    return onListenerFiles(async () => {
      const read = JSON.parse(await claude.fs.read(`${listeners}/${at}.json`).catch(ifMissing("{}")));
      for (const [caller, lists] of Object.entries(read.subscribed ?? {}))
        if (!subscribed.has(caller))
          for (const [id, list] of Object.entries(lists))
            hear(caller, id, list);
      for (const [caller, targets] of Object.entries(read.watched ?? {}))
        for (const [target, list] of Object.entries(targets))
          if (!watched.has(`${caller}
${target}`))
            watch(caller, target, list);
      const listening = served.listened();
      for (const { caller, listen } of read.provided ?? [])
        if (!listening.some((each) => each.caller === caller && each.listen.id === listen.id))
          served.answer(interfaceMethods.listen, listen, caller)?.catch((error) => report("listeners", `Could not listen again for ${caller} on ${listen.interface}`, error));
    });
  };
  const hear = (caller, id, list) => {
    const sessions = heard.get(caller) ?? new Map;
    sessions.set(id, list.map(({ event, matcher }) => ({ event, matcher: matcher === undefined ? undefined : receivedMatcher(matcher) })));
    heard.set(caller, sessions);
    const lists = subscribed.get(caller) ?? new Map;
    lists.set(id, list);
    subscribed.set(caller, lists);
  };
  const watch = (caller, target, list) => {
    const key = `${caller}
${target}`;
    if (list.length === 0)
      watched.delete(key);
    else
      watched.set(key, { mod: caller, target, list });
  };
  const forgetMod = (mod) => {
    const wasProvided = served.listened().some((each) => each.caller === mod);
    served.forget(mod);
    const wasHeard = heard.delete(mod) || wasProvided;
    subscribed.delete(mod);
    clear(`changed:${mod}`);
    const wasWatching = [...watched.keys()].filter((key) => key.startsWith(`${mod}
`));
    for (const key of wasWatching)
      watched.delete(key);
    if (wasHeard || wasWatching.length > 0)
      saveListeners().catch((error) => report("listeners", `Kept the listeners of ${mod}, which left this session`, error));
  };
  const changeGoal = (task, text) => dispatch(task === undefined ? conversation.changeGoal(text) : [{ type: GoalChange, goal: { text, task } }]);
  const place = () => {
    const { context, contextOpenedAt, turn, tasks, taskTurns, openCalls } = conversation.state;
    return { session, context, contextOpenedAt, ...turn === undefined ? {} : { turn }, tasks, taskTurns, ...openCalls === undefined ? {} : { openCalls } };
  };
  const deciders = (event) => {
    const own = [...watched.values()].filter((each) => (each.target === session || each.target === everySession) && each.list.some((listened) => listened.event === event));
    return [...new Map(own.map((each) => [each.mod, { mod: each.mod, list: each.list }])).values()];
  };
  const waitsFor = (list, event) => Math.max(...list.filter((listened) => listened.event === event).map(({ timeoutMs = listenerMs }) => timeoutMs)) + callDeadline.ms;
  const askHere = async ({ mod, list }, event, change, cancel, process) => {
    const input = { session, event, change, isInProject: true, ...process === undefined ? {} : { process } };
    const asked = event === Mail ? replies.ask(mod, conversationMethods.before, waitsFor(list, event), cancel, (replyTo) => claude.cmod.call({ to: mod, method: conversationMethods.before, input: { ...input, replyTo } })) : claude.cmod.call({ to: mod, method: conversationMethods.before, input });
    return asked.catch((error) => {
      if (!isNotInstalled(mod, error))
        throw error;
      forgetMod(mod);
      return;
    });
  };
  const refuses = (decider, event, change) => {
    if (!beforeAnswerKeys[event].includes("refuse"))
      return false;
    return decider.list.some(({ event: heardEvent, matcher, scope, onFailure }) => onFailure === "refuse" && (change === undefined ? heardEvent === event : isInScope(scope ?? {}, session, change, isUnderHere) && isHeardBy(heardEvent, matcher === undefined ? undefined : receivedMatcher(matcher), change)));
  };
  const wants = async (event) => {
    await listening;
    return deciders(event).length > 0;
  };
  const failedBefore = (event, change, error) => {
    if (!hasHeardListeners)
      return { refuse: `${cmodPluginName}: ${error.message}` };
    const changed = change(place());
    const refusing = deciders(event).find((decider) => refuses(decider, event, changed));
    return refusing === undefined ? undefined : { refuse: `${refusing.mod}: ${error.message}` };
  };
  const decide = (cancel, process) => {
    return (event, change) => foldBefore(event, change, deciders(event).map((decider) => async (latest) => cancel?.aborted === true ? undefined : askHere(decider, event, latest, cancel, process)), (error) => {
      if (cancel?.aborted !== true)
        report(`before:${event}`, `Passed the ${event} on without a mod's answer`, error);
    });
  };
  const recordCompaction = async (e, next) => {
    const compacted = await next(e);
    if (e.trigger === "precompute" || compacted.skip !== undefined || session === "")
      return compacted;
    const at = new Date().toISOString();
    const boundary = { id: MessageId.parse(`compact:${e.agentId ?? session}:${at}`), at, type: "system", name: "compact_boundary", isMeta: false, isSummary: false, content: [] };
    take(boundary, agentOf(e.agentId)).catch((error) => report("compact", "Missed a compaction", error));
    return compacted;
  };
  router.add("session.compact", recordCompaction, (e, _error, next) => recordCompaction(e, next));
  const offers = installBefore({
    claude,
    router,
    hooks: {
      place: async () => {
        await starting;
        return place();
      },
      wants,
      fold: decide,
      failedBefore
    }
  });
  const listenToServe = () => {
    serveChanges?.remove();
    serveChanges = held.listen(local.client, listeningOf(sessionsInterface, "on", "Change", [session], { part: ["tasks", "goal"] }), (change) => {
      if (change.part === "tasks")
        readEndedTasks();
      if (change.part === "goal")
        rereadGoal();
    });
  };
  const start = (id, source, agentType) => {
    if (id === session)
      return;
    const previous = session;
    session = id;
    live = [];
    liveIds.clear();
    waitingRows.clear();
    const runsAs = agentType === undefined ? {} : { agentType };
    conversation = createConversation({ ...emptyConversation(id), ...runsAs });
    contextPercent = undefined;
    endedTurn = undefined;
    failedWith = undefined;
    turnMoved(false);
    const isNew = source === "startup" || source === "clear";
    const enteredAt = new Date().toISOString();
    if (!isNew)
      readColor(id);
    starting = isNew ? Promise.resolve(dispatch(conversation.startContext(new Date().toISOString()))) : read(id, "state").then((state) => {
      if (session === id && state !== null)
        conversation = createConversation({ ...emptyConversation(id), ...state, ...runsAs });
    }, (error) => report("state", `Starts session ${id} without its earlier turns`, error));
    const restored = restoreListeners().catch((error) => report("listeners", "Could not read back the mods' listeners of this session", error));
    starting = Promise.all([starting, restored]).then(() => {
      return;
    });
    hasHeardListeners = false;
    const registering = registerSession(local.client).then(() => {
      if (session !== id)
        return;
      hasHeardListeners = true;
      tellStatus();
    }, (error) => claude.ui.warn("serve:register", `cmod: other sessions reach session ${id} once cmod serve answers: ${messageOf(error)}`));
    listening = Promise.all([restored, registering]).then(() => {
      return;
    });
    listenToServe();
    readEndedTasks();
    if (!isNew)
      starting.then(() => endTasksOfEarlierProcess(id, enteredAt)).catch((error) => report("tasks", "Could not end the background tasks of its earlier process", error));
    starting.then(carryOnAfterCommand).catch((error) => report("carry-on", "Could not prompt Claude to carry on after a command", error));
    starting.then(() => describeStart(id, isNew || source === "fork")).catch((error) => report("metadata", `Could not record who started session ${id} and its metadata`, error));
    if (heard.size === 0 && watched.size === 0 && served.listened().length === 0)
      return;
    Promise.all([previous === "" ? undefined : onListenerFiles(() => claude.fs.write(`${listeners}/${previous}.json`, JSON.stringify(noneKept))), saveListeners()]).catch((error) => report("follow", "Kept telling the mods about the session from before", error));
  };
  let described;
  let onMetadata = () => {
    return;
  };
  const heldMetadata = async () => conversation.state.metadata ?? { harness: claudeCodeHarness, isHeadless: !await claude.session.isInteractive(), metadata: {} };
  const tellMetadata = async (id) => {
    const metadata = await heldMetadata();
    if (session !== id)
      return;
    described = { session: id, ...metadata };
    onMetadata(described);
    return described;
  };
  let describing = Promise.resolve();
  const describe = (change) => {
    const written = describing.then(async () => {
      const id = session;
      const metadata = change(await heldMetadata());
      const appended = await claude.session.append({ message: { type: "system", content: [{ type: "text", text: sessionMetadataText(metadata) }] } });
      if ("deny" in appended && typeof appended.deny === "string")
        throw new Error(`Claude Code refused the session's metadata row: ${appended.deny}`);
      conversation.changeMetadata(metadata);
      return await tellMetadata(id) ?? { session: id, ...metadata };
    });
    describing = Promise.allSettled([written]);
    return written;
  };
  const describeStart = async (id, isNew) => {
    if (isNew) {
      const [{ env }, isInteractive] = await Promise.all([claude.settings.read(), claude.session.isInteractive()]);
      const started = startedMetadata(env, !isInteractive);
      const parent = started.parent ?? await shellParent();
      if (session === id)
        await describe(() => ({ ...started, ...parent === undefined ? {} : { parent } }));
      const color = startedColor(env);
      if (session === id && color !== undefined)
        await claude.command.run({ command: settingCommands.color, args: color });
    }
    await tellMetadata(id);
  };
  const update = async (caller, input) => {
    const changes = updateOf(input);
    const { metadata } = changes;
    if (metadata !== undefined)
      withMetadataEntry((await heldMetadata()).metadata, caller, metadata);
    for (const [setting, command] of Object.entries(settingCommands)) {
      const value = changes[setting];
      if (value === undefined)
        continue;
      if (engineTurns.has(""))
        settingsAfterTurn.set(command, value);
      else
        await claude.command.run({ command, args: value });
    }
    if (metadata === undefined)
      return null;
    return describe((held) => ({ ...held, metadata: withMetadataEntry(held.metadata, caller, metadata) }));
  };
  const openTasks = () => liveTasks().filter((task) => task.isBackground === true && task.closedAt === undefined);
  const openTask = (id) => openTasks().find((task) => task.id === id);
  const endTasksOfEarlierProcess = async (id, enteredAt) => {
    const earlier = openTasks().filter((task) => task.openedAt < enteredAt);
    if (earlier.length === 0)
      return;
    const running = new Set((await claude.agent.list()).map((agent) => agent.id));
    if (session !== id)
      return;
    for (const task of earlier)
      if (!running.has(task.id))
        dispatch(conversation.endSubagent({ ...task, status: "killed" }, enteredAt));
  };
  const readEndedTasks = async () => {
    if (session === "")
      return;
    await starting;
    if (openTasks().length === 0)
      return;
    const saved = await read(session, "tasks").catch((error) => (report("tasks", "Could not read whether its background tasks ended", error), []));
    for (const task of saved)
      if (task.closedAt !== undefined && openTask(task.id) !== undefined)
        dispatch(conversation.endSubagent(task, task.closedAt));
  };
  const rereadGoal = async () => {
    const { text } = await read(session, "goal");
    if (text !== conversation.state.goal)
      changeGoal(undefined, text);
  };
  const take = async (row, task) => {
    await starting;
    if (task !== undefined && conversation.state.tasks[task] === undefined) {
      const waiting = waitingRows.get(task) ?? [];
      waiting.push(row);
      waitingRows.set(task, waiting);
      if (waiting.length < bufferedTaskRows)
        return;
      waitingRows.delete(task);
      dispatch(conversation.startSubagent({ id: task, title: "", agentType: "general-purpose", openedBy: "", openedAt: row.at }));
      for (const each of waiting)
        dispatch(conversation.add(each, task));
      return;
    }
    endJobOf(row);
    dispatch(conversation.add(row, task));
    if (task !== undefined || row.type !== "system" || row.name !== "turn_duration" || lastTurn === undefined)
      return;
    closings.set(row.id, lastTurn);
    if (closings.size > keptClosings)
      closings.delete(closings.keys().next().value);
    onTurnClosed(lastTurn);
  };
  router.add("classic.SessionStart", async (e, next) => {
    start(SessionId.parse(e.session_id), e.source, e.agent_type);
    return next(e);
  });
  (async () => {
    const id = await claude.session.id();
    if (id === "")
      return;
    const isRunning = await claude.fs.exists((await claude.session.info()).transcriptPath);
    if (session === "" && isRunning)
      start(SessionId.parse(id), "resume", undefined);
  })().catch((error) => claude.ui.warn("serve:register", `cmod: other sessions reach this one after its next prompt: ${messageOf(error)}`));
  router.add("classic.SessionEnd", async (e, next) => {
    if (subscribed.size > 0 || watched.size > 0 || served.listened().length > 0)
      await saveListeners(true).catch((error) => report("follow", "Left its listeners registered", error));
    return next(e);
  });
  const recordAppend = async (e, next) => {
    const kept = await next(e);
    if (kept.deny !== undefined || session === "" || e.door === "queue")
      return kept;
    const cwd = e.message.type === "assistant" ? await claude.session.cwd() : "";
    take(rowOfAppend({ uuid: kept.uuid, door: e.door, origin: e.origin, message: kept.message }, new Date().toISOString(), cwd), agentOf(e.agentId)).catch((error) => report("append", "Missed a message", error));
    return kept;
  };
  router.add("session.append", recordAppend, (e, _error, next) => recordAppend(e, next));
  router.add("session.measure", async (e, next) => {
    const measured = await next(e);
    if (session === "")
      return measured;
    const usage = await usageOf(claude);
    dispatch([{ type: UsageChange, usage }]);
    if (usage.contextWindow.percent !== contextPercent) {
      contextPercent = usage.contextWindow.percent;
      tellStatus();
    }
    return measured;
  });
  const recordSpawn = async (e, next) => {
    const spawned = await next(e);
    if (spawned.deny !== undefined || spawned.agentId === undefined)
      return spawned;
    const id = AgentId.parse(spawned.agentId);
    await starting;
    const opened = { id, title: e.description, ...ownerOfSpawn(e.subagentType, session), model: spawned.model, openedBy: e.tool_use_id, openedAt: new Date().toISOString(), ...e.parentAgentId === undefined ? {} : { parent: AgentId.parse(e.parentAgentId) } };
    dispatch(conversation.startSubagent(opened));
    const waiting = waitingRows.get(id) ?? [];
    waitingRows.delete(id);
    for (const row of waiting)
      dispatch(conversation.add(row, id));
    return spawned;
  };
  router.add("agent.spawn", recordSpawn, (e, _error, next) => recordSpawn(e, next));
  router.add("session.receive", async (e, next) => {
    const sent = relayOf(e);
    if (sent === undefined)
      return next(e);
    const relay = JSON.parse(sent);
    claude.clock.after(0, () => void (isRelay(relay) ? received(relay) : refuse(relay)).catch((error) => report("relay", "Could not answer another session", error)));
    return { consumed: "cmod relay" };
  });
  const unknownTo = async (what) => new Error(`Session ${await claude.session.id()} runs cmod ${coreVersion}, which has no ${what}.`);
  const refuse = async (relay) => {
    if (!isObject(relay) || typeof relay["id"] !== "string" || typeof relay["from"] !== "string")
      return;
    await post(relay["from"], { kind: "answer", id: relay["id"], deny: (await unknownTo(`"${String(relay["kind"])}" relay`)).message });
  };
  const received = async (relay) => {
    if (relay.kind === "goal") {
      await starting;
      changeGoal(relay.task, relay.text);
      return;
    }
    if (relay.kind === "taskEnd") {
      await starting;
      dispatch(conversation.endSubagent(relay.task, relay.task.closedAt ?? new Date().toISOString()));
      return;
    }
    try {
      if (!isAct(relay.action))
        throw await unknownTo(`"${String(relay.action)}" action`);
      const value = await perform(relay.caller, relay.action, relay.input, relay.task);
      await post(relay.from, { kind: "answer", id: relay.id, value: value ?? null });
    } catch (error) {
      await post(relay.from, { kind: "answer", id: relay.id, deny: messageOf(error) });
    }
  };
  let endMessage;
  const exitNow = async () => {
    endsAfterTurn = false;
    const { isStopped } = await local.client.request(sessionActs.stop, { session, ...endMessage === undefined ? {} : { message: endMessage } });
    if (!isStopped)
      throw new Error(`cmod serve stopped no process of session ${session}, so it still runs.`);
  };
  const endSoon = () => claude.clock.after(0, () => void exitNow().catch((error) => report("end", `Could not end session ${session}`, error)));
  const perform = async (caller, action, input, task) => {
    await starting;
    if (action === "abort")
      return abortTurn(input, task);
    if (task !== undefined)
      return performInTask(caller, action, input, task);
    if (action === "usage")
      return usageOf(claude);
    if (action === "surfaces")
      return [...await claude.session.surfaces()];
    if (action === "update")
      return update(caller, input);
    if (action === "end") {
      endMessage = isObject(input) && typeof input["message"] === "string" ? input["message"] : undefined;
      if (engineTurns.has("")) {
        endsAfterTurn = true;
        return { ends: "afterTurn" };
      }
      endSoon();
      return { ends: "now" };
    }
    if (action === "compact") {
      const { keep } = isObject(input) ? input : {};
      compactsAfterTurn = typeof keep === "string" && keep.trim() !== "" ? { keep } : {};
      if (!engineTurns.has(""))
        claude.clock.after(0, () => void compactNow());
      return null;
    }
    if (action === "reloadPlugins" || action === "reloadSkills" || action === "restart") {
      if (engineTurns.has("")) {
        commandsAfterTurn.add(devCommands[action]);
        return { runs: "afterTurn" };
      }
      await runCommand(devCommands[action], false);
      return { runs: "now" };
    }
    if (action === "send") {
      const { type, text, as } = input;
      if (as === Session)
        throw new Error(`session ${session} cannot send as itself to itself.`);
      if (type === Note) {
        const appended = await claude.session.append({ message: { type: "user", content: [{ type: "text", text: modNote(caller, text) }] } });
        if ("deny" in appended && typeof appended.deny === "string")
          throw new Error(`Claude Code refused the note: ${appended.deny}`);
        return null;
      }
      const landed = (entered) => void Promise.resolve(entered).then((delivered) => {
        if ("drop" in delivered && typeof delivered.drop === "string")
          throw new Error(`Claude Code dropped the prompt: ${delivered.drop}`);
      }).catch((error) => report("send", "Could not deliver a message to this session", error));
      if (as !== Person && engineTurns.has(""))
        intoTurn.push({ text, enter: landed });
      else
        landed(as === Person ? claude.prompt.submit({ text, asUser: true }) : submitMail(text));
      return null;
    }
    if (action === "askMail") {
      const { mail, process } = input;
      return askMail(mail, process);
    }
    if (action === "tellMail") {
      dispatch([{ type: Mail, mail: input.mail }]);
      return null;
    }
    if (action === "startTask")
      return spawnTask(claude, input);
    if (action === "startBackgroundTask")
      return startBackground(taskStartArgsOf(input));
    if (action === "forkSession") {
      const fork = input;
      return startBackground(fork, SessionId.parse(fork.source), fork.at);
    }
    if (action === "fork" || action === "clone") {
      const fork = input;
      if (action === "clone" || fork.isBackground === true)
        return startBackground(fork, session, fork.at);
      if (fork.at !== undefined)
        throw new Error("a fork through a message runs as a background session. Add isBackground: true.");
      return spawnTask(claude, fork, session);
    }
    if (action === "visit" || action === "delete")
      return actOn(session, action, input, { caller });
    const { name, input: toolInput } = input;
    return resultOf2(place(), { name, input: toolInput, cwd: await claude.session.cwd() }, await claude.agent.call({ tool: name, input: toolInput }));
  };
  const abortTurn = async (input, task) => {
    const turnId = engineTurns.get(task ?? "");
    if (turnId === undefined)
      throw new Error(`no turn is running in ${task === undefined ? `session ${session}` : `task ${task}`}.`);
    const asked = isObject(input) ? input["turn"] : undefined;
    const open = task === undefined ? conversation.state.turn : conversation.state.taskTurns[task];
    if (asked !== undefined && open?.prompt.id !== asked)
      throw new Error(`turn ${String(asked)} has ended, so there is nothing to stop.`);
    await claude.turn.abort({ turnId });
    return null;
  };
  const performInTask = async (caller, action, input, task) => {
    const running = conversation.state.tasks[task];
    if (action === "usage")
      return read(session, "usage", { task });
    if (action === "surfaces")
      return running === undefined || running.closedAt !== undefined ? [] : [...await claude.session.surfaces()];
    if (action !== "send")
      throw new Error(`cmod: ${action} runs only on a session's own main loop.`);
    if (running === undefined || running.closedAt !== undefined)
      throw ended(task);
    const { type, text } = input;
    const sent = await claude.session.send({ to: { agentId: task }, text: type === Note ? modNote(caller, text) : text });
    if (sent.isDelivered !== true)
      throw ended(task);
    return null;
  };
  const startBackground = async (task, forkedFrom, at) => {
    if (task.title.trim() === "")
      throw new Error("a task needs a title.");
    const fresh = task;
    const asked = askedSubagent(task.title, fresh, forkedFrom);
    const answer = await beforeSubagent(asked);
    const owner = forkedFrom === undefined ? answer?.owner ?? {} : {};
    const settings = Object.fromEntries(Object.entries({ ...fresh, ...owner }).filter(([key]) => !forkKeys.has(key)));
    const folder = typeof settings["cwd"] === "string" ? settings["cwd"] : undefined;
    const here = await claude.session.cwd();
    const fork = forkedFrom === undefined ? undefined : { source: forkedFrom, ...at === undefined ? {} : { at } };
    const opened = await sessionsAsk(local.client)("start", [{ ...settings, title: answer?.title ?? task.title, prompt: answer?.prompt ?? task.prompt, ...task.device === undefined ? { cwd: folder === undefined ? here : ve(here, folder) } : folder === undefined ? {} : { cwd: folder }, parent: session, ...fork === undefined ? {} : { fork } }]);
    return startedSubagent(asked, opened);
  };
  const askedSubagent = (title, fresh, forkedFrom) => ({ id: unsavedTask, title, ...forkedFrom === undefined ? {} : { forkedFrom }, ...fresh.agentType === undefined ? {} : { agentType: fresh.agentType }, ...fresh.model === undefined ? {} : { model: fresh.model }, openedBy: "", openedAt: new Date().toISOString(), isBackground: true });
  const beforeSubagent = async (asked) => {
    const answer = await wants(SubagentStart) ? await decide()(SubagentStart, { type: SubagentStart, task: { ...asked, context: conversation.state.context } }) : undefined;
    if (answer?.refuse !== undefined)
      throw new Error(`a beforeSubagentStart listener refused the subagent: ${answer.refuse}`);
    return answer;
  };
  const askMail = async (mail, process) => {
    const answer = await wants(Mail) ? await decide(undefined, process)(Mail, { type: Mail, mail }) : undefined;
    return answer === undefined ? null : { ...answer.text === undefined ? {} : { text: answer.text }, ...answer.session === undefined ? {} : { session: answer.session }, ...answer.refuse === undefined ? {} : { refuse: answer.refuse } };
  };
  const startedSubagent = (asked, opened) => {
    const started = { ...asked, id: SubagentId.parse(opened.id), title: opened.title, ...opened.model === "" ? {} : { model: opened.model }, ...opened.startedAt === "" ? {} : { openedAt: opened.startedAt } };
    dispatch(conversation.startSubagent(started));
    return started;
  };
  const startSession = async (request) => {
    const asking = { cwd: project(), ...request };
    if (request["parent"] !== session)
      return local.client.request(`${sessionsInterface}.start`, [asking]);
    const fork = isObject(request["fork"]) ? request["fork"] : undefined;
    const { title, agentType, model } = request;
    const forkedFrom = fork === undefined ? undefined : SessionId.parse(fork["source"]);
    const asked = askedSubagent(typeof title === "string" ? title : "", { ...typeof agentType === "string" ? { agentType } : {}, ...typeof model === "string" ? { model } : {} }, forkedFrom);
    const answer = await beforeSubagent(asked);
    const owner = forkedFrom === undefined ? answer?.owner ?? {} : {};
    const opened = await local.client.request(`${sessionsInterface}.start`, [{ ...asking, ...owner, ...answer?.title === undefined ? {} : { title: answer.title }, ...answer?.prompt === undefined ? {} : { prompt: answer.prompt } }]);
    startedSubagent(asked, opened);
    return opened;
  };
  const merged = (saved, kept, key) => {
    const keptKeys = new Set(kept.map(key));
    return [...saved.filter((item) => !keptKeys.has(key(item))), ...kept];
  };
  const liveTurns = (task) => {
    const turn = typeof task === "string" ? conversation.state.taskTurns[task] : conversation.state.turn;
    return turn === undefined ? [] : [turn];
  };
  const openSubagents = () => Object.values(conversation.state.tasks).filter((task) => task.closedAt === undefined).map((task) => task.id);
  const liveTasks = () => Object.values(conversation.state.tasks).map((task) => ({
    id: task.id,
    title: task.title,
    ...task.agentType === undefined ? {} : { agentType: task.agentType },
    ...task.model === undefined ? {} : { model: task.model },
    openedBy: task.openedBy,
    openedAt: task.openedAt,
    ...task.closedAt === undefined ? {} : { closedAt: task.closedAt },
    ...task.status === undefined ? {} : { status: task.status },
    ...task.parent === undefined ? {} : { parent: task.parent },
    ...task.forkedFrom === undefined ? {} : { forkedFrom: task.forkedFrom },
    ...task.isBackground === true ? { isBackground: true } : {}
  }));
  const liveContext = (task) => {
    if (SubagentId.is(task)) {
      const running = conversation.state.tasks[task];
      return running === undefined ? [] : [{ number: running.context, openedAt: running.contextOpenedAt ?? running.openedAt, task, ...running.closedAt === undefined ? {} : { closedAt: running.closedAt } }];
    }
    const { context, contextOpenedAt } = conversation.state;
    return context === 0 ? [] : [{ number: context, openedAt: contextOpenedAt }];
  };
  const lastOf = (items, last) => typeof last === "number" ? items.slice(-last) : [...items];
  const isHeld = (kept, last) => typeof last === "number" && kept.length >= last;
  const fields = (request, keys) => Object.fromEntries(keys.flatMap((key) => request[key] === undefined ? [] : [[key, request[key]]]));
  const asHeld = (found) => {
    if (found.id !== session)
      return found;
    if (described?.session !== session)
      return { ...found, isRunning: true };
    const { parent: _parent, ...data } = found;
    const { session: _session, ...metadata } = described;
    return { ...data, ...metadata, isRunning: true };
  };
  const sessionNamed = async (id) => {
    for (const client of await providers()) {
      const found = await findSession(sessionsAsk(client), id);
      if (found !== undefined)
        return asHeld(found);
    }
    throw new Error(`no session ${id} on any of your devices.`);
  };
  const methods = {
    async[conversationMethods.sessions](request) {
      const found = await listAll({ project: project(), ...fields(request, ["since", "everyProject", "running", "metadata"]) });
      return found.map(asHeld);
    },
    [conversationMethods.harnesses]: () => local.client.request(`${sessionsInterface}.harnesses`, []),
    [conversationMethods.start]: (request) => startSession(request),
    [conversationMethods.session]: (request) => sessionNamed(String(request["session"])),
    async[conversationMethods.subscribeSession](request) {
      const id = String(request["session"]);
      const holders = [{ peer: local.client }, ...await otherProviders()];
      const subscribed = await firstHolding(holders, async ({ peer, identity }) => ({
        ...await peer.request(`${sessionsInterface}.subscribe`, [id, ...request["after"] === undefined ? [] : [request["after"]]]),
        ...identity === undefined ? {} : { provider: identity }
      })).catch((error) => {
        throw isNotHeld(error) ? new Error(`no session ${id} on any of your devices.`) : error;
      });
      return subscribed.snapshot === undefined ? subscribed : { ...subscribed, snapshot: asHeld(subscribed.snapshot) };
    },
    async[conversationMethods.search](request) {
      const record = fields(request, ["session", "task", "turn", "context", "isAgent"]);
      const options = { project: project(), ...fields(request, ["since", "everyProject", "running", "metadata", "before", "limit"]), record };
      const pages = await Promise.all((await providers()).map((client) => client.request(`${sessionsInterface}.search`, [String(request["text"]), options]).catch((error) => client === local.client ? Promise.reject(error) : [])));
      const found = fusedRanks(pages);
      return typeof request["limit"] === "number" ? found.slice(0, request["limit"]) : found;
    },
    async[conversationMethods.messages](request) {
      const id = String(request["session"]);
      const saved = () => read(id, "messages", fields(request, ["turn", "task", "after", "last", "around", "surrounding", "reader"]));
      if (id !== session || request["around"] !== undefined)
        return saved();
      await starting;
      const fits = (message) => (request["turn"] === undefined || message.turn === request["turn"]) && message.task === request["task"];
      const after = typeof request["after"] === "string" ? live.findIndex((message) => message.id === request["after"]) : -1;
      const kept = live.slice(after + 1).filter(fits);
      if (after >= 0 || isHeld(kept, request["last"]))
        return lastOf(kept, request["last"]);
      return lastOf(merged(await saved(), kept, (message) => message.id), request["last"]);
    },
    async[conversationMethods.turns](request) {
      const id = String(request["session"]);
      const saved = () => read(id, "turns", fields(request, ["task", "context", "last", "reader"]));
      if (id !== session)
        return saved();
      await starting;
      const kept = liveTurns(request["task"]).filter((turn) => request["context"] === undefined || turn.context === request["context"]);
      if (isHeld(kept, request["last"]))
        return lastOf(kept, request["last"]);
      return lastOf(merged(await saved(), kept, (turn) => turn.prompt.id), request["last"]);
    },
    async[conversationMethods.contexts](request) {
      const id = String(request["session"]);
      const saved = await read(id, "contexts", fields(request, ["task"])).catch((error) => {
        if (id === session && typeof request["task"] === "string")
          return [];
        throw error;
      });
      if (id !== session)
        return saved;
      await starting;
      return merged(saved, liveContext(request["task"]), (context) => String(context.number));
    },
    async[conversationMethods.tasks](request) {
      const id = String(request["session"]);
      return read(id, "tasks", request["all"] === true ? { all: true } : fields(request, ["task"]));
    },
    async[conversationMethods.goal](request) {
      const id = String(request["session"]);
      const task = typeof request["task"] === "string" ? request["task"] : undefined;
      if (id === session && task === undefined) {
        await starting;
        const text = conversation.state.goal;
        if (text !== undefined)
          return { text };
      }
      return read(id, "goal", task === undefined ? {} : { task });
    },
    async[conversationMethods.mail](request) {
      return read(String(request["session"]), "mail", fields(request, ["last"]));
    },
    async[conversationMethods.updateGoal](request) {
      const id = String(request["session"]);
      const task = SubagentId.is(request["task"]) ? request["task"] : undefined;
      const text = String(request["text"]);
      await claude.fs.write(`${goals}/${task ?? id}.txt`, text);
      await starting;
      if (id === session)
        changeGoal(task, text);
      else
        local.client.notify(sessionActs.changed, { session: id, part: "goal" });
      return null;
    },
    async[conversationMethods.subscribe](request, caller) {
      if (caller === undefined)
        throw new Error("cmod hears no caller for this subscription.");
      const id = String(request["session"]);
      const list = Array.isArray(request["subscriptions"]) ? request["subscriptions"] : [];
      hear(caller, id, list);
      await saveListeners();
      return null;
    },
    async[conversationMethods.watchBefore](request, caller) {
      if (caller === undefined)
        throw new Error("cmod hears no caller for this before listener.");
      const target = String(request["session"]);
      const list = Array.isArray(request["subscriptions"]) ? request["subscriptions"] : [];
      watch(caller, target, list);
      await saveListeners();
      return null;
    },
    async[conversationMethods.reply](request, caller) {
      replies.take(caller, request);
      return null;
    },
    async[conversationMethods.invalidateOffers](request) {
      offers.invalidateOffers(openSubagents(), request["breakPromptCache"] === true);
      return null;
    },
    async[conversationMethods.act](request, caller) {
      if (caller === undefined)
        throw new Error("cmod hears no caller for this action.");
      const target = String(request["session"]);
      const action = String(request["action"]);
      const task = typeof request["task"] === "string" ? request["task"] : undefined;
      if (action === replacedLabel)
        throw new Error(`${caller}: cmod 10.0.0 replaced labels with metadata. Call session.update({ metadata }) instead.`);
      if (!isAct(action))
        throw new Error(`cmod takes no action named ${action}.`);
      if (target === await claude.session.id())
        return perform(caller, action, request["input"], task);
      const input = action === "send" && task === undefined ? await fromHere(request["input"]) : request["input"];
      return actOn(target, action, input, { caller, ...task === undefined ? {} : { task } });
    }
  };
  const fromHere = async (input) => {
    if (!isObject(input) || input["as"] !== Session || input["from"] !== undefined)
      return input;
    return { ...input, from: { session, title: (await sessionNamed(session)).title } };
  };
  return {
    onUnreached(listener) {
      unreached = listener;
      if (isUnreached)
        listener();
    },
    onStoreChange(listener) {
      storeChanged = listener;
    },
    onReloadPlugins(reload) {
      reloadPlugins = reload;
    },
    tellStore(part) {
      local.client.request(methodName(storeInterface, "changed"), [part]).catch((error) => {
        if (!isConnectionGone(error) && !(error instanceof RpcError && error.code === rpcCodes.methodNotFound))
          report("store", `Could not tell the other sessions that ${part} changed`, error);
      });
    },
    async close() {
      serveChanges?.remove();
      await local.client.close();
    },
    turnClosedBy: (rowId) => closings.get(rowId),
    onTurnClosed(listener) {
      onTurnClosed = listener;
    },
    color: () => color,
    onColor(listener) {
      onColor = listener;
    },
    metadata: () => described,
    onMetadata(listener) {
      onMetadata = listener;
    },
    moved() {
      registerSession(local.client).catch((error) => report("register", "Other sessions see this session in its old project until cmod serve answers", error));
    },
    serveUi(methods) {
      ui = methods;
    },
    tellUi(event, payload) {
      if (session !== "")
        local.client.notify(sessionActs.uiEvent, { event, payload });
    },
    tellProviders(names) {
      for (const name of names)
        served.providersChanged(name).catch((error) => report("providers", `Could not tell the mods that a provider of ${name} came or went`, error));
    },
    provide: (name, methods) => served.provide(name, methods),
    async answer(e) {
      const method = methods[e.method];
      const forProviders = method === undefined ? served.answer(e.method, e.input, e.caller) : undefined;
      if (method === undefined && forProviders === undefined)
        return;
      try {
        return { value: method === undefined ? await forProviders : await method(isObject(e.input) ? e.input : {}, e.caller) };
      } catch (error) {
        return { deny: messageOf(error) };
      }
    }
  };
}
function taskStartArgsOf(sent) {
  const { machine, ...task } = sent;
  return machine === undefined || task.device !== undefined ? task : { ...task, device: machine };
}
var replacedLabel = "label";
var forkKeys = new Set(["fork", "isBackground", "at", "source"]);
var fusionK = 60;
function fusedRanks(pages) {
  const fused = new Map;
  for (const page of pages)
    page.forEach((message, rank) => {
      const key = `${message.session}
${message.id}`;
      const kept = fused.get(key) ?? { message, score: 0 };
      kept.score += 1 / (fusionK + rank + 1);
      fused.set(key, kept);
    });
  return [...fused.values()].sort((first, second) => second.score - first.score || second.message.at.localeCompare(first.message.at)).map(({ message }) => message);
}

// node_modules/@cmodjs/core/runtime/announce.js
var announcementMs = 1e4;
async function announcementOf(claude, plugin, added, openSettings) {
  const manifest = jsonOf(await claude.fs.read(`${plugin.root}/.claude-plugin/plugin.json`).catch(ifMissing(undefined)));
  const { program, hotkeys } = plugin.steps;
  const rules = (await claude.fs.list(`${plugin.root}/rules`).catch(ifMissing([]))).filter((entry) => entry.kind === "file" && entry.name.endsWith(".md")).map((entry) => entry.name.slice(0, -".md".length)).toSorted();
  const lines = [
    isObject(manifest) && typeof manifest["description"] === "string" ? manifest["description"] : undefined,
    added.length > 0 ? `Adds ${listed(added)}.` : undefined,
    rules.length > 0 ? `Adds ${rules.length} ${rules.length === 1 ? "rule" : "rules"}: ${listed(rules)}.` : undefined,
    program === undefined ? undefined : `Installed the ${program} program.`,
    ...Object.values(hotkeys ?? {}).flatMap(({ title, default: combo }) => combo === undefined ? [] : [`Binds ${combo} to ${title}.`])
  ].filter((line) => line !== undefined);
  return { message: "Installed", ...lines.length === 0 ? {} : { description: lines.join(`
`) }, action: { label: "Settings", onClick: () => openSettings() } };
}
function jsonOf(text) {
  try {
    return text === undefined ? undefined : JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError)
      return;
    throw error;
  }
}

// node_modules/@cmodjs/core/runtime/engine.js
var engines = new WeakMap;
function keepEngine(mod, engine) {
  engines.set(mod, engine);
}
function engineOf(mod) {
  const engine = engines.get(mod);
  if (engine === undefined)
    throw new Error("This mod has not started, so it reaches no Claude Code calls yet.");
  return engine;
}

// node_modules/@cmodjs/core/runtime/programs.js
function lastLineOf(text) {
  const trimmed = text.trim();
  return trimmed === "" ? undefined : trimmed.slice(trimmed.lastIndexOf(`
`) + 1).trim();
}
function cmodError(stderr, command) {
  const line = lastLineOf(stderr) ?? "";
  const prefix = `cmod ${command}: `;
  return line.startsWith(prefix) ? line.slice(prefix.length) : line;
}
async function readLines(stream, onLine) {
  let pending = "";
  let lastError = "";
  let piece = await stream.next();
  while (piece.done !== true) {
    if (piece.value.stream === "stderr") {
      lastError = lastLineOf(piece.value.text) ?? lastError;
    } else {
      const lines = `${pending}${piece.value.text}`.split(`
`);
      pending = lines.pop() ?? "";
      for (const text of lines)
        onLine(text);
    }
    piece = await stream.next();
  }
  if (pending !== "")
    onLine(pending);
  return { code: piece.value.code, signal: piece.value.signal, lastError };
}
var stopSignals = ["SIGTERM", "SIGHUP", "SIGINT"];
function stoppedBy(signal) {
  return `was stopped by ${signal}.`;
}
function isStoppedFromOutside(error) {
  const message = messageOf(error);
  return stopSignals.some((signal) => message.endsWith(stoppedBy(signal)));
}
function spawnCmod(claude, args, session, env = {}) {
  return claude.process.spawn({ argv: ["cmod", ...args], env: { ...env, CLAUDE_CODE_SESSION_ID: session } });
}
async function isHeld(claude, lock, staleMs) {
  const now = await claude.clock.now();
  const holders = await claude.fs.list(lock).catch(ifMissing([]));
  const touched = await Promise.all(holders.map(async ({ name }) => (await claude.fs.stat(`${lock}/${name}`).catch(ifMissing(undefined)))?.mtimeMs ?? 0));
  return touched.some((at) => now - at < staleMs);
}
async function cmodStore(claude) {
  return storeFolder({ HOME: await claude.env.home(), XDG_DATA_HOME: await claude.env.dataHome() });
}
async function newestCmodVersion(claude) {
  const store = await cmodStore(claude);
  return readCmodVersion({
    list: async (folder) => (await claude.fs.list(folder).catch(ifMissing([]))).map((entry) => entry.name),
    exists: async (path) => await claude.fs.stat(path).catch(ifMissing(undefined)) !== undefined
  }, store);
}
async function runCmod(claude, args, session) {
  const lines = [];
  const { code, signal, lastError } = await readLines(spawnCmod(claude, args, session), (line) => void lines.push(line));
  const command = `cmod ${args.slice(0, 2).join(" ")}`;
  if (signal !== null)
    throw new Error(`${command} ${stoppedBy(signal)}`);
  if (code !== 0)
    throw new Error(cmodError(lastError, args[0]) || `${command} ${formatExit(code, "")}.`);
  return lines.join(`
`);
}
function spawnedAfter(ready, spawn) {
  let resolve = () => {
    return;
  };
  let reject = () => {
    return;
  };
  const result = new Promise((resolved, rejected) => {
    resolve = resolved;
    reject = rejected;
  });
  result.catch(() => {
    return;
  });
  const stream = async function* () {
    try {
      await ready;
      const ended = yield* spawn();
      resolve(ended);
      return ended;
    } finally {
      reject(new Error("cmod: the stream closed before the program ended."));
    }
  }();
  return Object.assign(stream, { result });
}
function locatingPrograms(claude) {
  let folder;
  let names = new Set;
  let downloading;
  const located = (argv) => {
    const [name, ...rest] = argv;
    return folder !== undefined && name !== undefined && (name === "cmod" || names.has(name)) ? [`${folder}/${name}`, ...rest] : argv;
  };
  const waiting = (argv) => argv[0] === "cmod" ? downloading : undefined;
  return {
    claude: {
      ...claude,
      process: {
        run: (argv, init) => {
          const ready = waiting(argv);
          return ready === undefined ? claude.process.run(located(argv), init) : ready.then(() => claude.process.run(located(argv), init));
        },
        spawn: (request) => {
          const ready = waiting(request.argv);
          const spawn = () => claude.process.spawn({ ...request, argv: located(request.argv) });
          return ready === undefined ? spawn() : spawnedAfter(ready, spawn);
        },
        hookEnv: () => claude.process.hookEnv()
      }
    },
    waitFor(download) {
      const current = download.then(() => {
        if (downloading === current)
          downloading = undefined;
      });
      current.catch(() => {
        return;
      });
      downloading = current;
    },
    async refresh() {
      const programs = `${await cmodStore(claude)}/programs`;
      names = new Set((await claude.fs.list(programs).catch(ifMissing([]))).map((entry) => entry.name));
      folder = programs;
    }
  };
}

// node_modules/@cmodjs/core/runtime/listing.js
var fileKinds = ["agents", "skills"];
var globOf = { agents: "**/*.md", skills: "*/SKILL.md" };
var nameOf2 = (kind, { path, name }) => {
  if (name !== undefined)
    return name;
  const parts = path.split("/");
  return kind === "agents" ? (parts.at(-1) ?? "").replace(/\.md$/, "") : parts.at(-2) ?? "";
};
function createListing({ claude, files, places, watches, run, report }) {
  const listeners = { tools: new Set, agents: new Set, skills: new Set };
  const watching = {};
  const watchQueue = {};
  const pending = new Set;
  const developedRoots = async () => {
    const listed = await claude.fs.read(developmentPath(await cmodStore(claude), await claude.session.id())).catch(ifMissing(undefined));
    const { pluginDirs } = listed === undefined ? {} : JSON.parse(listed);
    const folders = Array.isArray(pluginDirs) ? pluginDirs.filter((folder) => typeof folder === "string") : [];
    return Promise.all(folders.map(async (folder) => [JSON.parse(await claude.fs.read(`${folder}/.claude-plugin/plugin.json`)).name, folder]));
  };
  const pluginRoots = async () => {
    const roots = new Map([[claude.plugin.name, claude.plugin.root], ...await developedRoots()]);
    if (places.configRoot === undefined)
      return roots;
    const text = await claude.fs.read(`${places.configRoot}/plugins/installed_plugins.json`).catch(ifMissing(""));
    const installed = text === "" ? {} : JSON.parse(text);
    for (const [id, copies] of Object.entries(installed.plugins ?? {})) {
      const name = id.replace(/@[^@]*$/, "");
      const copy = copies[0];
      if (!roots.has(name) && copy !== undefined)
        roots.set(name, copy.installPath);
    }
    return roots;
  };
  const foldersOf = async (kind) => [
    ...places.configRoot === undefined ? [] : [{ source: "userSettings", folder: `${places.configRoot}/${kind}` }],
    { source: "projectSettings", folder: `${places.projectRoot()}/.claude/${kind}` },
    ...[...await pluginRoots()].map(([plugin, root]) => ({ source: "plugin", plugin, folder: `${root}/${kind}` }))
  ];
  const defined = async (kind) => {
    const folders = await foldersOf(kind);
    const found = await files.find(folders.map(({ folder }) => `${folder}/${globOf[kind]}`));
    return (source, plugin, name) => {
      const scope = folders.find((each) => each.source === source && each.plugin === plugin);
      return scope === undefined ? undefined : found.find((match) => match.path.startsWith(`${scope.folder}/`) && nameOf2(kind, match) === name);
    };
  };
  const usage = async () => (await claude.session.usage({ breakdown: "summary" })).context.breakdown;
  const notify = (kind) => {
    if (pending.has(kind))
      return;
    pending.add(kind);
    claude.clock.after(0, () => {
      pending.delete(kind);
      for (const listener of listeners[kind]) {
        Promise.resolve().then(() => run(listener)).catch((error) => report({ id: `${kind}:onChange`, message: `The ${kind}.onChange listener failed`, error }));
      }
    });
  };
  const watchFolders = (kind) => {
    watchQueue[kind] = (watchQueue[kind] ?? Promise.resolve()).then(async () => {
      watching[kind]?.remove();
      watching[kind] = undefined;
      if (listeners[kind].size === 0)
        return;
      const folders = await foldersOf(kind);
      if (listeners[kind].size > 0)
        watching[kind] = watches.add(folders.map(({ folder }) => `${folder}/${globOf[kind]}`), () => notify(kind));
    }).catch((error) => report({ id: `${kind}:onChange`, message: `Could not watch the ${kind} files`, error }));
  };
  const subscribe = (kind, listener) => {
    listeners[kind].add(listener);
    if (kind !== "tools" && listeners[kind].size === 1)
      watchFolders(kind);
    return {
      remove() {
        listeners[kind].delete(listener);
        if (kind !== "tools" && listeners[kind].size === 0)
          watchFolders(kind);
      }
    };
  };
  return {
    tools: {
      list: async () => (await claude.tool.list()).map(({ name, description, inputSchema }) => ({ name, description, ...inputSchema === undefined ? {} : { inputSchema } })),
      onChange: (listener) => subscribe("tools", listener)
    },
    agents: {
      async list() {
        const [breakdown, find] = await Promise.all([usage(), defined("agents")]);
        return (breakdown?.agents ?? []).map(({ agentType, source }) => {
          const colon = source === "plugin" ? agentType.indexOf(":") : -1;
          const match = find(source, colon === -1 ? undefined : agentType.slice(0, colon), colon === -1 ? agentType : agentType.slice(colon + 1));
          return {
            name: agentType,
            description: match?.description ?? "",
            ...match === undefined ? {} : { path: match.path },
            metadata: match?.metadata ?? {},
            ...match?.error === undefined ? {} : { error: match.error }
          };
        });
      },
      onChange: (listener) => subscribe("agents", listener)
    },
    skills: {
      async list() {
        const [breakdown, find] = await Promise.all([usage(), defined("skills")]);
        return (breakdown?.skills?.skillFrontmatter ?? []).flatMap(({ name, source, pluginName }) => {
          const match = find(source, pluginName, pluginName !== undefined && name.startsWith(`${pluginName}:`) ? name.slice(pluginName.length + 1) : name);
          if (match === undefined)
            return [];
          return [{ name, description: match.description ?? "", path: match.path, metadata: match.metadata, ...match.error === undefined ? {} : { error: match.error } }];
        });
      },
      onChange: (listener) => subscribe("skills", listener)
    },
    changed() {
      for (const kind of fileKinds)
        if (listeners[kind].size > 0)
          watchFolders(kind);
      for (const kind of Object.keys(listeners))
        if (listeners[kind].size > 0)
          notify(kind);
    }
  };
}

// node_modules/@cmodjs/core/runtime/board.js
function createModBoard({ served, session }) {
  const proof = ({ epoch, token }) => ({ epoch, token });
  return {
    post: async (channel, input) => served().post(await session(), channel, input),
    reply: async (id, input) => served().reply(await session(), id, input),
    edit: async (id, text, options) => served().edit(await session(), id, text, options),
    label: async (id, change) => served().label(await session(), id, change),
    react: async (id, emoji, options) => served().react(await session(), id, emoji, options),
    schedule: async (target, input) => served().schedule(await session(), target, input),
    schedules: async (query) => served().schedules(await session(), query),
    cancelSchedule: async (id) => served().cancelSchedule(await session(), id),
    pauseSchedule: async (id) => served().pauseSchedule(await session(), id),
    resumeSchedule: async (id) => served().resumeSchedule(await session(), id),
    thread: async (id, range) => served().thread(await session(), id, range),
    threads: async (query) => served().threads(await session(), query),
    tasks: {
      create: async (target, input) => served().tasksCreate(await session(), target, input),
      list: async (query) => served().tasksList(await session(), query),
      claim: async (target, options) => served().tasksClaim(await session(), target, options),
      renew: async (claim, lease) => served().tasksRenew(await session(), claim.task.id, proof(claim), lease),
      complete: async (claim, result) => served().tasksComplete(await session(), claim.task.id, proof(claim), result),
      fail: async (claim, reason) => served().tasksFail(await session(), claim.task.id, proof(claim), reason),
      block: async (target, reason, options) => typeof target === "string" ? served().tasksBlock(await session(), target, reason, options) : served().tasksBlock(await session(), target.task.id, reason, { ...options, proof: proof(target) }),
      unblock: async (id) => served().tasksUnblock(await session(), id),
      cancel: async (id, reason) => served().tasksCancel(await session(), id, reason),
      assign: async (id, actor) => served().tasksAssign(await session(), id, actor)
    },
    inbox: {
      items: async (query) => served().inboxItems(await session(), query),
      mark: async (id, options) => served().inboxMark(await session(), id, options),
      snooze: async (id, until) => served().inboxSnooze(await session(), id, until),
      follow: async (target) => served().inboxFollow(await session(), target)
    },
    poll: async (query) => served().poll(await session(), query),
    onEvent: (...args) => served().onEvent(...args),
    beforePost: (...args) => {
      const hasMatcher = typeof args[1] === "function";
      const listener = hasMatcher ? args[1] : args[0];
      const own = async (write, signal) => write.session === await session() ? listener(write, signal) : undefined;
      return served().beforePost(...hasMatcher ? [args[0], own, args[2]] : [own, args[1]]);
    }
  };
}

// node_modules/@cmodjs/core/runtime/metadata.js
var updateTries = 5;
function resolvedPath(path, places) {
  const configured = /^~\/\.claude(?=\/|$)/.exec(path);
  if (configured !== null && places.configRoot !== undefined)
    return ve(`${places.configRoot}${path.slice(configured[0].length)}`);
  const prefix = homePrefix.exec(path)?.[0];
  if (prefix !== undefined) {
    if (places.home === undefined)
      throw new Error(`${path} starts with ${prefix}, and HOME is not set. Start Claude Code with HOME set.`);
    return ve(expandHome(path, places.home, places.configRoot));
  }
  return path.startsWith("/") ? ve(path) : ve(places.projectRoot(), path);
}
function createModFiles({ name, served, places, report }) {
  const logged = new Set;
  const ownOf = (metadata) => {
    const own = metadata[name];
    return isEntries(own) ? own : {};
  };
  return {
    async find(glob) {
      const patterns = (typeof glob === "string" ? [glob] : glob).map((pattern) => resolvedPath(pattern, places));
      const found = await served().find([...patterns]);
      return found.map(({ path, name: declared, description, body, metadata, data, error, errorLine }) => {
        if (error !== undefined && errorLine !== undefined && !logged.has(error))
          report({ id: `metadata:${path}`, message: `Skips the metadata of ${path}`, description: error });
        if (error !== undefined)
          logged.add(error);
        return {
          path,
          ...declared === undefined ? {} : { name: declared },
          ...description === undefined ? {} : { description },
          ...body === undefined ? {} : { body },
          metadata: ownOf(metadata),
          data,
          ...error === undefined ? {} : { error }
        };
      });
    },
    async read(path) {
      const { metadata } = await served().read(resolvedPath(path, places)).catch((error) => {
        throw new Error(`${name}: ${messageOf(error)}`, { cause: error });
      });
      return ownOf(metadata);
    },
    async update(path, change) {
      const given = resolvedPath(path, places);
      for (let tries = 1;tries <= updateTries; tries += 1) {
        const { metadata, signature } = await served().read(given).catch((error) => {
          throw new Error(`${name}: ${messageOf(error)}`, { cause: error });
        });
        const kept = metadata[name];
        const next = change(kept === undefined ? undefined : structuredClone(kept));
        if (JSON.stringify(next) === JSON.stringify(kept))
          return;
        const { isWritten } = await served().write(given, name, next === undefined ? null : JSON.parse(JSON.stringify(next)), signature);
        if (isWritten)
          return;
      }
      throw new Error(`${name}: ${given} changed ${updateTries} times while ${name} updated its metadata, so ${name} left it as it was.`);
    }
  };
}
function isEntries(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// node_modules/@cmodjs/core/ui/elements.js
var tableFacts = new WeakMap;
var plainTerminal = { hasNerdFont: false, theme: "dark" };
var keyedDrawnIn;
function drawnIn() {
  return drawing?.drawnIn ?? keyedDrawnIn ?? plainTerminal;
}
var unbuilt = Symbol("an element built outside a render");
var drawing;
var lowerings = new Map;
function hostComponent(name, canonical, lower) {
  lowerings.set(name, lower);
  return (props) => elementNamed(name, canonical(props));
}
function elementNamed(name, props) {
  return drawing === undefined ? { [unbuilt]: { name, props } } : build(drawing, name, props);
}
function drawWith(table, draw, markdown) {
  const outer = drawing;
  const current = { table, markdown, drawnIn: tableFacts.get(table) ?? plainTerminal };
  drawing = current;
  try {
    return built(current, draw());
  } finally {
    drawing = outer;
  }
}
function element(name) {
  return (props) => elementNamed(name, props);
}
function build(current, name, props) {
  const lower = lowerings.get(name);
  if (lower !== undefined)
    return lower(props);
  const ready = "children" in props ? { ...props, children: built(current, props.children) } : props;
  if (name === "Markdown" && current.markdown !== undefined)
    return current.markdown(ready);
  return current.table[name](ready);
}
function built(current, value) {
  if (Array.isArray(value))
    return value.map((child) => built(current, child));
  if (typeof value !== "object" || value === null || !(unbuilt in value))
    return value;
  const { name, props } = value[unbuilt];
  return build(current, name, props);
}
function drawKeyed(keyPrefix, draw) {
  const outer = drawing;
  const outerDrawnIn = keyedDrawnIn;
  keyedDrawnIn = outer?.drawnIn ?? keyedDrawnIn;
  drawing = undefined;
  try {
    return keyed(draw(), keyPrefix);
  } finally {
    drawing = outer;
    keyedDrawnIn = outerDrawnIn;
  }
}
function keyed(value, keyPrefix) {
  if (Array.isArray(value))
    return value.map((each) => keyed(each, keyPrefix));
  if (typeof value !== "object" || value === null || !(unbuilt in value))
    return value;
  const { name, props } = value[unbuilt];
  const prefixed = Object.fromEntries(Object.entries(props).map(([field, each]) => [field, field === "key" && typeof each === "string" ? `${keyPrefix}${each}` : keyed(each, keyPrefix)]));
  return { [unbuilt]: { name, props: prefixed } };
}
var elementKey = "$cmodElement";
var handlerKey = "$cmodHandler";
function elementData(value, numberOf) {
  if (typeof value === "function")
    return { [handlerKey]: numberOf(value) };
  if (Array.isArray(value))
    return value.map((each) => elementData(each, numberOf));
  if (typeof value !== "object" || value === null)
    return value;
  if (unbuilt in value) {
    const { name, props } = value[unbuilt];
    if (name === "Client")
      throw new Error("Client draws only in panes and styles.");
    return { [elementKey]: name, props: elementData(props, numberOf) };
  }
  if (Object.getPrototypeOf(value) !== Object.prototype)
    throw new Error("a widget draws only the elements of ui/elements.js and ui/components.js, text, numbers, and plain objects.");
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, elementData(each, numberOf)]));
}
function elementOf(data, keyPrefix, press) {
  if (Array.isArray(data))
    return data.map((each) => elementOf(each, keyPrefix, press));
  if (typeof data !== "object" || data === null)
    return data;
  const fields = data;
  if (typeof fields[handlerKey] === "number") {
    const handler = fields[handlerKey];
    return (...args) => press(handler, JSON.parse(JSON.stringify(args)));
  }
  const name = fields[elementKey];
  if (name === undefined)
    return Object.fromEntries(Object.entries(fields).map(([key, each]) => [key, elementOf(each, keyPrefix, press)]));
  if (typeof name !== "string" || !(Object.hasOwn(constructors, name) || lowerings.has(name)))
    throw new Error(`a widget drew ${String(name)}, which is not an element of ui/elements.js or ui/components.js.`);
  const props = elementOf(fields["props"], keyPrefix, press);
  const keyed = typeof props["key"] === "string" ? { ...props, key: `${keyPrefix}${props["key"]}` } : props;
  return Object.hasOwn(constructors, name) ? constructors[name](keyed) : elementNamed(name, keyed);
}
var focusable = new Set(["Button", "Input", "Select"]);
function drawsFocusable(data, key) {
  if (typeof data !== "object" || data === null)
    return false;
  if (Array.isArray(data))
    return data.some((each) => drawsFocusable(each, key));
  const fields = data;
  const props = fields["props"];
  if (focusable.has(fields[elementKey]) && props?.["key"] === key)
    return true;
  return Object.values(fields).some((each) => drawsFocusable(each, key));
}
function forClaudeCode(table, surface, open, facts = {}) {
  const { Button: button, Link: link, Image: image, Svg: svg, Raster: raster } = table;
  const opening = (props) => {
    const { href, ...rest } = props;
    if (typeof href !== "string")
      return button(props);
    const { label, children } = rest;
    const hasChildren = children !== undefined && !(Array.isArray(children) && children.length === 0);
    if (surface !== "terminal" && href.startsWith("https:"))
      return link({ href, ...typeof label === "string" ? { label } : {}, ...hasChildren ? { children } : {} });
    return button({ ...rest, onPress: (press) => open(href, press) });
  };
  const named = (draw) => ({ label, ...rest }) => draw({ alt: label, ...rest });
  const resolved = { ...table, Button: opening, Image: named(image), Svg: named(svg), Raster: ({ label, ...rest }) => raster(rest) };
  tableFacts.set(resolved, surface === "terminal" ? { ...plainTerminal, ...facts } : plainTerminal);
  return resolved;
}
var Box = element("Box");
var Text = element("Text");
var Button = element("Button");
var Link = element("Link");
var Code = element("Code");
var Markdown = element("Markdown");
var Input = element("Input");
var Select = element("Select");
var Image = element("Image");
var Svg = element("Svg");
var Raster = element("Raster");
var Client = element("Client");
var constructors = { Box, Text, Button, Link, Code, Markdown, Input, Select, Image, Svg, Raster };

// node_modules/@cmodjs/core/runtime/buttons.js
function filledButton({ key, label, hotkey, variant = "secondary", onPress }) {
  const isPrimary = variant === "primary";
  return Button({
    plain: true,
    key,
    label,
    variant,
    ...hotkey === undefined ? {} : { hotkey },
    onPress,
    children: Text({ backgroundColor: isPrimary ? "claude" : "userMessageBackground", color: isPrimary ? "inverseText" : "text", bold: isPrimary, children: ` ${label} ` })
  });
}

// node_modules/@cmodjs/core/ui/panes.js
var partId = /^[A-Za-z0-9_-]{1,64}$/;
var sizeKeys = ["columns", "rows"];
function checkPart(name, kind, id, title, takenBy) {
  if (!partId.test(id))
    throw new Error(`${name}: "${id}" is not a ${kind} id. Use 1 to 64 letters, digits, "_", or "-".`);
  if (title.trim() === "")
    throw new Error(`${name}: the ${kind} "${id}" needs a title, the label its tab shows.`);
  if (takenBy !== undefined)
    throw new Error(`${name}: the ${takenBy} "${id}" is already added. Give the ${kind} another id.`);
}
function checkPane(name, pane, takenBy) {
  checkPart(name, "pane", pane.id, pane.title, takenBy);
  for (const key of sizeKeys) {
    const size = pane[key];
    if (typeof size !== "function" && size !== undefined && (!Number.isInteger(size) || size <= 0))
      throw new Error(`${name}: the pane "${pane.id}" has ${key} ${size}. Use a whole number above 0, or leave it out.`);
  }
}

// node_modules/@cmodjs/core/runtime/ui.js
var partMethods = {
  list: "cmod:parts",
  draw: "cmod:draw",
  press: "cmod:press",
  shown: "cmod:shown",
  changed: "cmod:partsChanged",
  stylers: "cmod:markdownStylers"
};
var stalePress = "that button drew before the last redraw. Press the one it shows now.";
var unmeasuredColumns = 80;
function viewportColumns(e) {
  return e.viewport?.columns ?? unmeasuredColumns;
}
function styledAt(e, columns = viewportColumns(e)) {
  return { surface: e.surface, columns: Math.max(columns, 0) };
}
async function openLink(claude, href, surface) {
  if (surface === "terminal") {
    const [browser, sshConnection, display, waylandDisplay] = await Promise.all([claude.env.browser(), claude.env.sshConnection(), claude.env.display(), claude.env.waylandDisplay()]);
    const os = browser || sshConnection ? "" : (await claude.process.run(["uname", "-s"])).stdout.trim().toLowerCase();
    const command = browserCommand({ os, browser, sshConnection, display, waylandDisplay }, href);
    if (command !== undefined && (await claude.process.run(command)).exitCode === 0)
      return "opened";
  }
  const copied = await claude.ui.copy({ text: href, surface });
  if (!copied.isCopied)
    throw new Error(`cmod could not open ${href} or copy it: ${copied.reason}`);
  return "copied";
}
var bullet = "⏺";
function paneSize(pane, state) {
  const size = {};
  for (const key of sizeKeys) {
    const wanted = pane[key];
    const value = typeof wanted === "function" ? wanted(state) : wanted;
    if (value === undefined)
      continue;
    if (!Number.isInteger(value) || value <= 0)
      throw new Error(`the pane "${pane.id}" gets ${key} ${value} from its state. Return a whole number above 0, or undefined for Claude Code's default.`);
    size[key] = value;
  }
  return size;
}
function times(count) {
  return count === 1 ? "1 time" : `${count} times`;
}
function pieceProps(props, given, isFirst) {
  const merged = { ...props, ...given };
  return isFirst || !("isFirstOfReply" in merged) ? merged : { ...merged, isFirstOfReply: false };
}
function laterKeys(key) {
  let used = 0;
  return () => key === undefined ? undefined : `${key}:${used += 1}`;
}
function inheriting(props, draw, laterKey = laterKeys(props.key)) {
  const { dimColor, onLinkPress, pressableLinks } = props;
  const inherited = { ...dimColor === undefined ? {} : { dimColor }, ...onLinkPress === undefined ? {} : { onLinkPress }, ...pressableLinks === undefined ? {} : { pressableLinks } };
  let isKeyTaken = false;
  const keyOf = (left) => {
    if (left.key !== undefined)
      return left.key;
    if (isKeyTaken)
      return laterKey();
    isKeyTaken = true;
    return props.key;
  };
  return (left) => {
    const key = keyOf(left);
    return draw({ ...inherited, ...key === undefined ? {} : { key }, ...left });
  };
}
function threw(error) {
  return `threw, so Claude Code draws its own: ${messageOf(error)}`;
}
async function drawComponent(table, draw, drawDefault, markdown) {
  const calls = [];
  let first;
  try {
    first = drawWith(table, () => draw(({ children, ...props }) => {
      const drawing = table.Box({});
      calls.push({ given: props, drawing });
      return drawing;
    }), markdown);
  } catch (error) {
    return { failure: threw(error) };
  }
  if (calls.length === 0)
    return { drawing: first, isClaudesRow: false };
  const whole = calls.findIndex((call) => call.drawing === first);
  const pieces = await Promise.all(calls.map(({ given }, index) => drawDefault(given, index === whole)));
  let used = 0;
  let second;
  try {
    second = drawWith(table, () => draw(() => pieces[used++] ?? Box({})), markdown);
  } catch (error) {
    return { failure: threw(error) };
  }
  if (used !== pieces.length)
    return { failure: `used Default ${times(pieces.length)}, then ${times(used)}, so Claude Code draws its own. A render must draw the same for the same props.` };
  return { drawing: second, isClaudesRow: whole >= 0 };
}
function drawPieces(pieces, place) {
  const spaced = pieces.map(({ drawing, isClaudesRow }, index) => (index > 0 || place === "inReply") && !isClaudesRow ? Box({ marginTop: 1, flexDirection: "column", children: drawing }) : drawing);
  const column = (drawings) => Box({ flexDirection: "column", children: drawings });
  const [opening, ...rest] = spaced;
  if (place !== "opensReply" || opening === undefined)
    return column(spaced);
  if (pieces[0]?.isClaudesRow !== true)
    return Box({ children: [Box({ minWidth: 2, children: Text({ color: "text", children: bullet }) }), Box({ flexDirection: "column", flexGrow: 1, children: spaced })] });
  return column([opening, Box({ paddingLeft: 2, children: column(rest) })]);
}
function merged(updates) {
  const parts = updates.findLast((update) => update.parts !== undefined)?.parts;
  const requests = updates.flatMap((update) => update.requests ?? []);
  const isRedrawn = updates.some((update) => update.redraw === true);
  const changed = [...new Set(updates.flatMap((update) => update.changed ?? []))];
  const isStart = updates.some((update) => update.isStart === true);
  return { ...parts === undefined ? {} : { parts }, ...isRedrawn ? { redraw: true } : {}, ...changed.length === 0 ? {} : { changed }, ...requests.length === 0 ? {} : { requests }, ...isStart ? { isStart } : {} };
}
var keptDrawInputs = 200;
var tellGapMs = 100;
function createUi({ name, claude, router, report, announce, mod, borrowed, nextDraw, provided }) {
  const panes = new Map;
  const paneLogs = new Map;
  const openPanes = new Set;
  const paneStates = new Map;
  const syncPanes = async () => {
    const listed = new Map((await claude.ui.panes()).map((open) => [open.id, open]));
    for (const id of panes.keys()) {
      const open = listed.get(id);
      if (open?.isPlaced === true)
        openPanes.add(id);
      else
        openPanes.delete(id);
      if (open === undefined)
        paneStates.delete(id);
      else
        paneStates.set(id, { isShown: open.isShown, isFocused: open.isFocused });
    }
  };
  const readPanes = () => syncPanes().catch((error) => claude.ui.warn("panes:read", `${name} keeps its panes' open, shown, and focused state from before: ${messageOf(error)}`));
  const requestedSizes = new Map;
  const styles = new Set;
  const markdownRenders = new Map;
  let read;
  let stylers = [];
  let stylersSeen = 0;
  let isRouted = false;
  let isResizeQueued = false;
  const widgets = new Map;
  const widgetAreas = new Map;
  const parts = new Map;
  let shownParts = { open: [], shown: null, isFocused: false };
  const draws = new Map;
  const latestDraws = new Map;
  const failedDraws = new Set;
  let beforeStart = [];
  let askedDepth = 0;
  const askedCalls = new Set;
  let unheldRequests = 0;
  let collected;
  let collecting = 0;
  let queued;
  let isCooling = false;
  const partList = () => {
    const provides = [...provided(), ...markdownRenders.size > 0 ? [styleInterface] : []];
    return {
      widgets: [...widgets.values()].map(({ id, title, areas: listed, place }) => ({ id, title, areas: listed, ...place === undefined ? {} : { place } })),
      pages: [...parts.values()].map(({ init: { id, title }, place }) => ({ id, title, ...place === undefined ? {} : { place } })),
      ...provides.length === 0 ? {} : { provides }
    };
  };
  const hear = (listed, isRestyled) => {
    if (!Array.isArray(listed))
      return;
    const heard = listed.filter((styler) => typeof styler === "string" && styler !== name);
    if (!isRestyled && heard.join("\x00") === stylers.join("\x00"))
      return;
    stylers = heard;
    stylersSeen += 1;
    if (name === cmodPluginName || panes.size > 0)
      claude.ui.invalidate("ui.render");
  };
  const treeOf = (render, handlers) => {
    const drawn = render();
    return drawn === undefined ? null : elementData(drawn, (run) => handlers.push(run) - 1);
  };
  const isDrawingChanged = (key, inputs) => {
    const unchanged = [];
    for (const sent of inputs.values()) {
      const handlers = [];
      try {
        if (JSON.stringify(treeOf(sent.render, handlers)) !== sent.tree)
          return true;
      } catch (error) {
        claude.ui.warn(`drawing:${key}`, `${name}: the ${key} drawing threw, so the cmod plugin asks for it again: ${messageOf(error)}`);
        return true;
      }
      unchanged.push([sent, handlers]);
    }
    for (const [sent, handlers] of unchanged) {
      const latest = sent.draws.at(-1);
      if (latest !== undefined && draws.has(latest))
        draws.set(latest, { id: key, handlers });
    }
    return false;
  };
  const changedParts = () => [...latestDraws].filter(([key, inputs]) => key !== "markdown" && isDrawingChanged(key, inputs)).map(([key]) => key.slice(key.indexOf(":") + 1));
  const withChangedParts = ({ redraw, ...update }) => {
    if (redraw !== true)
      return update;
    const changed = changedParts();
    return changed.length === 0 ? update : { ...update, redraw, changed };
  };
  const tell = async (needed, isAsked) => {
    if (Object.keys(needed).length === 0)
      return;
    const input = { ...needed, ...isAsked ? { isAsked: true } : {} };
    return claude.cmod.call({ to: cmodPluginName, method: partMethods.changed, input }).then((answer) => {
      if (isAsked && input.requests !== undefined && !(isObject(answer) && answer["isHeld"] === true))
        unheldRequests += 1;
      if (isObject(answer) && name !== cmodPluginName)
        hear(answer["stylers"], false);
    }, (error) => {
      claude.ui.warn("parts:tell", `${name}: the cmod plugin did not hear about its widgets, views, and pages: ${messageOf(error)}`);
    });
  };
  const tellQueued = async () => {
    const needed = withChangedParts(merged(queued ?? []));
    queued = undefined;
    if (needed.changed !== undefined) {
      isCooling = true;
      claude.clock.after(tellGapMs, () => {
        isCooling = false;
        if (queued !== undefined)
          tellQueued();
      });
    }
    await tell(needed, false);
  };
  const send = (update) => {
    if (collected !== undefined)
      return void collected.push(update);
    if (beforeStart !== undefined)
      return void beforeStart.push(update);
    if (askedDepth === 0) {
      if (queued !== undefined)
        return void queued.push(update);
      queued = [update];
      return isCooling ? undefined : Promise.resolve().then(tellQueued);
    }
    const told = tell(withChangedParts(update), true).finally(() => askedCalls.delete(told));
    askedCalls.add(told);
    return told;
  };
  const asked = async (run) => {
    askedDepth += 1;
    try {
      const value = await run();
      while (askedCalls.size > 0)
        await Promise.allSettled(askedCalls);
      return value;
    } finally {
      askedDepth -= 1;
    }
  };
  const collect = async (run) => {
    collecting += 1;
    collected ??= [];
    try {
      await run();
    } finally {
      collecting -= 1;
    }
    const mine = collected;
    collected = collecting === 0 ? undefined : [];
    return withChangedParts(merged(mine));
  };
  const logOnce = (what) => {
    let hasLogged = false;
    return (failure) => {
      if (!hasLogged)
        report({ id: `draw:${what}`, message: `The ${what} failed`, description: failure });
      hasLogged = true;
    };
  };
  const renderOf = (type) => markdownRenders.get(type);
  const drawnBlock = (piece, at, drawClaudes, keyPrefix, nestedIn) => {
    if ("text" in piece)
      return drawClaudes({ text: piece.text });
    const { render, props: block } = piece;
    const draw = () => drawKeyed(keyPrefix, () => render.Component({ ...block, ...at, Default: ({ source = block.source }) => drawClaudes({ text: source }) }));
    try {
      return nestedIn === undefined ? draw() : drawWith(nestedIn.table, draw, nestedIn.markdown);
    } catch (error) {
      render.log(threw(error));
      return drawClaudes({ text: block.source });
    }
  };
  const othersFrom = (table, at, from, unkeyedScope) => (props, laterKey = laterKeys(props.key)) => {
    if (from >= stylers.length)
      return table.Markdown(props);
    const scope = props.key ?? unkeyedScope();
    for (const [index, styler] of stylers.entries()) {
      if (index < from)
        continue;
      const cached = `${stylersSeen}\x00${at.surface}\x00${at.columns}\x00${props.text}`;
      const next = othersFrom(table, at, index + 1, unkeyedScope);
      const drawn = drawWith(table, () => borrowed(styler, cached, { markdown: props.text, ...at }, scope), inheriting(props, (part) => next(part, laterKey), laterKey));
      if (drawn !== undefined)
        return drawn;
    }
    return table.Markdown(props);
  };
  const markdownIn = (table, at) => {
    const reader = read;
    let unkeyed = 0;
    const unkeyedScope = () => String(unkeyed++);
    const others = othersFrom(table, at, 0, unkeyedScope);
    if (reader === undefined)
      return stylers.length === 0 ? undefined : others;
    const styled = (props) => {
      const pieces = reader(props.text, renderOf);
      if (pieces.every((piece) => ("text" in piece)))
        return others(props);
      const scope = props.key ?? unkeyedScope();
      const laterKey = laterKeys(props.key);
      const drawClaudes = inheriting(props, (part) => others(part, laterKey), laterKey);
      const drawings = pieces.map((piece, index) => drawnBlock(piece, at, drawClaudes, `${scope}:${index}:`, { table, markdown: inheriting(props, styled, laterKey) }));
      return drawPieces(drawings.map((drawing) => ({ drawing, isClaudesRow: false })), "pane");
    };
    return styled;
  };
  const markdownDrawing = (text, at) => {
    const pieces = read === undefined ? [] : read(text, renderOf);
    if (pieces.every((piece) => ("text" in piece)))
      return Markdown({ text });
    return drawPieces(pieces.map((piece, index) => ({ drawing: drawnBlock(piece, at, Markdown, `${index}:`), isClaudesRow: false })), "pane");
  };
  const routeMarkdown = (createReader) => {
    if (read !== undefined)
      return;
    const reader = createReader();
    read = reader;
    router.add("ui.render", async (e, next) => {
      if (e.component !== "AssistantMessage")
        return next(e);
      const pieces = reader(e.props.text, renderOf, e.requestId);
      if (pieces.every((piece) => ("text" in piece)))
        return next(e);
      const table = claude.ui.resolve(e);
      const nested = markdownIn(table, styledAt(e));
      const drawClaudes = (text, isFirst) => next({ ...e, props: pieceProps(e.props, { text }, isFirst) });
      const drawn = await Promise.all(pieces.map(async (piece, index) => {
        if ("text" in piece)
          return { drawing: await drawClaudes(piece.text, index === 0), isClaudesRow: true };
        const { render, props: block } = piece;
        const component = await drawComponent(table, (Default) => drawKeyed(`${index}:`, () => render.Component({ ...block, ...styledAt(e), id: e.requestId, Default })), ({ source = block.source }, isClaudesRow) => drawClaudes(source, index === 0 && isClaudesRow), nested);
        if (!("failure" in component))
          return component;
        render.log(component.failure);
        return { drawing: await drawClaudes(block.source, index === 0), isClaudesRow: true };
      }));
      return drawWith(table, () => drawPieces(drawn, e.props.isFirstOfReply ? "opensReply" : "inReply"));
    });
  };
  const openAt = (pane, size, focus) => {
    requestedSizes.set(pane.id, size);
    const { id, title, closeOnEscape, holdToasts } = pane;
    return claude.ui.open({ id, title, ...size, ...closeOnEscape === true ? { closeOnEscape } : {}, ...holdToasts === true ? { holdToasts } : {}, ...focus === true ? { focus } : {} });
  };
  const resize = async (pane) => {
    try {
      const size = paneSize(pane, mod().state);
      const requested = requestedSizes.get(pane.id);
      if (requested?.columns === size.columns && requested?.rows === size.rows)
        return;
      await openAt(pane, size);
    } catch (error) {
      claude.ui.warn(`pane:resize:${pane.id}`, `${name}: the ${pane.title} pane kept its size: ${messageOf(error)}`);
    }
  };
  const handle = async (pane, handler, run) => {
    try {
      await run();
    } catch (error) {
      report({ id: `pane:${pane.id}:${handler}`, message: `The ${pane.title} pane's ${handler} threw`, error });
    }
  };
  const routePanes = () => {
    if (isRouted)
      return;
    isRouted = true;
    router.add("ui.render", (e, next) => {
      const added = panes.get(e.requestId);
      if (added === undefined || e.component !== "Pane")
        return next(e);
      const { init } = added;
      openPanes.add(init.id);
      paneStates.set(init.id, { isShown: true, isFocused: e.props.isFocused });
      readPanes();
      const table = claude.ui.resolve(e);
      try {
        return drawWith(table, () => init.render(mod(), { ...e.props, surface: e.surface, params: added.params }), markdownIn(table, styledAt(e, e.props.bodyColumns)));
      } catch (error) {
        paneLogs.get(init.id)?.(`threw: ${messageOf(error)}`);
        return drawWith(table, () => Text({ color: "error", children: `The ${init.title} pane could not draw: ${messageOf(error)}` }));
      }
    });
    router.add("ui.scroll", async (e, next) => {
      const init = panes.get(e.requestId)?.init;
      const moved = await next(e);
      if (init?.onScroll === undefined || e.component !== "Pane" || moved.deny !== undefined)
        return moved;
      await handle(init, "onScroll", () => init.onScroll?.(mod(), e));
      return moved;
    });
    router.add("ui.close", async (e, next) => {
      openPanes.delete(e.id);
      paneStates.delete(e.id);
      const closed = await next(e);
      await readPanes();
      const init = panes.get(e.id)?.init;
      if (init?.onClose !== undefined)
        await handle(init, "onClose", () => init.onClose?.(mod(), e));
      return closed;
    });
  };
  const scrollIn = (id, target, options) => claude.ui.scroll({ to: target, in: id, ...options?.block === undefined ? {} : { block: options.block } }).then(({ deny }) => {
    if (deny !== undefined)
      throw new Error(`${name}: Claude Code did not scroll ${id}: ${deny}`);
  });
  const addPane = (init) => {
    checkPane(name, init, panes.has(init.id) ? "pane" : undefined);
    const added = { init, params: undefined };
    panes.set(init.id, added);
    paneLogs.set(init.id, logOnce(`${init.title} pane`));
    announce(`the ${init.title} pane`);
    routePanes();
    const sized = init;
    const pane = {
      id: init.id,
      get isOpen() {
        return openPanes.has(init.id);
      },
      get isShown() {
        return paneStates.get(init.id)?.isShown ?? false;
      },
      get isFocused() {
        return paneStates.get(init.id)?.isFocused ?? false;
      },
      get params() {
        return added.params;
      },
      async open(...[options]) {
        if (options !== undefined && "params" in options)
          added.params = options.params;
        const { isPlaced } = await openAt(sized, paneSize(sized, mod().state), options?.focus);
        if (isPlaced)
          openPanes.add(init.id);
        await syncPanes();
        claude.ui.invalidate("ui.render");
      },
      async close() {
        await claude.ui.close({ id: init.id });
        openPanes.delete(init.id);
        paneStates.delete(init.id);
        await syncPanes();
      },
      toggle: (options) => openPanes.has(init.id) ? pane.close() : pane.open(options),
      scrollTo: (target, options) => scrollIn(init.id, target, options),
      async focus(key) {
        const { deny } = await claude.ui.focus({ requestId: init.id, key });
        if (deny !== undefined)
          throw new Error(`${name}: Claude Code did not focus "${key}" in the ${init.title} pane: ${deny}`);
      },
      remove() {
        if (panes.get(init.id) !== added)
          return;
        panes.delete(init.id);
        paneLogs.delete(init.id);
        if (openPanes.has(init.id))
          claude.ui.close({ id: init.id }).catch((error) => claude.ui.warn(`pane:close:${init.id}`, `${name}: the ${init.title} pane stayed open: ${messageOf(error)}`));
        openPanes.delete(init.id);
        paneStates.delete(init.id);
      }
    };
    return pane;
  };
  const openEntry = (id) => shownParts.open.find((each) => each.id === id);
  const takenBy = (id) => widgets.has(id) ? "widget" : parts.get(id)?.kind;
  const addPart = (kind, init, place) => {
    checkPart(name, kind, init.id, init.title, takenBy(init.id));
    const added = { init, kind, place, params: undefined };
    const key = `${kind}:${init.id}`;
    let requested;
    parts.set(init.id, added);
    announce(place === "settings" ? `the ${init.title} view in Settings` : `the ${init.title} ${kind}`);
    send({ parts: partList() });
    const part = {
      id: init.id,
      get isOpen() {
        if (requested?.[0] === shownParts)
          return requested[1];
        return place === "settings" ? shownParts.shown === init.id : openEntry(init.id) !== undefined;
      },
      get isShown() {
        return [shownParts.shown, ...shownParts.inApps ?? []].includes(init.id);
      },
      get isFocused() {
        return shownParts.shown === init.id && shownParts.isFocused;
      },
      get params() {
        return openEntry(init.id)?.params ?? added.params;
      },
      async open(...[options]) {
        if (options !== undefined && "params" in options)
          added.params = options.params;
        requested = [shownParts, true];
        await send({ requests: [{ open: init.id, ...added.params === undefined ? {} : { params: added.params }, ...options?.focus === true ? { focus: true } : {} }] });
      },
      toggle: (options) => part.isOpen ? part.close() : part.open(options),
      close: async () => {
        requested = [shownParts, false];
        await send({ requests: [{ close: init.id }] });
      },
      scrollTo: async (target, options) => {
        await send({ requests: [{ scroll: init.id, to: target, ...options?.block === undefined ? {} : { block: options.block } }] });
      },
      focus: async (focused) => {
        const latest = [...latestDraws.get(key)?.values() ?? []].at(-1);
        if (latest === undefined || !drawsFocusable(treeOf(latest.render, []), focused))
          throw new Error(`${name}: the ${init.title} ${kind} draws no Button, Input, or Select with the key "${focused}".`);
        await send({ requests: [{ focus: init.id, key: focused }] });
      },
      remove() {
        if (parts.get(init.id) !== added)
          return;
        parts.delete(init.id);
        forgetDraws(key);
        send({ parts: partList(), requests: [{ close: init.id }] });
      }
    };
    return part;
  };
  const addWidget = (init) => {
    checkPart(name, "widget", init.id, init.title, takenBy(init.id));
    widgets.set(init.id, init);
    announce(`the ${init.title} widget`);
    send({ parts: partList() });
    return {
      id: init.id,
      get area() {
        return widgetAreas.get(init.id);
      },
      remove() {
        if (widgets.get(init.id) !== init)
          return;
        widgets.delete(init.id);
        widgetAreas.delete(init.id);
        forgetDraws(`widget:${init.id}`);
        send({ parts: partList() });
      }
    };
  };
  const addStyle = ({ kind, render }) => {
    const markdown = typeof kind === "string" ? undefined : kind;
    const component = componentOf(kind);
    if (markdown === undefined && component === undefined)
      throw new Error(`${name}: ${String(kind)} is not a kind styles.add draws, such as ToolCall or CodeBlock.`);
    const feature = `the style of ${nameOf(kind)}`;
    if (styles.has(feature))
      throw new Error(`${name}: ${feature} is already added. Add one style per kind.`);
    styles.add(feature);
    announce(feature);
    const Component = (props) => render(mod(), props);
    const stop = (subscription) => () => {
      subscription?.remove();
      if (markdown !== undefined && markdownRenders.delete(markdown.markdown))
        send({ parts: partList() });
      styles.delete(feature);
      claude.ui.invalidate("ui.render");
    };
    if (markdown !== undefined) {
      markdownRenders.set(markdown.markdown, { Component, log: logOnce(`${nameOf(kind)} style`) });
      routeMarkdown(markdown.createReader);
      send({ parts: partList() });
      return { kind, remove: stop() };
    }
    const log = logOnce(`${nameOf(kind)} style`);
    const drawing = router.add("ui.render", async (e, next) => {
      if (e.component !== component)
        return next(e);
      const table = claude.ui.resolve(e);
      const drawn = await drawComponent(table, (Default) => Component({ ...e.props, ...styledAt(e), id: e.requestId, Default }), (given, isClaudesRow) => next({ ...e, props: pieceProps(e.props, given, isClaudesRow) }), markdownIn(table, styledAt(e)));
      if ("failure" in drawn) {
        log(drawn.failure);
        return next(e);
      }
      if (e.component !== "AssistantMessage")
        return drawn.drawing;
      return drawWith(table, () => drawPieces([drawn], e.props.isFirstOfReply ? "opensReply" : "inReply"));
    });
    return { kind, remove: stop(drawing) };
  };
  const forgetDraws = (key) => {
    for (const kept of latestDraws.get(key)?.values() ?? [])
      for (const draw of kept.draws)
        draws.delete(draw);
    latestDraws.delete(key);
  };
  const drawPart = (key, title, input, render, drawFailure = () => {
    return;
  }) => {
    let handlers = [];
    let tree;
    try {
      tree = treeOf(render, handlers);
      failedDraws.delete(key);
    } catch (error) {
      if (!failedDraws.has(key))
        report({ id: key, message: `The ${title} could not draw`, error });
      failedDraws.add(key);
      handlers = [];
      tree = treeOf(() => drawFailure(error), handlers);
    }
    const number = nextDraw();
    const inputs = latestDraws.get(key) ?? new Map;
    latestDraws.set(key, inputs);
    const drawnFor = JSON.stringify("turn" in input ? { ...input, turn: input.turn.prompt.id } : input);
    const earlier = inputs.get(drawnFor)?.draws ?? [];
    const kept = [...earlier, number].slice(-2);
    for (const draw of earlier)
      if (!kept.includes(draw))
        draws.delete(draw);
    inputs.delete(drawnFor);
    inputs.set(drawnFor, { draws: kept, tree: JSON.stringify(tree), render });
    const [oldest] = inputs;
    if (inputs.size > keptDrawInputs && oldest !== undefined) {
      for (const draw of oldest[1].draws)
        draws.delete(draw);
      inputs.delete(oldest[0]);
    }
    draws.set(number, { id: key, handlers });
    return { draw: number, tree };
  };
  const draw = (input) => {
    if ("markdown" in input)
      return drawPart("markdown", "markdown style", input, () => markdownDrawing(input.markdown, { surface: input.surface, columns: input.columns }));
    if ("page" in input) {
      const { page, ...props } = input;
      const added = parts.get(page);
      if (added === undefined)
        throw new Error(`${name} has no view or page ${page}.`);
      const title = `${added.init.title} ${added.kind}`;
      return drawPart(`${added.kind}:${page}`, title, input, () => added.init.render(mod(), props), (error) => Text({ color: "error", children: `The ${title} could not draw: ${messageOf(error)}` }));
    }
    const { widget: id, turn, ...given } = input;
    const widget = widgets.get(id);
    if (widget === undefined || !widget.areas.includes(given.area))
      return null;
    widgetAreas.set(id, given.area);
    const context = given.area === TurnEnd && turn !== undefined ? { ...given, turn } : given;
    return drawPart(`widget:${id}`, `${widget.title} widget`, input, () => widget.render(mod(), context));
  };
  const press = async ({ draw: drawn, handler, args }, caller) => {
    const known = draws.get(drawn);
    const run = known?.handlers[handler];
    if (known === undefined || run === undefined)
      throw new Error(`${name}: ${stalePress}`);
    if (caller !== cmodPluginName && known.id !== "markdown")
      throw new Error(`${name}: ${caller} pressed a button only the cmod plugin draws.`);
    const pressed = async () => {
      try {
        await run(...args);
      } catch (error) {
        report({ id: known.id, message: "Its button failed", error, isCritical: true });
      }
    };
    if (caller === cmodPluginName)
      return collect(pressed);
    await pressed();
    return null;
  };
  return {
    panes: { add: addPane },
    views: { add: (init) => addPart("view", init, "sidebar") },
    pages: { add: (init) => addPart("page", init) },
    settings: {
      add: (init) => addPart("view", init, "settings"),
      open: async () => {
        await send({ requests: [{ settings: true }] });
      }
    },
    widgets: { add: addWidget },
    styles: { add: addStyle },
    asked,
    async answerInput(run, passInput) {
      const before = unheldRequests;
      const answer = await asked(run);
      if (unheldRequests > before)
        await passInput();
      return answer;
    },
    answer(method, input, caller) {
      const isMarkdown = method === partMethods.draw && isObject(input) && typeof input["markdown"] === "string";
      if (caller !== cmodPluginName && !isMarkdown && method !== partMethods.press)
        return;
      if (method === partMethods.list)
        return Promise.resolve({ value: partList() });
      if (method === partMethods.draw)
        return Promise.resolve().then(() => ({ value: draw(input) }));
      if (method === partMethods.press)
        return press(input, caller).then((value) => ({ value }));
      if (method === partMethods.shown) {
        shownParts = input;
        return Promise.resolve({ value: null });
      }
      if (method === partMethods.stylers) {
        hear(input, true);
        return Promise.resolve({ value: null });
      }
      return;
    },
    markdownIn,
    restyled: (stylers) => hear(stylers, true),
    relisted() {
      send({ parts: partList() });
    },
    started() {
      const held = merged(beforeStart ?? []);
      beforeStart = undefined;
      send({ ...held, parts: partList(), isStart: true });
    },
    changed() {
      if (widgets.size > 0 || parts.size > 0)
        send({ redraw: true });
      if (openPanes.size === 0 && styles.size === 0)
        return;
      claude.ui.invalidate("ui.render");
      if (isResizeQueued)
        return;
      isResizeQueued = true;
      Promise.resolve().then(() => {
        isResizeQueued = false;
        for (const { init } of panes.values()) {
          if (openPanes.has(init.id))
            resize(init);
        }
      });
    },
    async restorePanes() {
      if (panes.size > 0)
        await syncPanes();
    }
  };
}

// node_modules/@cmodjs/core/runtime/installer.js
var installView = "cmod:install";
var keptDraws = 8;
function createInstaller(name, claude, waiting, nextDraw) {
  let question;
  let isOpen = false;
  let isSeen = false;
  let waitingForShow = [];
  let collected;
  const draws = new Map;
  const send = async (update) => {
    if (collected !== undefined)
      return void collected.push(update);
    await withBareRefusals(claude()).cmod.call({ to: cmodPluginName, method: partMethods.changed, input: update });
  };
  const log = (what) => (error) => claude().ui.warn("installer:page", `${name}: ${what}: ${messageOf(error)}`);
  const open = (isAsked) => send({ requests: [{ open: installView, focus: true }], ...isAsked ? { isAsked: true } : {} });
  const show = async (next, build, cancelled) => {
    question?.cancel();
    const answer = new Promise((resolve) => {
      let isAnswered = false;
      const done = (value) => {
        if (isAnswered)
          return;
        isAnswered = true;
        waiting.hide();
        claude().clock.after(0, () => resolve(value));
      };
      question = { ...build(done), cancel: () => done(cancelled) };
    });
    waiting.show(() => open(true), next);
    if (isOpen) {
      await send({ redraw: true, changed: [installView] }).catch(log("the installer did not redraw"));
    } else {
      isOpen = true;
      await open(false).catch((error) => {
        isOpen = false;
        waiting.hide();
        throw error;
      });
    }
    for (const resolve of waitingForShow)
      resolve();
    waitingForShow = [];
    return answer;
  };
  const redraw = () => void send({ redraw: true, changed: [installView] }).catch(log("the installer did not redraw"));
  const actions = (...buttons) => Box({ gap: 2, flexShrink: 0, children: buttons });
  const dialog = (title, ...children) => Box({ flexDirection: "column", gap: 1, children: [title, ...children] });
  const draw = (props) => {
    if (question === undefined && !isOpen)
      claude().clock.after(0, () => void send({ requests: [{ close: installView }] }).catch(log("a leftover install view stayed open")));
    const handlers = [];
    const tree = elementData(question?.draw(props) ?? Text({ dimColor: true, children: `${name} needs nothing from you now.` }), (run) => handlers.push(run) - 1);
    const drawn = nextDraw();
    draws.set(drawn, handlers);
    for (const kept of draws.keys())
      if (draws.size > keptDraws)
        draws.delete(kept);
    return { draw: drawn, tree };
  };
  const collect = async (run) => {
    const outer = collected;
    const mine = [];
    collected = mine;
    try {
      await run();
    } finally {
      collected = outer;
    }
    return merged(mine);
  };
  const press = async ({ draw: drawn, handler, args }) => {
    const run = draws.get(drawn)?.[handler];
    if (run === undefined)
      throw new Error(`${name}: ${stalePress}`);
    return collect(() => run(...args));
  };
  return {
    answer(method, input) {
      const { page, ...props } = isObject(input) ? input : {};
      if (method === partMethods.draw && page === installView)
        return Promise.resolve({ value: draw({ ...props, params: undefined }) });
      if (method === partMethods.press && isObject(input) && typeof input["draw"] === "number" && draws.has(input["draw"]))
        return press(input).then((value) => ({ value }));
      return;
    },
    hear(shown) {
      if (shown.open.some((each) => each.id === installView)) {
        isSeen = isOpen;
        return;
      }
      if (!isSeen)
        return;
      isOpen = false;
      isSeen = false;
      question?.cancel();
    },
    options(missing, save) {
      const saved = new Map;
      const failures = new Map;
      return show(`Enter ${missing.length === 1 ? "one setting" : `${missing.length} settings`}`, (answer) => ({
        draw: () => dialog(Text({ bold: true, children: `Set up ${name}` }), Text({ children: `${name} needs ${missing.length === 1 ? "one setting" : `${missing.length} settings`}:` }), ...missing.map(([key, option]) => {
          const label = Box({ flexDirection: "column", children: [Text({ bold: true, children: option.title }), ...option.description === "" ? [] : [Text({ dimColor: true, wrap: "wrap", children: option.description })]] });
          if (option.type === "secret") {
            return Box({ flexDirection: "column", children: [label, Text({ dimColor: true, wrap: "wrap", children: `${secretFix} Then press Next.` }), filledButton({ key: `secret:${key}`, label: "Open /config", onPress: () => void claude().command.run({ command: "config" }) })] });
          }
          const failure = failures.get(key);
          const field = Input({
            key: `option:${key}`,
            label: "Value",
            placeholder: option.type === "choice" ? (option.choices ?? []).join(", ") : option.type === "toggle" ? "true or false" : option.type === "list" ? "comma-separated" : "",
            value: saved.get(key) ?? "",
            submitLabel: "save",
            onSubmit: (value) => void save(key, value).then((refused) => {
              if (refused === undefined) {
                saved.set(key, value);
                failures.delete(key);
              } else
                failures.set(key, refused);
            }).catch((error) => failures.set(key, messageOf(error))).finally(redraw)
          });
          const status = failure !== undefined ? [Text({ color: "error", wrap: "wrap", children: failure })] : saved.has(key) ? [Text({ color: "success", children: "✓ saved" })] : [];
          return Box({ flexDirection: "column", children: [label, field, ...status] });
        }), actions(filledButton({ key: "next", hotkey: "x", variant: "primary", label: "Next", onPress: () => answer(true) }), filledButton({ key: "not-now", hotkey: "n", label: "Not now", onPress: () => answer(false) })))
      }), false);
    },
    step(mod, step, index, total) {
      let notice;
      return show(`Step ${index} of ${total}: ${step.title}`, (answer) => ({
        draw: (props) => {
          let body;
          try {
            body = step.render(mod, props);
          } catch (error) {
            body = Text({ color: "error", wrap: "wrap", children: `The ${step.title} step could not draw: ${messageOf(error)}` });
          }
          const next = async () => {
            try {
              if (await step.isDone(mod))
                return answer(true);
              notice = { color: "warning", text: `Finish ${step.title} first.` };
            } catch (error) {
              notice = { color: "error", text: `The ${step.title} step's isDone failed: ${messageOf(error)}` };
            }
            await send({ redraw: true, changed: [installView] });
          };
          return dialog(Text({ children: [Text({ bold: true, children: step.title }), Text({ dimColor: true, children: `  (${index} of ${total})` })] }), body, ...notice === undefined ? [] : [Text({ color: notice.color, wrap: "wrap", children: notice.text })], actions(filledButton({ key: "next", hotkey: "x", variant: "primary", label: index === total ? "Finish" : "Next", onPress: () => void next() }), filledButton({ key: "not-now", hotkey: "n", label: "Not now", onPress: () => answer(false) })));
        }
      }), false);
    },
    async close() {
      question?.cancel();
      question = undefined;
      if (!isOpen)
        return;
      isOpen = false;
      isSeen = false;
      await send({ requests: [{ close: installView }] }).catch(log("the install view stayed open"));
    },
    changed() {
      if (question !== undefined && isOpen)
        redraw();
    },
    shown: () => new Promise((resolve) => void waitingForShow.push(resolve)),
    collect
  };
}

// node_modules/@cmodjs/core/runtime/options.js
class MissingOptions extends Error {
  keys;
  titles;
  constructor(keys, titles) {
    super(`it needs ${listed(titles)}`);
    this.keys = keys;
    this.titles = titles;
  }
}
function createOptions({ name, declared, fromClaude, claude, report, changed }) {
  let values = merged2(declared, fromClaude, {}, new Set);
  let locked;
  let loadedRoot;
  const readLocked = async () => {
    if (Object.keys(declared).length === 0)
      return new Set;
    const rows = await claude.config.list().catch((error) => {
      claude.ui.warn("options:config", `${name} could not read /config, so a project's options.json may override a value your organization set: ${messageOf(error)}`);
      return [];
    });
    return new Set(rows.filter((row) => row.isLocked && row.key.startsWith(`${name}.`)).map((row) => row.key.slice(name.length + 1)));
  };
  const readProject = async (root) => {
    const path = `${projectConfigFolder(root, name)}/options.json`;
    if (!await claude.fs.exists(path))
      return {};
    const { values: kept, ignored } = projectOptionsOf(name, declared, await claude.fs.read(path));
    for (const reason of ignored)
      report({ id: `options:${path} ${reason}`, message: `Ignores part of ${path}`, description: `${path} ${reason}` });
    return kept;
  };
  return {
    get values() {
      return values;
    },
    get missing() {
      return Object.entries(declared).filter(([key, option]) => option.default === undefined && isUnset(values[key])).map(([key]) => key);
    },
    async load(root) {
      if (Object.keys(declared).length === 0)
        return;
      locked ??= await readLocked();
      const project = await readProject(root);
      const isFirst = loadedRoot === undefined;
      loadedRoot = root;
      const next = merged2(declared, fromClaude, project, locked);
      if (!isFirst && JSON.stringify(next) === JSON.stringify(values))
        return;
      values = next;
      if (!isFirst)
        changed();
    }
  };
}
function merged2(declared, fromClaude, project, locked) {
  return Object.freeze(Object.fromEntries(Object.entries(declared).map(([key, option]) => [key, valueOf(key, option, fromClaude[key], project, locked)])));
}
function valueOf(key, option, own, project, locked) {
  if (locked.has(key))
    return own;
  if (Object.hasOwn(project, key))
    return project[key];
  if (!isUnset(own) && fitsOption(option, own) === undefined)
    return Array.isArray(own) ? Object.freeze([...own]) : own;
  return option.default ?? (option.type === "list" ? Object.freeze([]) : option.type === "number" ? undefined : "");
}

// node_modules/@cmodjs/core/runtime/toaster.js
var failedMethod = "cmod:failed";
var githubRepository = /^https:\/\/github\.com\/([^/]+\/[^/#?]+?)(?:\.git)?(?:\/issues)?\/?$/;
var linkLimit = 2048;
var hiddenKey = "cmod:hidden-failures";
var failedCallMs = 30000;
var logAgainMs = [1e4, 60000, 300000];
var defaultDuration = 4000;
var visibleToasts = 3;
var columnGap = 2;
var nameColumn = 16;
var spinner = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
var spinnerMs = 100;
var spinFrames = 1e4 / spinnerMs;
var still = "…";
var icons = {
  default: { glyph: " " },
  success: { glyph: "✓", color: "success" },
  info: { glyph: "ℹ", color: "suggestion" },
  warning: { glyph: "⚠", color: "warning" },
  error: { glyph: "✗", color: "error" }
};
function createToaster(claude, name, version) {
  const entries = new Map;
  const hidden = new Map;
  const sent = new Map;
  claude.store.get(hiddenKey).then((saved) => {
    if (typeof saved !== "object" || saved === null)
      return;
    for (const [id, hides] of Object.entries(saved))
      if (typeof hides === "string" && !hidden.has(id))
        hidden.set(id, hides);
  }, (error) => warn("hidden:read", `${name}: could not read the failures you hid: ${messageOf(error)}`));
  let lastId = 0;
  let frame = 0;
  let spinning;
  let isHeld = false;
  let showsAll = false;
  let bandId;
  const isLoading = (entry) => entry.type === "loading" || entry.trying !== undefined;
  const isSpinning = (entry) => entry.spinsFrom !== undefined && frame - entry.spinsFrom < spinFrames;
  const changed = () => {
    for (const entry of entries.values())
      entry.spinsFrom = isLoading(entry) ? entry.spinsFrom ?? frame : undefined;
    const spins = [...entries.values()].some(isSpinning);
    if (spins && spinning === undefined) {
      spinning = claude.clock.every(spinnerMs, () => {
        frame += 1;
        changed();
      });
    }
    if (!spins && spinning !== undefined) {
      spinning.cancel();
      spinning = undefined;
    }
    if (entries.size <= visibleToasts)
      showsAll = false;
    claude.ui.invalidate("ui.render");
  };
  const disarm = (entry) => {
    entry.timer?.cancel();
    entry.timer = undefined;
  };
  const arm = (entry) => {
    const duration = entry.options.duration ?? defaultDuration;
    if (entry.timer !== undefined || entry.type === "loading" || entry.isOpen || !Number.isFinite(duration))
      return;
    entry.timer = claude.clock.after(duration, () => {
      entry.timer = undefined;
      if (isHeld)
        arm(entry);
      else
        dismiss(entry.id);
    });
  };
  const dismiss = (id) => {
    if (id === undefined)
      sent.clear();
    else
      sent.delete(String(id));
    for (const entry of entries.values()) {
      if (id !== undefined && entry.id !== id && !entry.merged.has(String(id)))
        continue;
      for (const merged of entry.merged.keys())
        sent.delete(merged);
      disarm(entry);
      entries.delete(entry.id);
    }
    changed();
  };
  const put = (type, message, options, actions, hides) => {
    const id = options.id ?? (lastId += 1);
    const previous = entries.get(id);
    if (previous?.trying !== undefined && type === "loading") {
      previous.trying = options.description ?? message;
      changed();
      return id;
    }
    if (previous !== undefined)
      disarm(previous);
    const reporting = hides !== undefined && previous?.hides === hides ? previous.reporting : undefined;
    const entry = { id, type, message, options, actions, ...hides === undefined ? {} : { hides }, merged: new Map, count: 1, at: new Date, isOpen: previous?.isOpen ?? false, reporting, timer: undefined };
    if (type === "error" && previous?.message !== message)
      claude.ui.log(`${name}: ${message}${typeof options.description === "string" ? `: ${options.description}` : ""}`, { to: "debug" });
    entries.set(id, entry);
    changed();
    return id;
  };
  const show = (type) => (message, options = {}) => put(type, message, options, options.action === undefined ? [] : [options.action]);
  const hide = (entry) => {
    dismiss(entry.id);
    if (entry.hides === undefined)
      return;
    for (const [id, hides] of [[String(entry.id), entry.hides], ...entry.merged])
      hidden.set(id, hides);
    claude.store.set(hiddenKey, Object.fromEntries(hidden)).catch((error) => warn("hidden:write", `${name}: could not remember the failure you hid: ${messageOf(error)}`));
  };
  const toast = Object.assign(show("default"), {
    success: show("success"),
    info: show("info"),
    warning: show("warning"),
    error: show("error"),
    loading: show("loading"),
    dismiss,
    promise(task, messages) {
      const id = show("loading")(messages.loading);
      const settled = Promise.resolve().then(() => typeof task === "function" ? task() : task).then((value) => {
        show("success")(typeof messages.success === "function" ? messages.success(value) : messages.success, { id });
        return value;
      }, (error) => {
        show("error")(typeof messages.error === "function" ? messages.error(error) : messages.error, { id });
        throw error;
      });
      settled.catch(() => {
        return;
      });
      return { unwrap: () => settled };
    }
  });
  const copy = async (text) => {
    const copied = await claude.ui.copy({ text });
    if (!copied.isCopied)
      throw new Error(copied.reason);
  };
  const press = (entry, run) => () => void Promise.resolve().then(run).catch((error) => fail({ id: `press:${entry.id}`, message: `${entry.message}: the press failed`, error, isCritical: true }));
  const logFailure = (failure) => claude.cmod.call({ to: cmodPluginName, method: failedMethod, input: failure });
  const modVersion = () => claude.fs.read(`${claude.plugin.root}/.claude-plugin/plugin.json`).then((text) => String(JSON.parse(text).version)).catch((failure) => `unknown (${messageOf(failure)})`);
  const detailsOf = (version, at, text) => `${name} ${version}, @cmodjs/core ${coreVersion}, at ${at.toISOString()}
${text}`;
  const warned = new Map;
  const warn = (id, text) => {
    claude.ui.log(text, { to: "debug" });
    const at = new Date;
    const repeat = `${text}
${at.toISOString().slice(0, 16)}`;
    if (warned.get(id) === repeat)
      return;
    warned.set(id, repeat);
    claude.clock.after(0, () => {
      (async () => {
        const version = await modVersion();
        await logFailure({ mod: name, id, message: text, details: detailsOf(version, at, text), at: at.toISOString(), isCritical: false, root: claude.plugin.root, level: "warning", version, core: coreVersion });
      })().catch(() => {
        return;
      });
    });
  };
  const showsToast = async (failure, isShown) => {
    const call = { isSettled: false };
    try {
      const logged = logFailure(failure).finally(() => void (call.isSettled = true));
      const answer = await (isShown ? logged : beforeDeadline(claude.clock, { ms: failedCallMs }, failedMethod, () => logged));
      if (isObject(answer) && typeof answer["showsToast"] === "boolean")
        return answer["showsToast"];
      throw new Error(`cmod answered ${answer === undefined ? "nothing" : JSON.stringify(answer)}, not { showsToast: true or false }`);
    } catch (error) {
      if (!call.isSettled || isUnanswered(error))
        return "unanswered";
      claude.ui.log(`${name}: cmod kept no Log of ${failure.id}, so it shows the toast: ${messageOf(error)}`, { to: "debug" });
      return;
    }
  };
  const fail = ({ id, message, error, description = error === undefined || describe(error) === message ? undefined : describe(error), retry, isCritical = false, root = claude.plugin.root }) => {
    if (!isCritical && (isUnanswered(error) || isStoppedFromOutside(error))) {
      warn(id, `${name}: ${message}: ${describe(error)}`);
      return id;
    }
    const hides = `${version() ?? ""}
${message}
${error === undefined ? "" : describe(error)}`;
    const at = new Date;
    const repeat = `${hides}
${description ?? ""}
${at.toISOString().slice(0, 16)}`;
    if (sent.get(id) === repeat)
      return id;
    sent.set(id, repeat);
    const stack = error instanceof Error && error.stack !== undefined ? `

${error.stack}` : "";
    const details = async (failedAt) => detailsOf(await modVersion(), failedAt, `${message}${description === undefined ? "" : `
${description}`}${stack}`);
    const logged = async (tries = 0) => {
      const contact = await contactOf(claude);
      const version = await modVersion();
      const failure = { mod: name, id, message, details: detailsOf(version, at, `${message}${description === undefined ? "" : `
${description}`}${stack}`), at: at.toISOString(), isCritical, root, ...contact === undefined ? {} : { contact }, level: "error", version, core: coreVersion };
      const shows = await showsToast(failure, isCritical);
      const wait = logAgainMs[tries];
      if (shows === "unanswered" && wait !== undefined)
        return void claude.clock.after(wait, () => void logged(tries + 1));
      if (shows === "unanswered")
        claude.ui.log(`${name}: cmod did not answer ${logAgainMs.length + 1} times, so ${id} reached no Log and shows its toast`, { to: "debug" });
      if (isCritical)
        return;
      if (shows !== false)
        return show();
      claude.ui.log(`${name}: ${message}${description === undefined ? "" : `: ${description}`}`, { to: "debug" });
    };
    const show = () => {
      if (hidden.get(id) === hides)
        return;
      hidden.delete(id);
      const own = entries.get(id);
      const text = description ?? message;
      const shown = own === undefined ? [...entries.values()].find((entry) => entry.hides !== undefined && entry.trying === undefined && (entry.options.description ?? entry.message) === text) : own.hides === hides && own.trying === undefined && own.options.description === description ? own : undefined;
      if (shown !== undefined) {
        if (shown !== own)
          shown.merged.set(id, hides);
        shown.count += 1;
        shown.at = new Date;
        changed();
        return;
      }
      const actions = [{ label: "Report", onClick: startReporting }, ...retry === undefined ? [] : [{ label: "Retry", onClick: tryAgain }], ...fixes];
      put("error", message, { id, ...description === undefined ? {} : { description }, duration: Infinity }, actions, hides);
    };
    const startReporting = async () => {
      const shown = entries.get(id);
      if (shown === undefined)
        return;
      shown.reporting = { contact: await contactOf(claude), details: await details(shown.at) };
      disarm(shown);
      changed();
      if (bandId === undefined)
        return;
      const focused = await claude.ui.focus({ requestId: bandId, key: `toast:${id}:ask-claude` });
      if ("deny" in focused)
        warn("report:focus", `${name}: the Report choices did not take the keys: ${String(focused.deny)}`);
    };
    const tryAgain = async () => {
      const shown = entries.get(id);
      if (shown === undefined || retry === undefined || shown.trying !== undefined)
        return;
      shown.trying = "Starting";
      changed();
      try {
        await retry();
      } finally {
        if (entries.get(id) === shown) {
          shown.trying = undefined;
          changed();
        }
      }
    };
    const fixes = [
      { sentence: installFix, label: "Plugins", onClick: () => claude.command.run({ command: "plugin" }) },
      { sentence: secretFix, label: "Open /config", onClick: () => claude.command.run({ command: "config" }) }
    ].filter(({ sentence }) => `${message}
${description ?? ""}`.includes(sentence));
    if (isCritical)
      show();
    claude.clock.after(0, () => void logged());
    return id;
  };
  const toggle = (entry) => () => {
    entry.isOpen = !entry.isOpen;
    disarm(entry);
    changed();
  };
  const row = (entry, columns) => {
    const { description } = entry.options;
    const isText = typeof description === "string";
    const icon = entry.type === "loading" || entry.trying !== undefined ? { glyph: isSpinning(entry) ? spinner[frame % spinner.length] : still, color: "claude" } : icons[entry.type];
    const message = isText ? Button({ plain: true, key: `toast:${entry.id}:open`, label: entry.message, onPress: toggle(entry) }) : Text({ children: entry.message });
    const details = !isText ? description : Text({ dimColor: true, wrap: entry.isOpen ? "wrap" : "truncate-end", children: entry.isOpen ? description : firstLine(description) });
    const fixed = (child) => Box({ flexShrink: 0, children: child });
    const close = Button({ plain: true, dimColor: true, key: `toast:${entry.id}:close`, label: "✕", onPress: () => hide(entry) });
    const actions = entry.actions.map((action, index) => Button({ plain: true, key: `toast:${entry.id}:${index === 0 ? "action" : `action-${index}`}`, label: action.label, onPress: press(entry, action.onClick) }));
    const time = Text({ dimColor: true, children: entry.count > 1 ? `${clockTime(entry.at)} · ${entry.count} times` : clockTime(entry.at) });
    const buttons = actions.length === 0 ? [] : [Box({ gap: columnGap, flexWrap: "wrap", children: [...actions, time].map(fixed) })];
    const trying = entry.trying === undefined ? undefined : Box({ gap: 1, children: [Text({ dimColor: true, children: "Trying again:" }), typeof entry.trying === "string" ? Text({ dimColor: true, wrap: "truncate-end", children: entry.trying }) : entry.trying] });
    const text = details === undefined ? [] : [trying ?? details];
    const under = trying !== undefined && details === undefined ? [trying] : entry.reporting === undefined ? buttons : reportChoices(entry, entry.reporting);
    return Box({
      width: columns,
      gap: columnGap,
      justifyContent: "space-between",
      children: [
        Box({
          gap: columnGap,
          flexShrink: 1,
          children: [
            fixed(Text({ ...icon.color === undefined ? {} : { color: icon.color }, children: icon.glyph })),
            fixed(Text({ dimColor: true, children: name.padEnd(nameColumn) })),
            Box({ flexDirection: "column", flexShrink: 1, children: [message, ...text, ...under] })
          ]
        }),
        fixed(close)
      ]
    });
  };
  const reportChoices = (entry, { contact, details, status }) => {
    const say = (said) => {
      entry.reporting = { contact, details, status: said };
      changed();
    };
    const back = () => {
      entry.reporting = undefined;
      changed();
    };
    const askClaude = async () => {
      await claude.prompt.submit({ text: reportPrompt(name, contact, details), asUser: true });
      back();
    };
    const copyError = async () => {
      const copied = await claude.ui.copy({ text: details });
      say(copied.isCopied ? "Copied the error." : `Could not copy it: ${copied.reason}`);
    };
    const report = contact === undefined ? [] : [reportLink(`toast:${entry.id}:report`, contact, name, entry.message, details)];
    return [
      Text({ dimColor: true, children: "Claude writes up the problem and files it with your tools. You approve each step before anything is posted." }),
      Box({
        gap: 2,
        flexWrap: "wrap",
        children: [
          Button({ plain: true, key: `toast:${entry.id}:ask-claude`, label: "Ask Claude to report it", onPress: press(entry, askClaude) }),
          ...report,
          Button({ plain: true, key: `toast:${entry.id}:copy`, label: "Copy the error", onPress: press(entry, copyError) }),
          Button({ plain: true, dimColor: true, key: `toast:${entry.id}:back`, label: "Back", onPress: back })
        ]
      }),
      ...status === undefined ? [] : [Text({ dimColor: true, children: status })]
    ];
  };
  return {
    toast,
    copy,
    fail,
    warn,
    get shown() {
      return [...entries.values()].map(({ type, message, options }) => ({ type, message, ...typeof options.description === "string" ? { description: options.description } : {} }));
    },
    draw(drawn, table, band, drawnIn) {
      bandId = drawnIn;
      isHeld = band.hasSurvey === true;
      if (isHeld || entries.size === 0)
        return drawn;
      const all = [...entries.values()];
      const hidden = showsAll ? 0 : Math.max(all.length - visibleToasts, 0);
      for (const entry of all.slice(hidden))
        arm(entry);
      const more = Button({
        plain: true,
        dimColor: true,
        key: "toasts:more",
        label: `+${hidden} more`,
        onPress: () => {
          showsAll = true;
          changed();
        }
      });
      return drawWith(table, () => Box({ flexDirection: "column", children: [drawn, ...hidden > 0 ? [more] : [], ...all.slice(hidden).map((entry) => row(entry, band.bodyColumns))] }));
    }
  };
}
function describe(error) {
  const messages = [];
  for (let cause = error;cause !== undefined; cause = cause instanceof Error ? cause.cause : undefined) {
    const text = messageOf(cause);
    if (!messages.some((earlier) => earlier.includes(text) || text.includes(earlier)))
      messages.push(text);
  }
  return messages.join(`
`);
}
async function contactOf(claude) {
  const manifest = await claude.fs.read(`${claude.plugin.root}/.claude-plugin/plugin.json`).then((text) => JSON.parse(text)).catch((error) => {
    claude.ui.log(`${claude.plugin.name}: could not read whom to report to: ${messageOf(error)}`, { to: "debug" });
    return {};
  });
  const repositoryUrl = isObject(manifest["repository"]) ? manifest["repository"]["url"] : manifest["repository"];
  const repository = [manifest["supportUrl"], repositoryUrl].map((url) => typeof url === "string" ? githubRepository.exec(url)?.[1] : undefined).find((found) => found !== undefined);
  if (repository !== undefined)
    return { kind: "github", repository };
  const author = manifest["author"];
  const address = isObject(author) ? author["email"] : undefined;
  return typeof address === "string" && address !== "" ? { kind: "email", address } : undefined;
}
function reportLink(key, contact, name, message, details) {
  const title = `${name}: ${message}`.slice(0, 120);
  const linkOf = (body) => contact.kind === "github" ? `https://github.com/${contact.repository}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}` : `mailto:${contact.address}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  let body = details;
  while (linkOf(body).length > linkLimit && body.length > 0)
    body = `${body.slice(0, Math.floor(body.length * 0.8))}…`;
  return Button({ plain: true, key, href: linkOf(body), label: contact.kind === "github" ? "Report it on GitHub (opens your browser)" : "Email the author (opens your mail app)" });
}
function reportPrompt(name, contact, details) {
  const where = contact === undefined ? `${name} names no place to report it, so find its author from its plugin.json or its marketplace.` : contact.kind === "github" ? `Report it as an issue on https://github.com/${contact.repository}.` : `Email it to ${contact.address}.`;
  return `The ${name} mod failed. Report it to its author. ${where} First check whether it is reported already, and add to that report instead of filing a new one. Show me the report before you post it.

${details}`;
}
function clockTime(at) {
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

// node_modules/@cmodjs/core/runtime/hotkeys.js
async function readCombos(claude, configRoot) {
  if (configRoot === undefined)
    return new Map;
  const text = await claude.fs.read(`${configRoot}/keybindings.json`).catch(ifMissing("{}"));
  try {
    return boundCombos(JSON.parse(text));
  } catch (error) {
    claude.ui.warn("hotkeys:read", `${configRoot}/keybindings.json is not JSON, so cmod reads no combos from it: ${messageOf(error)}`);
    return new Map;
  }
}
async function createHotkeys({ name, declared, configRoot, claude, router, answerInput, report }) {
  const entries = Object.entries(declared);
  if (entries.length === 0)
    return {};
  const combos = await readCombos(claude, configRoot);
  const listeners = new Map;
  const commands = new Map;
  for (const [hotkey, { title }] of entries) {
    listeners.set(hotkey, new Set);
    claude.command.register({ name: hotkeyCommand(name, hotkey), description: title, immediate: true }).then(({ command }) => void commands.set(command, hotkey), (error) => report({ id: `hotkey:${hotkey}`, message: `The ${title} hotkey is not added`, error }));
  }
  router.add("command.run", async (e, next) => {
    const hotkey = commands.get(e.command);
    if (hotkey === undefined)
      return next(e);
    return answerInput(async () => {
      for (const listener of listeners.get(hotkey) ?? []) {
        try {
          await listener();
        } catch (error) {
          report({ id: `hotkey:${hotkey}`, message: `The ${declared[hotkey]?.title ?? hotkey} hotkey failed`, error, isCritical: true });
        }
      }
      return {};
    }, () => next(e));
  });
  return Object.fromEntries(entries.map(([hotkey, { title }]) => [
    hotkey,
    {
      title,
      combo: combos.get(hotkeyCommand(name, hotkey)),
      onPress(listener) {
        listeners.get(hotkey)?.add(listener);
        return { remove: () => void listeners.get(hotkey)?.delete(listener) };
      }
    }
  ]));
}

// node_modules/@cmodjs/core/runtime/drawing-rules.js
var oncePerKey = new Set(["Input", "Select", "Markdown", "Client", "Raster", "Image"]);
function refusal(tree, inside) {
  const seen = new Set;
  for (const { type, key } of nodesIn(tree, inside)) {
    if (!oncePerKey.has(type) || typeof key !== "string")
      continue;
    if (seen.has(`${type}\x00${key}`))
      return `${type} "${key}" is drawn twice; each takes its own key`;
    seen.add(`${type}\x00${key}`);
  }
  const [hovering] = hoversOutsideKeys(tree, inside, false);
  if (hovering === undefined)
    return;
  return `${hovering.type}${typeof hovering.key === "string" ? ` "${hovering.key}"` : ""} hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`;
}
function insideData(node) {
  if (typeof node !== "object" || node === null || Array.isArray(node))
    return;
  const { $cmodElement: type, props } = node;
  if (typeof type !== "string")
    return;
  const fields = typeof props === "object" && props !== null ? props : {};
  return { type, key: fields["key"], hover: fields["hover"], children: [fields["children"]].flat(Number.POSITIVE_INFINITY) };
}
function* nodesIn(node, inside) {
  for (const each of [node].flat(Number.POSITIVE_INFINITY)) {
    const drawn = inside(each);
    if (drawn === undefined)
      continue;
    yield drawn;
    for (const child of drawn.children)
      yield* nodesIn(child, inside);
  }
}
function* hoversOutsideKeys(node, inside, isInKeyedBox) {
  for (const each of [node].flat(Number.POSITIVE_INFINITY)) {
    const drawn = inside(each);
    if (drawn === undefined)
      continue;
    const isKeyed = isInKeyedBox || drawn.type === "Box" && typeof drawn.key === "string";
    if (typeof drawn.hover === "object" && drawn.hover !== null && !("scope" in drawn.hover) && !isKeyed)
      yield drawn;
    for (const child of drawn.children)
      yield* hoversOutsideKeys(child, inside, isKeyed);
  }
}

// node_modules/@cmodjs/core/runtime/widgets.js
var claudeHint = "claude/hint";
var claudeModes = "claude/modes";
var builtInWidgets = [
  { key: claudeHint, mod: "claude", title: "Claude Code's hint", areas: [BelowPrompt] },
  { key: claudeModes, mod: "claude", title: "Claude Code's mode labels", areas: [BelowPrompt] }
];
var areaComponents = { abovePrompt: "AbovePrompt", belowPrompt: "PromptHint", working: "Spinner", turnEnd: "TurnDuration", dashboard: "Pane" };
var promptIndent = 4;
var transcriptIndent = 2;
var widgetSizes = { fit: { flexShrink: 0 }, fill: { flexGrow: 1, flexShrink: 1, minWidth: 0 } };
var separator = "";
function layoutOf(value) {
  const keys = (list) => Array.isArray(list) ? list.filter((key) => typeof key === "string") : [];
  const rowsOf = (list) => Array.isArray(list) ? list.filter(isObject).map((row) => ({ ...row, left: keys(row["left"]), right: keys(row["right"]) })) : [];
  const stored = isObject(value) && isObject(value["areas"]) ? value["areas"] : {};
  return { areas: Object.fromEntries(areas.map((area) => [area, rowsOf(stored[area])])), hidden: isObject(value) ? keys(value["hidden"]) : [] };
}
var stringsIn = (value) => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(stringsIn) : isObject(value) ? Object.values(value).flatMap(stringsIn) : [];
var holds = (row, key) => row.left.includes(key) || row.right.includes(key);
function placedIn(layout, key) {
  return areas.find((area) => layout.areas[area].some((row) => holds(row, key)));
}
function toggled(layout, key) {
  return { ...layout, hidden: layout.hidden.includes(key) ? layout.hidden.filter((each) => each !== key) : [...layout.hidden, key] };
}
function moved(layout, widget, move) {
  const area = placedIn(layout, widget.key);
  if (area === undefined)
    return layout;
  const rows = layout.areas[area];
  const at = rows.findIndex((row) => holds(row, widget.key));
  const row = rows[at];
  const side = row.left.includes(widget.key) ? "left" : "right";
  const withAreas = (changed) => ({ ...layout, areas: { ...layout.areas, ...Object.fromEntries(Object.entries(changed).map(([name, list]) => [name, list.filter((each) => stringsIn(each).length > 0)])) } });
  if (move === "left" || move === "right") {
    const sequence = [...row.left, separator, ...row.right];
    const from = sequence.indexOf(widget.key);
    const to = move === "left" ? from - 1 : from + 1;
    if (to < 0 || to >= sequence.length)
      return layout;
    [sequence[from], sequence[to]] = [sequence[to], widget.key];
    const split = sequence.indexOf(separator);
    return withAreas({ [area]: rows.map((each, index) => index === at ? { ...each, left: sequence.slice(0, split), right: sequence.slice(split + 1) } : each) });
  }
  const without = rows.map((each, index) => index === at ? { ...each, left: each.left.filter((key) => key !== widget.key), right: each.right.filter((key) => key !== widget.key) } : each);
  const added = (target) => ({ ...target, left: target?.left ?? [], right: target?.right ?? [], [side]: [...target?.[side] ?? [], widget.key] });
  const target = at + (move === "up" ? -1 : 1);
  if (target >= 0 && target < rows.length)
    return withAreas({ [area]: without.map((each, index) => index === target ? added(each) : each) });
  if (move === "down" && row.left.length + row.right.length > 1)
    return withAreas({ [area]: [...without, added(undefined)] });
  const next = (move === "up" ? areas.slice(0, areas.indexOf(area)).reverse() : areas.slice(areas.indexOf(area) + 1)).find((each) => widget.areas.includes(each));
  if (next === undefined)
    return layout;
  const nextRows = layout.areas[next];
  const landing = move === "up" ? [...nextRows.slice(0, -1), added(nextRows.at(-1))] : [added(nextRows[0]), ...nextRows.slice(1)];
  return withAreas({ [area]: without, [next]: landing });
}
function widgetsOf(input) {
  const listed = isObject(input) && Array.isArray(input["widgets"]) ? input["widgets"] : [];
  return listed.filter(isObject).flatMap((each) => {
    const known = Array.isArray(each["areas"]) ? each["areas"].filter((area) => areas.includes(area)) : [];
    const { side, size } = isObject(each["place"]) ? each["place"] : {};
    const place = { ...side === "left" || side === "right" ? { side } : {}, ...size === "fit" || size === "fill" ? { size } : {} };
    return typeof each["id"] === "string" && typeof each["title"] === "string" && known.length > 0 ? [{ id: each["id"], title: each["title"], areas: known, place }] : [];
  });
}
function serveWidgets({ claude, router, store, report, turnClosedBy, parts, markdownIn, tellStore = () => {
  return;
} }) {
  const path = widgetsPath(store);
  const declared = new Map;
  let stored = layoutOf({});
  let layout = stored;
  let saving = Promise.resolve();
  let placedKeys = new Set;
  const readFile = async () => {
    const file = JSON.parse(await claude.fs.read(path).catch(ifMissing("{}")));
    placedKeys = new Set(stringsIn(isObject(file) ? file["areas"] : undefined));
    return file;
  };
  const read = async () => layoutOf(await readFile());
  const redraw = () => claude.ui.invalidate("ui.render");
  const placed = () => [...builtInWidgets, ...[...declared].flatMap(([mod, list]) => list.map(({ id, title, areas: listed, place }) => ({ key: `${mod}/${id}`, mod, title, areas: listed, ...place === undefined ? {} : { place } })))];
  const change = (edit) => {
    saving = saving.then(async () => {
      const file = await readFile();
      stored = layoutOf(file);
      const current = withNewWidgets(stored);
      const next = edit(current);
      if (next !== current) {
        const kept = isObject(file) ? file : {};
        await claude.fs.write(path, `${JSON.stringify({ ...kept, ...next, areas: { ...isObject(kept["areas"]) ? kept["areas"] : {}, ...next.areas } }, null, 2)}
`);
        await claude.fs.write(storeChangedPath(store), "");
        tellStore("widgets");
        stored = next;
      }
      place();
    }).catch((error) => report("widgets:layout", "Could not save the widget layout", error));
    return saving;
  };
  const listeners = new Set;
  const place = () => {
    layout = withNewWidgets(stored);
    redraw();
    for (const listener of listeners)
      listener();
  };
  const withNewWidgets = (current) => placed().filter(({ key, mod }) => mod !== "claude" && placedIn(current, key) === undefined && !placedKeys.has(key)).reduce((next, { key, areas: [area = AbovePrompt], place }) => {
    const [first, ...rest] = next.areas[area];
    const row = { ...first, left: first?.left ?? [], right: first?.right ?? [] };
    const side = place?.side ?? "left";
    return { ...next, areas: { ...next.areas, [area]: [{ ...row, [side]: [...row[side], key] }, ...rest] } };
  }, current);
  const ask = async (mod) => {
    try {
      declared.set(mod, widgetsOf(await claude.cmod.call({ to: mod, method: partMethods.list, input: null })));
    } catch (error) {
      declared.delete(mod);
      if (!isNotInstalled(mod, error) && !isStillInstalling(mod, error))
        claude.ui.warn(`widgets:list:${mod}`, `cmod: ${mod} did not list its widgets: ${messageOf(error)}`);
    }
  };
  const recheck = async () => {
    const mods = [...declared.keys()];
    await Promise.all(mods.map(ask));
    for (const mod of mods)
      parts.forget(mod);
    redraw();
  };
  const reload = async () => {
    stored = await read();
    if (JSON.stringify(withNewWidgets(stored)) !== JSON.stringify(layout))
      place();
  };
  saving = (async () => {
    const recorded = (await claude.fs.list(`${store}/records`).catch(ifMissing([]))).map((entry) => entry.name).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -".json".length));
    stored = await read().catch((error) => {
      report("widgets:layout", "Could not read the widget layout", error);
      return stored;
    });
    const named = areas.flatMap((area) => stored.areas[area].flatMap((row) => [...row.left, ...row.right])).map((key) => key.slice(0, key.indexOf("/")));
    await Promise.all([...new Set([...recorded, ...named])].filter((mod) => mod !== cmodPluginName && mod !== "claude" && !declared.has(mod)).map(ask));
    place();
  })().catch((error) => report("widgets:layout", "Could not list the widgets of the mods", error));
  const widgetOf = (key) => placed().find((widget) => widget.key === key);
  const cacheKey = (key, area, { columns, surface }, turn) => `${key}\x00${area}\x00${columns}\x00${surface}\x00${turn?.prompt.id ?? ""}`;
  const nameOf = (widget) => `The ${widget.title} widget of ${widget.mod}`;
  const fill = (key, area, at, turn) => {
    const widget = widgetOf(key);
    if (widget === undefined || !widget.areas.includes(area))
      return;
    return parts.fill(widget.mod, cacheKey(key, area, at, turn), { widget: key.slice(widget.mod.length + 1), area, columns: at.columns, surface: at.surface, ...turn === undefined ? {} : { turn } }, nameOf(widget));
  };
  const elementFor = (key, area, at, turn) => {
    const widget = widgetOf(key);
    if (widget === undefined)
      return;
    const element = parts.element(widget.mod, cacheKey(key, area, at, turn), `${key}:`, nameOf(widget), `widget:${key}`);
    return element === undefined || element === null ? undefined : Box({ ...widgetSizes[widget.place?.size ?? "fit"], children: element });
  };
  const isHidden = (key) => layout.hidden.includes(key);
  const shown = (keys) => keys.filter((key) => !isHidden(key));
  const rowsNow = (area, at, turn, isBesideMode = false) => layout.areas[area].flatMap((row) => {
    const side = (keys) => shown(keys).map((key) => elementFor(key, area, at, turn)).filter((each) => each !== undefined);
    const left = side(row.left);
    const right = side(row.right);
    const group = (keys, children) => Box({ flexShrink: shown(keys).some((key) => widgetOf(key)?.place?.size === "fill") ? 1 : 0, minWidth: 0, columnGap: 2, children });
    return left.length + right.length === 0 ? [] : [Box({ ...isBesideMode ? {} : { justifyContent: "space-between", width: at.columns }, columnGap: 2, children: [group(row.left, left), group(row.right, right)] })];
  });
  const keysIn = (area) => layout.areas[area].flatMap((row) => shown([...row.left, ...row.right]));
  const draw = async (area, table, at, turn, isBesideMode = false) => {
    await Promise.all(keysIn(area).map((key) => fill(key, area, at, turn)));
    return drawWith(table, () => rowsNow(area, at, turn, isBesideMode), markdownIn(table, at));
  };
  const rows = (area, at) => {
    const started = keysIn(area).flatMap((key) => fill(key, area, at, undefined) ?? []);
    if (started.length > 0)
      Promise.all(started).then(redraw);
    return rowsNow(area, at, undefined);
  };
  const column = (table, children) => drawWith(table, () => Box({ flexDirection: "column", children }));
  const below = (table, above, added) => added.length === 0 ? above : column(table, [above, ...added]);
  router.add("ui.render", async (e, next) => {
    const table = claude.ui.resolve(e);
    const inTranscript = styledAt(e, viewportColumns(e) - transcriptIndent);
    if (e.component === "AbovePrompt")
      return e.props.hasSurvey ? next(e) : below(table, await next(e), await draw(AbovePrompt, table, styledAt(e, e.props.bodyColumns)));
    if (e.component === "PromptHint") {
      const at = styledAt(e, viewportColumns(e) - promptIndent);
      return isHidden(claudeHint) ? column(table, await draw(BelowPrompt, table, at, undefined, true)) : below(table, await next(e), await draw(BelowPrompt, table, at));
    }
    if (e.component === "SessionMode")
      return isHidden(claudeModes) ? column(table, []) : next(e);
    if (e.component === "Spinner")
      return below(table, await next(e), await draw(Working, table, inTranscript));
    if (e.component === "TurnDuration") {
      const turn = turnClosedBy(e.requestId);
      return below(table, await next(e), turn === undefined ? [] : await draw(TurnEnd, table, inTranscript, turn));
    }
    return next(e);
  });
  return {
    update(mod, { parts: listing, redraw, changed }) {
      if (listing === undefined && redraw !== true && changed === undefined)
        return;
      parts.forget(mod, listing === undefined ? changed : undefined);
      if (listing !== undefined) {
        const listed = widgetsOf(listing);
        const isNewList = JSON.stringify(listed) !== JSON.stringify(declared.get(mod) ?? []);
        declared.set(mod, listed);
        if (isNewList)
          return place();
      }
      claude.ui.invalidate("ui.render");
    },
    widgets: placed,
    layout: () => layout,
    change,
    reload,
    recheck,
    rows,
    draw,
    onChange: (listener) => void listeners.add(listener)
  };
}

// node_modules/@cmodjs/core/runtime/parts.js
function partOf2(input) {
  const id = input["widget"] ?? input["page"];
  return typeof id === "string" ? id : undefined;
}
var layoutInputs = new Set(["columns", "isFocused", "surface"]);
function shownAs(mod, input) {
  const part = Object.entries(input).filter(([key]) => !layoutInputs.has(key)).map(([key, value]) => [key, key === "turn" && isObject(value) && isObject(value["prompt"]) ? value["prompt"]["id"] : value]);
  return `${mod}\x00${JSON.stringify(part)}`;
}
var keptDrawings = 200;
function remember(kept, key, value) {
  kept.delete(key);
  kept.set(key, value);
  const [oldest] = kept.keys();
  if (kept.size > keptDrawings && oldest !== undefined)
    kept.delete(oldest);
}
function drawnParts({ claude, report, press }) {
  const drawn = new Map;
  const drawing = new Map;
  const shownBy = new Map;
  const lastGood = new Map;
  const generations = new Map;
  let forgotten = 0;
  const keyOf = (mod, cached) => `${mod}\x00${cached}`;
  const generationOf = (mod, part) => Math.max(generations.get(mod) ?? 0, part === undefined ? 0 : generations.get(keyOf(mod, part)) ?? 0);
  const toldRefusals = new Set;
  return {
    fill(mod, cached, input, name) {
      const key = keyOf(mod, cached);
      const part = partOf2(input);
      const shown = shownAs(mod, input);
      remember(shownBy, key, shown);
      const generation = generationOf(mod, part);
      if (drawn.get(key)?.generation === generation)
        return;
      const keep = (data, failure) => {
        const rule = data === null ? undefined : refusal(data.tree, insideData);
        const told = `${mod}\x00${part ?? ""}\x00${rule}`;
        if (rule !== undefined && !toldRefusals.has(told)) {
          toldRefusals.add(told);
          report(`refused:${mod}/${part ?? "markdown"}`, `${name} drew what Claude Code refuses`, new Error(rule));
        }
        remember(drawn, key, { data, ...failure === undefined ? {} : { failure }, isRefused: rule !== undefined, generation });
        if (data !== null && rule === undefined)
          remember(lastGood, shown, data);
        if (generationOf(mod, part) !== generation)
          claude.ui.invalidate("ui.render");
      };
      const pending = drawing.get(key) ?? claude.cmod.call({ to: mod, method: partMethods.draw, input }).then((data) => keep(data ?? null), (error) => {
        if (isStillInstalling(mod, error))
          return keep(drawn.get(key)?.data ?? null);
        report(`draw:${mod}`, `${name} drew nothing`, error);
        keep(drawn.get(key)?.data ?? null, messageOf(error));
      }).finally(() => drawing.delete(key));
      drawing.set(key, pending);
      return pending;
    },
    element(mod, cached, keyPrefix, name, reportId) {
      const key = keyOf(mod, cached);
      const entry = drawn.get(key);
      const shown = shownBy.get(key) ?? "";
      if (entry !== undefined)
        remember(drawn, key, entry);
      const data = entry !== undefined && entry.data !== null && !entry.isRefused ? entry.data : lastGood.get(shown);
      if (data === undefined)
        return;
      remember(lastGood, shown, data);
      if (data.tree === null)
        return null;
      try {
        return elementOf(data.tree, keyPrefix, (handler, args) => press(mod, { draw: data.draw, handler, args }));
      } catch (error) {
        report(reportId, `${name} could not draw`, error);
        return;
      }
    },
    failure(mod, cached) {
      return drawn.get(keyOf(mod, cached))?.failure;
    },
    forget(mod, ids) {
      forgotten += 1;
      for (const key of ids?.map((id) => keyOf(mod, id)) ?? [mod])
        generations.set(key, forgotten);
    }
  };
}
var askedWaitMs = 1000;
var keptUiDraws = 2;
var settingsView = "settings";
function providedBy(listing) {
  if (!isObject(listing))
    return [];
  const named = Array.isArray(listing["provides"]) ? listing["provides"].filter((each) => typeof each === "string") : [];
  return listing["stylesMarkdown"] === true && !named.includes(styleInterface) ? [...named, styleInterface] : named;
}
var listedIn = (input, field) => isObject(input) && Array.isArray(input[field]) ? input[field].filter(isObject) : [];
var isNamed = (each) => typeof each["id"] === "string" && typeof each["title"] === "string";
function viewsOf(input) {
  return listedIn(input, "pages").flatMap((each) => isNamed(each) && (each["place"] === "sidebar" || each["place"] === "settings") ? [{ id: each.id, title: each.title, place: each["place"] }] : []);
}
function pagesOf(input) {
  return listedIn(input, "pages").flatMap((each) => isNamed(each) && each["place"] === undefined ? [{ id: each.id, title: each.title }] : []);
}
function partsOf(mod, listing) {
  return { mod, widgets: widgetsOf(listing), views: viewsOf(listing), pages: pagesOf(listing) };
}
function serveParts({ claude, router, report, tellRefusedPress, widgets, parts, tellStylers, tellUi, tellProviders = () => {
  return;
} }) {
  const declared = new Map;
  const provided = new Map;
  const providersOf = (name) => [...provided.get(name) ?? []];
  const shownBy = new Map;
  let inApps = new Map;
  let isHosted = false;
  const tellShown = (mod) => {
    const shown = { ...shownBy.get(mod) ?? { open: [], shown: null, isFocused: false }, inApps: inApps.get(mod) ?? [] };
    claude.cmod.call({ to: mod, method: partMethods.shown, input: plain(shown) }).catch((error) => claude.ui.warn(`pages:shown:${mod}`, `cmod: ${mod} did not hear which of its views and pages show: ${messageOf(error)}`));
  };
  const asking = new Map;
  const pressing = new Set;
  let waiting = [];
  let inputDepth = 0;
  let applyTo = async () => {
    return;
  };
  let openIn = async () => {
    return;
  };
  let started = () => {
    return;
  };
  let declaredChanged = () => {
    return;
  };
  const run = (mod, requests) => applyTo(mod, requests).catch((error) => report(`pages:${mod}`, `Could not show the view or page ${mod} asked for`, error));
  const takeWaiting = async () => {
    const taken = waiting;
    waiting = [];
    for (const { mod, requests } of taken)
      await run(mod, requests);
  };
  const settle = async (earlier) => {
    const own = () => [...pressing].filter((pending) => !earlier.has(pending));
    for (let pending = own();pending.length > 0; pending = own())
      await Promise.allSettled(pending);
    await takeWaiting();
  };
  const wrapped = async (next) => {
    inputDepth += 1;
    const earlier = new Set(pressing);
    try {
      const answer = await next();
      await settle(earlier);
      return answer;
    } finally {
      inputDepth -= 1;
    }
  };
  router.add("command.run", (e, next) => wrapped(async () => waiting.length > 0 ? {} : next(e)));
  router.add("ui.press", (e, next) => wrapped(() => next(e)));
  const declare = (mod, listing) => {
    const before = declared.get(mod);
    const after = partsOf(mod, listing);
    declared.set(mod, after);
    const changedParts = uiParts.filter((part) => JSON.stringify(before?.[part] ?? []) !== JSON.stringify(after[part]));
    for (const part of changedParts)
      tellUi("Change", { part });
    if (before === undefined || changedParts.length > 0)
      declaredChanged(mod);
  };
  const ask = (mod) => {
    const pending = asking.get(mod) ?? claude.cmod.call({ to: mod, method: partMethods.list, input: null }).then((listing) => declare(mod, listing), (error) => {
      if (!isNotInstalled(mod, error) && !isStillInstalling(mod, error))
        claude.ui.warn(`pages:list:${mod}`, `cmod: ${mod} did not list its views and pages: ${messageOf(error)}`);
    }).finally(() => asking.delete(mod));
    asking.set(mod, pending);
    return pending;
  };
  const provide = (mod, names) => {
    const wasStyler = provided.get(styleInterface)?.has(mod) === true;
    const left = [...provided].filter(([name, mods]) => !names.includes(name) && mods.delete(mod)).map(([name]) => name);
    const arrived = names.filter((name) => provided.get(name)?.has(mod) !== true);
    for (const name of names)
      provided.set(name, (provided.get(name) ?? new Set).add(mod));
    if (left.length + arrived.length > 0)
      tellProviders([...left, ...arrived]);
    if (wasStyler || names.includes(styleInterface))
      restyle(mod);
  };
  const restyle = (mod) => {
    parts.forget(mod);
    const listed = providersOf(styleInterface);
    tellStylers(listed);
    for (const told of declared.keys()) {
      if (told === cmodPluginName)
        continue;
      claude.cmod.call({ to: told, method: partMethods.stylers, input: listed }).catch((error) => {
        if (!isStillInstalling(told, error))
          claude.ui.warn(`pages:stylers:${told}`, `cmod: ${told} did not hear which mods style markdown: ${messageOf(error)}`);
      });
    }
  };
  const idsOf = (mod) => {
    const known = declared.get(mod);
    return [...known?.widgets ?? [], ...known?.views ?? [], ...known?.pages ?? []].map(({ id }) => id);
  };
  const isShownByApps = (mod, id) => {
    const known = declared.get(mod);
    return known?.views.some((each) => each.id === id && each.place === "sidebar") === true || known?.pages.some((each) => each.id === id) === true;
  };
  const tellRequested = (mod, requests, isAsked) => {
    const asked = isAsked ? { isAsked: true } : {};
    for (const request of requests) {
      const isInSettings = "settings" in request || "open" in request && declared.get(mod)?.views.some((each) => each.id === request.open && each.place === "settings") === true;
      if ("open" in request && isShownByApps(mod, request.open))
        tellUi("Open", { mod, id: request.open, ...asked });
      if (isInSettings && isShownByApps(cmodPluginName, settingsView))
        tellUi("Open", { mod: cmodPluginName, id: settingsView, ...asked });
      if ("close" in request && isShownByApps(mod, request.close))
        tellUi("Close", { mod, id: request.close });
    }
  };
  const revealed = (mod, id) => {
    if (!isHosted || !isShownByApps(mod, id))
      return false;
    tellUi("Open", { mod, id, isAsked: true });
    return true;
  };
  const update = (mod, { parts: listing, redraw, changed, requests, isAsked, isStart }) => {
    if (isStart === true)
      started(mod);
    if (listing !== undefined)
      declare(mod, listing);
    if (listing !== undefined)
      provide(mod, providedBy(listing));
    const isWhole = redraw === true && changed === undefined;
    const redrawn = [...new Set([...changed ?? [], ...(requests ?? []).flatMap((request) => ("open" in request) ? [request.open] : [])])];
    if (listing !== undefined || isWhole || redrawn.length > 0)
      widgets.update(mod, { ...listing === undefined ? {} : { parts: listing }, ...isWhole ? { redraw: true } : {}, ...redrawn.length === 0 ? {} : { changed: redrawn } });
    for (const id of isWhole ? idsOf(mod) : changed ?? [])
      tellUi("Redraw", { mod, id });
    if (requests === undefined || requests.length === 0)
      return false;
    tellRequested(mod, requests, isAsked === true);
    if (isAsked !== true)
      return void run(mod, requests), false;
    waiting.push({ mod, requests });
    if (inputDepth > 0)
      return true;
    claude.clock.after(askedWaitMs, () => void takeWaiting());
    return false;
  };
  const press = (mod, input) => {
    const pending = claude.cmod.call({ to: mod, method: partMethods.press, input }).then((answer) => void update(mod, isObject(answer) ? answer : {}), (error) => {
      parts.forget(mod);
      claude.ui.invalidate("ui.render");
      tellRefusedPress(mod, error);
    }).finally(() => pressing.delete(pending));
    pressing.add(pending);
    if (inputDepth === 0)
      pending.then(takeWaiting);
    return pending;
  };
  const plain = (data) => JSON.parse(JSON.stringify(data));
  const nameOf = (mod, id) => `The ${id} ${declared.get(mod)?.pages.some((each) => each.id === id) === true ? "page" : "view"} of ${mod}`;
  const element = (mod, id, params, columns, isFocused, surface) => {
    if (!declared.has(mod))
      ask(mod);
    const cached = `${id}\x00${JSON.stringify(params ?? null)}\x00${columns}\x00${isFocused}\x00${surface}`;
    const name = nameOf(mod, id);
    parts.fill(mod, cached, { page: id, params: plain(params ?? null), columns, isFocused, surface }, name)?.then(() => claude.ui.invalidate("ui.render"));
    const failure = parts.failure(mod, cached);
    return parts.element(mod, cached, `${mod}/${id}:`, name, `page:${mod}/${id}`) ?? (failure === undefined ? undefined : Text({ color: "error", children: `${name} could not draw: ${failure}` }));
  };
  const pressable = new Map;
  const uiDraws = new Map;
  let lastHandler = 0;
  const numbered = (part, component, drawn) => {
    const numbers = [];
    const tree = elementData(drawn, (run) => {
      lastHandler += 1;
      pressable.set(lastHandler, { ...part, component, run });
      numbers.push(lastHandler);
      return lastHandler;
    });
    const key = `${part.mod}/${part.id}`;
    const earlier = uiDraws.get(key) ?? [];
    const kept = [...earlier, numbers].slice(-keptUiDraws);
    for (const draw of earlier)
      if (!kept.includes(draw))
        for (const handler of draw)
          pressable.delete(handler);
    uiDraws.set(key, kept);
    return tree;
  };
  const viewOrPage = ({ mod, id }) => {
    const known = declared.get(mod);
    return known?.views.find((each) => each.id === id) ?? known?.pages.find((each) => each.id === id);
  };
  let closedTurn;
  const drawnPart = async (part, columns, surface, shownIn) => {
    const { mod, id } = part;
    if (viewOrPage(part) !== undefined) {
      const params = shownBy.get(mod)?.open.find((each) => each.id === id)?.params ?? null;
      const cached = `${id}\x00${JSON.stringify(params)}\x00${columns}\x00true\x00${surface}`;
      const name = nameOf(mod, id);
      await parts.fill(mod, cached, { page: id, params: plain(params), columns, isFocused: true, surface }, name);
      return { cached, name, keyPrefix: `${mod}/${id}:`, component: "Pane" };
    }
    const widget = declared.get(mod)?.widgets.find((each) => each.id === id);
    if (widget === undefined)
      throw new Error(`${mod} has no widget, view, or page ${id} in this session.`);
    const name = `The ${widget.title} widget of ${mod}`;
    if (shownIn !== undefined && !widget.areas.includes(shownIn))
      throw new Error(`${name} draws in ${listed(widget.areas)}, not ${shownIn}.`);
    const area = shownIn ?? (widget.areas.includes(Dashboard) ? Dashboard : widget.areas[0] ?? Dashboard);
    const turn = area === TurnEnd ? closedTurn : undefined;
    if (area === TurnEnd && turn === undefined)
      return;
    const key = `${mod}/${id}`;
    const cached = `${key}\x00${area}\x00${columns}\x00${surface}\x00${turn?.prompt.id ?? ""}`;
    await parts.fill(mod, cached, { widget: id, area, columns, surface, ...turn === undefined ? {} : { turn } }, name);
    return { cached, name, keyPrefix: `${key}:`, component: areaComponents[area] };
  };
  const ui = {
    widgets: () => [...declared.values()].flatMap(({ mod, widgets: listed }) => listed.map(({ id, areas }) => ({ mod, id, areas }))),
    views: () => [...declared.values()].flatMap(({ mod, views }) => views.flatMap(({ id, title, place }) => place === "sidebar" ? [{ mod, id, title }] : [])),
    pages: () => [...declared.values()].flatMap(({ mod, pages }) => pages.map(({ id, title }) => ({ mod, id, title }))),
    async draw(_session, part, { columns, surface, area }) {
      const drawing = await drawnPart(part, columns, surface, area);
      if (drawing === undefined)
        return null;
      const { cached, name, keyPrefix, component } = drawing;
      const failure = parts.failure(part.mod, cached);
      if (failure !== undefined)
        throw new Error(`${name} could not draw: ${failure}`);
      const drawn = parts.element(part.mod, cached, keyPrefix, name, `ui:${part.mod}/${part.id}`);
      return drawn === undefined ? null : numbered(part, component, drawn ?? Box({}));
    },
    async press(_session, handler, { surface, key, value, kind, link }) {
      const known = pressable.get(handler);
      if (known === undefined)
        throw new Error(`cmod: ${stalePress}`);
      const pressed = { plugin: known.mod, element: key ?? "", component: known.component, requestId: known.id, surface, ...kind === undefined ? {} : { kind }, ...value === undefined ? {} : { value }, ...link === undefined ? {} : { link } };
      await known.run(...link !== undefined ? [link, pressed] : value !== undefined ? [value, pressed] : [pressed]);
      return null;
    },
    async open(_session, part) {
      if (viewOrPage(part) === undefined)
        throw new Error(`${part.mod} has no view or page ${part.id} in this session.`);
      await openIn(part.mod, part.id, true);
      return null;
    },
    async close(_session, part) {
      await openIn(part.mod, part.id, false);
      return null;
    },
    shown(_session, listed, hosted) {
      isHosted = hosted === true;
      const next = new Map;
      for (const { mod, id } of listed)
        next.set(mod, [...next.get(mod) ?? [], id]);
      const changed = [...new Set([...inApps.keys(), ...next.keys()])].filter((mod) => JSON.stringify(inApps.get(mod) ?? []) !== JSON.stringify(next.get(mod) ?? []));
      inApps = next;
      for (const mod of changed)
        tellShown(mod);
      return null;
    }
  };
  return {
    declared: () => [...declared.values()],
    providers: providersOf,
    stylers: () => providersOf(styleInterface),
    element,
    press,
    update,
    isHosted: () => isHosted,
    revealed,
    tell(mod, shown) {
      shownBy.set(mod, shown);
      tellShown(mod);
    },
    apply(listener) {
      applyTo = listener;
    },
    onOpen(listener) {
      openIn = listener;
    },
    onStart(listener) {
      started = listener;
    },
    onDeclare(listener) {
      declaredChanged = listener;
    },
    turnClosed(turn) {
      closedTurn = turn;
      for (const { mod, widgets: listed } of declared.values())
        for (const { id, areas } of listed)
          if (areas.includes(TurnEnd))
            tellUi("Redraw", { mod, id });
    },
    ui
  };
}

// node_modules/@cmodjs/core/runtime/watches.js
var watchMs = 500;
var missingEvery = 4;
var watchedFiles = 2000;
function createWatches(claude, report) {
  const watches = new Set;
  let polling;
  let isPolling = false;
  let ticks = 0;
  const stampsOf = async (watch) => {
    const { paths } = watch;
    const stamps = new Map;
    const missing = new Set;
    const skipped = ticks % missingEvery === 0 ? new Set : watch.missing;
    const visit = async (path, isMatch, depthLeft) => {
      const stat = await claude.fs.stat(path).catch(ifMissing(undefined));
      if (stat === undefined)
        return;
      if (stat.kind !== "dir") {
        if (!isMatch(path))
          return;
        if (stamps.size === watchedFiles)
          throw new Error(`fs.onChange watches at most ${watchedFiles} files, and ${paths.join(", ")} holds more, so it stopped. Watch a smaller folder.`);
        return void stamps.set(path, stat.mtimeMs);
      }
      if (depthLeft === 0)
        return;
      for (const entry of await claude.fs.list(path).catch(ifMissing([])))
        await visit(`${path}/${entry.name}`, isMatch, depthLeft - 1);
    };
    for (const path of paths) {
      const scanned = $s.scan(path);
      const base = scanned.isGlob ? scanned.base : path;
      if (skipped.has(base)) {
        missing.add(base);
        continue;
      }
      if (scanned.isGlob)
        await visit(base, $s(path, { dot: true }), scanned.glob.includes("**") ? Number.POSITIVE_INFINITY : scanned.glob.split("/").length);
      else
        await visit(path, () => true, Number.POSITIVE_INFINITY);
      if (![...stamps.keys()].some((seen) => seen === base || seen.startsWith(`${base}/`)))
        missing.add(base);
    }
    watch.missing = missing;
    return stamps;
  };
  const stop = (watch) => {
    watches.delete(watch);
    if (watches.size > 0)
      return;
    polling?.cancel();
    polling = undefined;
  };
  const stampsOrStop = (watch) => stampsOf(watch).catch((error) => {
    stop(watch);
    report({ id: "fs:onChange", message: "Could not read the files fs.onChange watches", error });
    return;
  });
  const poll = async () => {
    if (isPolling)
      return;
    isPolling = true;
    ticks += 1;
    try {
      for (const watch of watches) {
        const now = await stampsOrStop(watch);
        if (now === undefined)
          continue;
        const before = watch.seen;
        watch.seen = now;
        if (before === undefined)
          continue;
        const changes = [
          ...[...now].filter(([path, at]) => before.has(path) && before.get(path) !== at).map(([path]) => ({ path, type: "change" })),
          ...[...now.keys()].filter((path) => !before.has(path)).map((path) => ({ path, type: "add" })),
          ...[...before.keys()].filter((path) => !now.has(path)).map((path) => ({ path, type: "unlink" }))
        ];
        for (const change of changes)
          await Promise.resolve().then(() => watch.listener(change)).catch((error) => report({ id: "fs:onChange", message: "The fs.onChange listener failed", error }));
      }
    } finally {
      isPolling = false;
    }
  };
  return {
    add(paths, listener) {
      const watch = { paths, listener, seen: undefined, missing: new Set };
      watches.add(watch);
      stampsOrStop(watch).then((stamps) => void (watch.seen ??= stamps));
      polling ??= claude.clock.every(watchMs, () => void poll());
      return { remove: () => stop(watch) };
    }
  };
}

// node_modules/@cmodjs/core/ui/palette.js
var themePalette = {
  foreground: "text",
  background: "inverseText",
  mutedForeground: "inactive",
  border: "subtle",
  input: "promptBorder",
  primary: "claude",
  accent: "userMessageBackground",
  info: "suggestion",
  success: "success",
  warning: "warning",
  destructive: "error"
};
var ansiPalettes = {
  "dark-ansi": { ...themePalette, mutedForeground: "ansi:whiteBright", input: "ansi:white", border: "ansi:blackBright" },
  "light-ansi": { ...themePalette, mutedForeground: "ansi:black", input: "ansi:blackBright", border: "ansi:white" }
};
function paletteOf(theme) {
  return ansiPalettes[theme] ?? themePalette;
}

// node_modules/@cmodjs/core/ui/components.js
var palette = () => paletteOf(drawnIn().theme);
var toneTokens = { info: "info", success: "success", warning: "warning", critical: "destructive" };
var textOf2 = (tone) => tone === "neutral" ? { dimColor: true } : { color: palette()[toneTokens[tone]] };
var Tabs = hostComponent("Tabs", ({ tabs, selected, onSelect, children }) => ({
  key: "",
  tabs: tabs.map(({ key, label, hotkey }) => ({ key, label, ...hotkey === undefined ? {} : { hotkey }, isSelected: key === selected, onSelect: () => onSelect(key) })),
  ...children === undefined ? {} : { children }
}), ({ key: prefix, tabs, children }) => {
  const row = tabs.map(({ key, label, hotkey, isSelected, onSelect }) => isSelected ? Text({ children: [...hotkey === undefined ? [] : [Text({ color: palette().primary, children: hotkey }), ": "], Text({ bold: true, underline: true, children: label })] }) : Button({ plain: true, dimColor: true, key: `${prefix}tab:${key}`, ...hotkey === undefined ? {} : { hotkey }, label, onPress: onSelect }));
  return Box({ flexDirection: "column", gap: 1, children: [Box({ gap: 3, children: row }), children] });
});
var Split = hostComponent("Split", ({ children }) => ({ children }), ({ children }) => {
  const width = `${Math.floor(100 / Math.max(children.length, 1))}%`;
  return Box({ gap: 1, children: children.map((child) => Box({ width, children: child })) });
});
var Panel = hostComponent("Panel", ({ title, description, actions, children }) => ({ title, ...description === undefined ? {} : { description }, ...actions === undefined ? {} : { actions }, ...children === undefined ? {} : { children } }), ({ title, description, actions, children }) => {
  const header = description === undefined && actions === undefined ? [] : [Box({ justifyContent: "space-between", columnGap: 2, flexWrap: "wrap", children: [Text({ dimColor: true, wrap: "wrap", children: description ?? "" }), ...actions === undefined ? [] : [Box({ gap: 2, flexShrink: 0, children: actions })]] })];
  return Box({
    flexDirection: "column",
    flexGrow: 1,
    children: [
      Box({ flexDirection: "column", flexGrow: 1, gap: header.length === 0 ? 0 : 1, minWidth: [...title].length + 6, borderStyle: "round", borderColor: palette().border, paddingX: 1, children: [...header, children] }),
      Box({ position: "absolute", top: 0, left: 2, children: Text({ bold: true, wrap: "truncate-end", children: ` ${title} ` }) })
    ]
  });
});
var Toggle = hostComponent("Toggle", ({ label, checked, onChange }) => ({ key: "", label, checked, onToggle: () => onChange(!checked) }), ({ key, label, checked, onToggle }) => Button({ plain: true, key: `${key}toggle:${label}`, label: `${checked ? "[x]" : "[ ]"} ${label}`, onPress: onToggle }));
var cardColumns = 36;
function card(text, isShown) {
  return Box({
    position: "absolute",
    bottom: 1,
    left: 0,
    width: Math.min(text.length + 2, cardColumns),
    ...isShown ? {} : { display: "none", hover: { display: "flex" } },
    backgroundColor: palette().foreground,
    paddingX: 1,
    children: Text({ color: palette().background, wrap: "wrap", children: text })
  });
}
var Tooltip = hostComponent("Tooltip", ({ text, children }) => ({ key: "", text, ...children === undefined ? {} : { children } }), ({ key, text, children }) => Box({ key: `${key}tooltip:${text}`, children: [children, card(text, false)] }));
var Help = hostComponent("Help", ({ text, isOpen, onOpenChange }) => ({ key: "", text, isOpen, onToggle: () => onOpenChange(!isOpen) }), ({ key, text, isOpen, onToggle }) => Box({ key: `${key}help:${text}`, children: [Button({ plain: true, key: `${key}help-button:${text}`, label: "?", onPress: onToggle }), card(text, isOpen)] }));
var Dialog = hostComponent("Dialog", ({ title, children, actions }) => ({ title, actions, ...children === undefined ? {} : { children } }), ({ title, children, actions }) => Box({ flexDirection: "column", gap: 1, paddingX: 1, children: [Text({ bold: true, children: title }), children, Box({ gap: 2, children: actions })] }));
var Pagination = hostComponent("Pagination", ({ page, pages, onPage }) => ({
  page,
  pages,
  ...page > 1 ? { onPrevious: () => onPage(page - 1) } : {},
  ...page < pages ? { onNext: () => onPage(page + 1) } : {}
}), ({ page, pages, onPrevious, onNext }) => Box({
  gap: 2,
  children: [
    onPrevious === undefined ? Text({ dimColor: true, children: "p: Previous" }) : Button({ plain: true, hotkey: "p", label: "Previous", onPress: onPrevious }),
    Text({ dimColor: true, children: `${page} of ${pages}` }),
    onNext === undefined ? Text({ dimColor: true, children: "n: Next" }) : Button({ plain: true, hotkey: "n", label: "Next", onPress: onNext })
  ]
}));
var eighths = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
var roundedLeft = "";
var roundedRight = "";
function filledSections(sections) {
  let reached = 0;
  return sections.map((section) => {
    const filled = Math.min(Math.max(section.value, 0), 100 - reached);
    reached += filled;
    return { ...section, value: filled };
  });
}
var Progress = hostComponent("Progress", ({ width = 24, label, buffer, ...given }) => {
  const sections = "sections" in given ? filledSections(given.sections) : given.tone === undefined ? undefined : filledSections([given]);
  const value = sections === undefined && "value" in given ? Math.min(Math.max(given.value, 0), 100) : (sections ?? []).reduce((sum, each) => sum + each.value, 0);
  const buffered = buffer === undefined ? undefined : Math.min(Math.max(buffer, value), 100);
  return { value, width, ...label === undefined ? {} : { label }, ...sections === undefined ? {} : { sections }, ...buffered === undefined || buffered === value ? {} : { buffer: buffered } };
}, ({ value, width, sections, buffer }) => {
  const isRounded = drawnIn().hasNerdFont && width > 2;
  const colors = palette();
  const cells = isRounded ? width - 2 : width;
  const units = cells * eighths.length;
  let reached = 0;
  const ends = (sections ?? [{ value }]).map((section) => {
    reached += section.value;
    return { end: Math.round(reached / 100 * units), color: "color" in section ? section.color : section.tone === undefined ? colors.primary : section.tone === "neutral" ? colors.mutedForeground : colors[toneTokens[section.tone]] };
  });
  const buffered = Math.round((buffer ?? 0) / 100 * units);
  const colorAt = (unit) => ends.find(({ end }) => unit < end)?.color ?? (unit < buffered ? colors.input : colors.border);
  const drawn = [];
  for (let cell = 0;cell < cells; cell++) {
    const from = cell * eighths.length;
    const left = colorAt(from);
    const right = colorAt(from + eighths.length - 1);
    let edge = 1;
    while (edge < eighths.length && colorAt(from + edge) === left)
      edge++;
    drawn.push(left === right ? { color: left, children: "█" } : { color: left, backgroundColor: right, children: eighths[edge] ?? "█" });
  }
  const capped = isRounded ? [{ color: colorAt(0), children: roundedLeft }, ...drawn, { color: colorAt(units - 1), children: roundedRight }] : drawn;
  return Text({ children: runsOf(capped).map((run) => Text(run)) });
});
function runsOf(cells) {
  const runs = [];
  for (const cell of cells) {
    const last = runs.at(-1);
    if (last !== undefined && last.color === cell.color && last.backgroundColor === cell.backgroundColor && last.children !== roundedLeft && cell.children !== roundedRight)
      last.children += cell.children;
    else
      runs.push({ ...cell });
  }
  return runs;
}
var List = hostComponent("List", ({ label, children }) => ({ label, ...children === undefined ? {} : { children } }), ({ children }) => Box({ flexDirection: "column", children }));
var statusOf = (tone) => tone === undefined ? [] : [tone === "off" ? Text({ dimColor: true, children: "○ " }) : Text({ ...textOf2(tone), children: "● " })];
function treeRow({ key, label, description, leading, trailing, tone, isSelected, depth = 0, isOpen, onToggle, onPress }) {
  const opener = isOpen !== undefined && onToggle !== undefined ? Button({ plain: true, key: `${key}:toggle`, onPress: onToggle, children: Text({ dimColor: true, children: isOpen ? "▾" : "▸" }) }) : Text({ children: " " });
  const shown = Text({ wrap: "truncate-end", ...isSelected === true ? { bold: true } : {}, children: [...statusOf(tone), ...leading === undefined ? [] : [Text({ dimColor: true, children: `${leading} ` })], label] });
  const row = Box({ columnGap: 1, minWidth: 0, children: [opener, onPress === undefined ? shown : Button({ plain: true, key, onPress, children: shown })] });
  const end = [...description === undefined ? [] : [Text({ dimColor: true, children: description })], ...trailing === undefined ? [] : [trailing]];
  if (end.length === 0)
    return Box({ paddingLeft: depth * 2, children: row });
  return Box({ width: "100%", paddingLeft: depth * 2, columnGap: 1, justifyContent: "space-between", children: [row, Box({ flexShrink: 0, columnGap: 1, children: end })] });
}
var ListItem = hostComponent("ListItem", ({ onOpenChange, ...props }) => ({ ...props, ...onOpenChange === undefined || props.isOpen === undefined ? {} : { onToggle: () => onOpenChange(props.isOpen !== true) } }), (props) => {
  const { key, label, description, leading, trailing, tone, isSelected, depth, onPress } = props;
  if (depth !== undefined)
    return treeRow(props);
  const shown = [...statusOf(tone), ...leading === undefined ? [] : [Text({ dimColor: true, children: `${leading} ` })], label, ...description === undefined ? [] : [Text({ dimColor: true, children: ` ${description}` })], ...trailing === undefined ? [] : [" ", trailing]];
  if (isSelected === true || onPress === undefined)
    return Box({ ...isSelected === true ? { backgroundColor: palette().accent } : {}, paddingX: 1, children: Text({ wrap: "truncate-end", ...isSelected === true ? { bold: true } : {}, children: shown }) });
  return Box({ paddingX: 1, children: Button({ plain: true, dimColor: true, key, onPress, children: shown }) });
});
var Badge = hostComponent("Badge", ({ tone = "neutral", children }) => ({ tone, children }), ({ tone, children }) => Text({ ...textOf2(tone), children }));
var wordsOf = (children) => {
  const all = [children].flat(Infinity).filter((each) => each !== null && each !== undefined && typeof each !== "boolean");
  return all.every((each) => typeof each === "string" || typeof each === "number") ? all.join("") : undefined;
};
var Banner = hostComponent("Banner", ({ tone = "info", title, children, actions }) => ({ tone, ...title === undefined ? {} : { title }, ...children === undefined ? {} : { children }, ...actions === undefined ? {} : { actions } }), ({ tone, title, children, actions }) => Box({
  flexDirection: "column",
  children: [
    ...title === undefined ? [] : [Text({ ...textOf2(tone), bold: true, wrap: "wrap", children: title })],
    ...children === undefined ? [] : [wordsOf(children) === undefined ? children : Text({ ...title === undefined ? textOf2(tone) : {}, wrap: "wrap", children: wordsOf(children) })],
    ...actions === undefined ? [] : [Box({ gap: 2, flexShrink: 0, children: actions })]
  ]
}));

// node_modules/@cmodjs/core/runtime/lifecycle.js
var listenMethods = [conversationMethods.subscribe, conversationMethods.watchBefore];
var answeredAtOnce = [...listenMethods, partMethods.draw];
var announcedKey = "cmod:announced";
var cmodUpdatedKey = "cmod:cmod-updated-for";
var installId = "cmod:install";
var askingId = "cmod:asking";
var recordId = "cmod:record";
var downloadId = "cmod:download";
var installRetrySeconds = [2, 4, 8, 16, 32, 64, 128];
var cmodCheckMs = 1000;
var recordCheckMs = 1000;
var drawsPerMs = 1000;
var cmodWaitMs = 60000;
var cmodSlowCheckMs = 1e4;
var startHoldMs = hookMs / 2;
var stallTicks = 3;
var stallMs = 60000;
var settingsLoadMs = 500;
var shellTools = ["Bash", "PowerShell"];
var factsMs = 2000;
async function roundsBarEnds(claude) {
  const path = preferencesPath(await cmodStore(claude));
  const text = await claude.fs.read(path).catch(ifMissing(undefined));
  return parsePreferences(text === undefined ? undefined : JSON.parse(text), path).roundsBarEnds;
}
function followDrawnIn(claude, name) {
  let facts = { hasNerdFont: false, theme: "dark" };
  let isNerdFont;
  let readAt = Number.NEGATIVE_INFINITY;
  let isReading = false;
  const read = async (now) => {
    readAt = now;
    isNerdFont ??= claude.env.terminal().then(isNerdFontTerminal);
    const [rounds, rows, isKnown] = await Promise.all([
      roundsBarEnds(claude).catch((error) => (claude.ui.warn("preferences:read", `${name} rounds its bars only in a terminal it knows: ${messageOf(error)}`), false)),
      claude.config.list().catch((error) => (claude.ui.warn("config:read", `${name} draws for a theme with full color: ${messageOf(error)}`), [])),
      isNerdFont
    ]);
    const theme = rows.find((row) => row.key === "theme")?.value;
    const next = { hasNerdFont: rounds || isKnown, theme: typeof theme === "string" ? theme : "dark" };
    const isChanged = next.hasNerdFont !== facts.hasNerdFont || next.theme !== facts.theme;
    facts = next;
    return isChanged;
  };
  return {
    facts: () => facts,
    read: async () => void await read(await claude.clock.now()),
    drawn: () => {
      if (isReading)
        return;
      isReading = true;
      claude.clock.now().then((now) => now - readAt >= factsMs && read(now)).then((isChanged) => isChanged && claude.ui.invalidate("ui.render")).finally(() => void (isReading = false));
    }
  };
}
async function readPlugin(claude) {
  const { name, root } = claude.plugin;
  const read = (path) => claude.fs.read(path).catch(ifMissing(undefined));
  const [manifest, packageJson, store] = await Promise.all([readJson(read, `${root}/.claude-plugin/plugin.json`), readJson(read, `${root}/package.json`), cmodStore(claude)]);
  const version = isObject(manifest) && typeof manifest["version"] === "string" ? manifest["version"] : undefined;
  const steps = readSteps(packageJson) ?? {};
  if (name === cmodPluginName) {
    const installed = await newestCmodVersion(claude);
    return { name, root, version, store, steps, isInstalled: version !== undefined && installed !== undefined && isAtLeast(installed, version), shouldRecord: false };
  }
  const plugin = { name, root, version, store, steps };
  const record = await readRecord(read, store, name);
  if (Object.keys(steps).length === 0)
    return { ...plugin, isInstalled: true, shouldRecord: record?.version !== version };
  const readStepFile = async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.kind === "file" ? claude.fs.read(path) : undefined;
  const scripts = await scriptsSha256(steps, {
    read: (path) => readStepFile(`${root}/${path}`),
    list: (folder) => filesBelow(claude, `${root}/${folder}`)
  });
  if (version === undefined || record?.scriptsSha256 !== scripts)
    return { ...plugin, isInstalled: false, shouldRecord: false };
  const isInstalled = record.version === version || record.root === root;
  const modifiedMs = await programModifiedMs(async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.mtimeMs, store, record);
  return { ...plugin, isInstalled, shouldRecord: isInstalled && (record.version !== version || isProgramNewer(record, modifiedMs)) };
}
async function filesBelow(claude, folder) {
  const entries = await claude.fs.list(folder);
  const paths = await Promise.all(entries.map(async ({ name, kind, isLink }) => {
    if (kind === "file" || isLink)
      return [name];
    if (kind === "dir")
      return (await filesBelow(claude, `${folder}/${name}`)).map((path) => `${name}/${path}`);
    return [];
  }));
  return paths.flat();
}
async function readJson(read, path) {
  const text = await read(path);
  if (text === undefined)
    return;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). Fix it, then press Retry.`);
  }
}
function createLifecycle(definition, permissionRoutes = () => {
  return;
}, options = {}, asksPerson = true, serveCmodPlugin) {
  let router = createRouter();
  let startingRouter;
  let phase = "starting";
  let runtime;
  let programs;
  let plugin;
  let activation;
  let mod;
  const openSettings = async () => {
    await claude().cmod.call({ to: cmodPluginName, method: partMethods.changed, input: { requests: [{ settings: true }], isAsked: true } });
  };
  let imports;
  let raise;
  let settingsLoaded;
  let failure;
  let pluginOptions = options;
  let drawCount = 0;
  const nextDraw = () => drawCount += 1;
  const installer = createInstaller(definition.name, () => claude(), {
    show: (open, next) => {
      if (phase !== "active")
        runtime?.toaster.toast.dismiss(installId);
      runtime?.toaster.toast.info("Finish setting up", { id: askingId, description: next, duration: Infinity, action: { label: "Continue", onClick: open } });
    },
    hide: () => runtime?.toaster.toast.dismiss(askingId)
  }, nextDraw);
  let shouldRecord = false;
  let recording;
  let missedSessionStart;
  let hasHeardSessionStart = false;
  const heldListens = new Map;
  let settleStart = () => {
    return;
  };
  const startSettled = new Promise((resolve) => settleStart = resolve);
  let installSettled;
  let settleInstall = () => {
    return;
  };
  const whenInstalled = () => phase === "installing" || phase === "waiting" ? installSettled ??= new Promise((resolve) => {
    settleInstall = () => {
      installSettled = undefined;
      resolve();
    };
  }) : undefined;
  const claude = () => {
    if (runtime === undefined)
      throw new Error(`${definition.name}: the lifecycle has not started. registerMod(addHook, mod, options) starts it at session.start.`);
    return runtime.claude;
  };
  const installing = (description) => runtime?.toaster.toast.loading("Installing", { id: installId, ...description === undefined ? {} : { description } });
  const toastFailure = (shown) => runtime?.toaster.fail(shown);
  const fail = (reason, fix, retry, error) => {
    phase = "failed";
    settleInstall();
    failure ??= new Error(`${definition.name}: ${reason}${/[.!?]$/.test(reason) ? "" : "."}${fix === undefined ? "" : ` ${fix}`}`, { cause: error });
    const again = retry === undefined ? {} : { retry: () => (failure = undefined, stopRetrying(), retry().catch(report)) };
    toastFailure({ id: installId, message: reason, ...fix === undefined ? {} : { description: fix }, ...error === undefined ? {} : { error }, ...again, isCritical: true });
    watchRecord();
  };
  const notSetUp = () => {
    const why = failure === undefined ? "" : messageOf(failure);
    const own = `${definition.name}: `;
    return why === "" ? `${definition.name} is not set up.` : `${definition.name} is not set up: ${why.startsWith(own) ? why.slice(own.length) : why}`;
  };
  const installAgain = () => install();
  const updateAgain = () => claude().store.delete(cmodUpdatedKey).then(installAgain);
  let retrying;
  const retryLater = (next) => {
    const seconds = installRetrySeconds[Math.min(next.tries, installRetrySeconds.length - 1)];
    retrying?.timer.cancel();
    retrying = { ...next, tries: next.tries + 1, timer: claude().clock.after(seconds * 1000, () => void retryInBackground().catch(report)) };
    fail(next.reason, `Trying again in ${seconds} s.`, installAgain);
  };
  const stopRetrying = () => {
    retrying?.timer.cancel();
    retrying = undefined;
  };
  const failInstall = (reason, when) => {
    if (when === undefined) {
      stopRetrying();
      return fail(reason, undefined, installAgain);
    }
    retryLater({ when, tries: retrying?.when === when ? retrying.tries : 0, reason });
  };
  const retryInBackground = async () => {
    if (phase !== "failed" || retrying === undefined)
      return;
    if (await recover()) {
      stopRetrying();
      return whenActive();
    }
    await install(true);
    await whenActive();
  };
  const finish = async () => {
    await programs?.refresh();
    phase = "ready";
    activation ??= new Promise((resolve) => claude().clock.after(0, () => resolve(activate().catch(report))));
    settleInstall();
    claude().ui.invalidate("ui.render");
  };
  const recordThroughCmod = async () => {
    if (plugin === undefined || await newestCmodVersion(claude()) === undefined)
      return;
    let failed;
    const { code, lastError } = await readLines(claude().process.spawn({ argv: ["cmod", "setup", plugin.root, "--events"], env: { CLAUDE_CODE_SESSION_ID: await claude().session.id() } }), (text) => {
      const event = parseEvent(text);
      if (event.type === "done")
        shouldRecord = false;
      if (event.type === "failed")
        failed = event.message;
    });
    if (!shouldRecord) {
      runtime?.toaster.toast.dismiss(recordId);
      return programs?.refresh();
    }
    if (failed !== undefined)
      return void toastFailure({ id: recordId, message: failed, retry: record, isCritical: true });
    throw new Error(`cmod setup ${formatExit(code, lastError)}`);
  };
  const isInstalledCopy = async () => {
    await recording;
    if (plugin === undefined || plugin.name === cmodPluginName)
      return true;
    const recorded = await readRecord((path) => claude().fs.read(path).catch(ifMissing(undefined)), plugin.store, plugin.name);
    return recorded === undefined || recorded.root === plugin.root;
  };
  const record = () => {
    recording ??= recordThroughCmod().catch((error) => claude().ui.warn("record", `${definition.name} has no cmod record yet: ${messageOf(error)}`)).finally(() => {
      recording = undefined;
    });
  };
  const saveOption = async (key, text) => {
    const option = definition.options?.[key];
    if (option === undefined || plugin === undefined)
      return `${definition.name} has no option ${key}.`;
    const value = option.type === "number" ? Number(text) : option.type === "toggle" ? text.trim() === "true" : option.type === "list" ? text.split(",").map((item) => item.trim()).filter((item) => item !== "") : text;
    const misfit = option.type === "toggle" && !["true", "false"].includes(text.trim()) ? "takes true or false" : fitsOption(option, value);
    if (misfit !== undefined)
      return `${option.title} ${misfit}.`;
    const saved = await claude().process.run(["cmod", "options", "set", plugin.name, key, Array.isArray(value) ? value.join(",") : String(value)]);
    return saved.exitCode === 0 ? undefined : cmodError(saved.stderr, "options") || `cmod options set ${formatExit(saved.exitCode, "")}.`;
  };
  const askOptions = async (missing) => {
    if (!asksPerson || plugin === undefined || (await claude().session.surfaces()).length === 0)
      return false;
    const declared = definition.options ?? {};
    const asked = missing.keys.flatMap((key) => {
      const option = declared[key];
      return option === undefined ? [] : [[key, option]];
    });
    if (!await installer.options(asked, saveOption))
      return false;
    const prefix = `${plugin.name}.`;
    const rows = await claude().config.list();
    pluginOptions = { ...pluginOptions, ...Object.fromEntries(rows.filter((row) => row.key.startsWith(prefix)).map((row) => [row.key.slice(prefix.length), row.value])) };
    return true;
  };
  const isStepDone = async (active, step) => {
    try {
      return await step.isDone(active);
    } catch (error) {
      toastFailure({ id: `step:${step.title}`, message: `The ${step.title} step's isDone failed`, error });
      return;
    }
  };
  const pendingSteps = async (active) => {
    const pending = [];
    for (const step of definition.installer ?? [])
      if (await isStepDone(active, step) !== true)
        pending.push(step.title);
    return pending;
  };
  const runSteps = async (active) => {
    const steps = asksPerson ? definition.installer ?? [] : [];
    try {
      for (const [index, step] of steps.entries()) {
        const isDone = await isStepDone(active, step);
        if (isDone === undefined)
          break;
        if (isDone)
          continue;
        const isAnswered = (await claude().session.surfaces()).length > 0 && await installer.step(active, step, index + 1, steps.length);
        if (!isAnswered) {
          runtime?.toaster.toast.warning(steps.length - index === 1 ? "Needs one more step" : `Needs ${steps.length - index} more steps`, {
            id: "cmod:steps",
            description: `Starting with ${step.title}.`,
            duration: Infinity,
            action: { label: "Finish", onClick: () => runSteps(active) }
          });
          break;
        }
      }
    } finally {
      await installer.close();
    }
  };
  const activate = async () => {
    if (runtime === undefined || plugin === undefined)
      return;
    const activeRouter = createRouter();
    startingRouter = activeRouter;
    const active = await createMod(definition, { ...runtime, router: activeRouter, dataFolder: dataFolder(plugin.store, plugin.name), store: plugin.store, permissionRoutes, options: pluginOptions, nextDraw, installer, serveCmodPlugin, isInstalledCopy }).catch(async (error) => {
      if (error instanceof MissingOptions && await askOptions(error))
        return;
      await installer.close();
      fail(messageOf(error), error instanceof MissingOptions ? `Retry asks for ${error.keys.length === 1 ? "it" : "them"}.` : undefined, begin, error);
      throw error;
    }).finally(() => {
      startingRouter = undefined;
    });
    if (active === undefined)
      return activate();
    const { added } = active;
    mod = active.mod;
    imports = active.imports;
    raise = active.raise;
    settingsLoaded = active.settingsLoaded;
    router = activeRouter;
    phase = "active";
    stopWatchingRecord();
    const held = [...heldListens.values()];
    heldListens.clear();
    for (const call of held) {
      const failed = (error) => void toastFailure({ id: `listens:${String(call.caller)}`, message: `${String(call.caller)} hears nothing from this session`, error });
      activeRouter.dispatch("cmod.call", call, async () => ({ deny: noMethod(definition.name, call.method) })).then((answer) => ("deny" in answer) ? failed(new Error(answer.deny)) : undefined, failed);
    }
    runtime.claude.ui.invalidate("ui.render");
    runSteps(active.mod).catch((error) => toastFailure({ id: "cmod:steps", message: "Its installer stopped", error, isCritical: true }));
    const missed = missedSessionStart;
    missedSessionStart = undefined;
    if (missed !== undefined)
      replaySessionStart(missed);
    announce(runtime, plugin, added).catch((error) => toastFailure({ id: installId, message: "Could not say what it installed", error }));
  };
  const announce = async ({ claude: engine, toaster }, installed, added) => {
    if (await engine.store.get(announcedKey) !== undefined)
      return toaster.toast.dismiss(installId);
    await engine.store.set(announcedKey, { version: installed.version ?? "" });
    const { message, ...options } = await announcementOf(engine, installed, added, openSettings);
    toaster.toast.success(message, { id: installId, duration: announcementMs, ...options });
  };
  const replaySessionStart = async (e) => {
    hasHeardSessionStart = true;
    const answer = await router.dispatch("classic.SessionStart", e, async () => ({})).catch((error) => {
      toastFailure({ id: "classic.SessionStart", message: "The SessionStart hook failed", error });
      return {};
    });
    const { additionalContext, ...unread } = answer;
    for (const text of additionalContext ?? []) {
      const added = await claude().session.append({ message: { type: "user", content: [{ type: "text", text }] } });
      if (added.deny !== undefined)
        claude().ui.warn("session-start:note", `${definition.name}: Claude Code refused its SessionStart note: ${added.deny}`);
    }
    if (Object.keys(unread).length > 0) {
      claude().ui.warn("session-start:late", `${definition.name} started after Claude Code's SessionStart, so Claude Code did not read ${Object.keys(unread).join(", ")} from its SessionStart hooks.`);
    }
  };
  const install = async (isQuiet = false) => {
    if (plugin === undefined)
      return;
    phase = "installing";
    if (plugin.name === cmodPluginName) {
      download(plugin.root);
      return finish();
    }
    const found = await newestCmodVersion(claude());
    if (!fits(found))
      return waitForcmod(found);
    if (!isQuiet)
      installing();
    let outcome;
    let retries;
    const { code, lastError } = await readLines(claude().process.spawn({ argv: ["cmod", "setup", plugin.root, "--events"], env: { CLAUDE_CODE_SESSION_ID: await claude().session.id() } }), (text) => {
      const event = parseEvent(text);
      if (event.type === "progress" && !isQuiet)
        installing(progressOf(event));
      if (event.type === "retries")
        retries = event.when;
      if (event.type === "done" || event.type === "failed")
        outcome = event;
    });
    if (outcome?.type === "done") {
      stopRetrying();
      return finish();
    }
    return failInstall(outcome?.type === "failed" ? outcome.message : `cmod setup ${formatExit(code, lastError)}`, retries);
  };
  const fits = (found) => found !== undefined && isAtLeast(found, oldestCmodVersion);
  const waitForcmod = (found) => {
    phase = "waiting";
    installing("Waiting for cmod");
    let latest = found;
    let check;
    const stop = () => {
      timer.cancel();
      longWait.cancel();
    };
    const poll = (ms) => claude().clock.every(ms, () => {
      check ??= newestCmodVersion(claude()).then((version) => {
        check = undefined;
        latest = version;
        if (!fits(version))
          return;
        stop();
        return install();
      }).catch((error) => {
        stop();
        report(error);
      });
    });
    let timer = poll(cmodCheckMs);
    const longWait = claude().clock.after(cmodWaitMs, () => {
      timer.cancel();
      timer = poll(cmodSlowCheckMs);
      if (latest === undefined)
        return installing("Still waiting for cmod to download cmod. See cmod's own line.");
      const found = latest;
      const tried = `${found} to ${oldestCmodVersion}`;
      return claude().store.get(cmodUpdatedKey).then(async (updated) => {
        if (updated === tried) {
          stop();
          return fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and the newest cmod is ${found}.`, undefined, updateAgain);
        }
        await claude().store.set(cmodUpdatedKey, tried);
        installing(`${definition.name} needs cmod ${oldestCmodVersion} or later, and this computer has cmod ${found}, so cmod is updating itself.`);
        const { code, lastError } = await readLines(claude().process.spawn({ argv: ["cmod", "update", "cmod"] }), () => {
          return;
        });
        if (code === 0)
          return;
        stop();
        fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and updating cmod ${found} ${formatExit(code, lastError)}`, undefined, updateAgain);
      }).catch(report);
    });
  };
  const download = (root) => {
    const downloading = (description) => runtime?.toaster.toast.loading("Downloading the cmod program", { id: downloadId, ...description === undefined ? {} : { description } });
    downloading();
    const downloaded = readLines(claude().process.spawn({ argv: ["sh", "-c", "./setup/bootstrap.sh"], cwd: root }), (text) => {
      const event = parseEvent(text);
      if (event.type === "progress")
        downloading(progressOf(event));
    }).then(({ code, lastError }) => {
      if (code !== 0)
        throw new Error(`bootstrap ${formatExit(code, lastError)}`);
    });
    programs?.waitFor(downloaded);
    downloaded.then(() => runtime?.toaster.toast.dismiss(downloadId), (error) => toastFailure({ id: downloadId, message: messageOf(error), retry: async () => download(root), isCritical: true }));
  };
  const begin = async () => {
    if (readStarted === undefined)
      return;
    const started = await readStarted(claude());
    plugin = started;
    recordMs = await stampOf(recordPath(started.store, started.name));
    if (started.isInstalled) {
      shouldRecord = started.shouldRecord;
      if (shouldRecord)
        record();
      activation = undefined;
      return activate();
    }
    if (started.version === undefined)
      return fail("no version to install", 'Its author adds "version" to .claude-plugin/plugin.json.');
    install().catch(report);
  };
  const report = (error) => {
    failure = error;
    if (phase !== "failed")
      fail(messageOf(error), undefined, begin, error);
  };
  const stampOf = async (path) => {
    const stat = await claude().fs.stat(path).catch(ifMissing(undefined));
    return stat?.kind === "file" ? stat.mtimeMs : 0;
  };
  let recordMs = 0;
  let readStarted;
  const isNewlyInstalled = async () => {
    if (plugin === undefined || readStarted === undefined)
      return false;
    const modifiedMs = await stampOf(recordPath(plugin.store, plugin.name));
    if (modifiedMs === recordMs)
      return false;
    recordMs = modifiedMs;
    const current = await readStarted(claude());
    if (!current.isInstalled)
      return false;
    plugin = current;
    return true;
  };
  const recover = async () => {
    if (phase !== "failed" || !await isNewlyInstalled())
      return false;
    failure = undefined;
    activation = undefined;
    await finish();
    return true;
  };
  let recordCheck;
  let checking;
  let startingSession;
  const watchRecord = () => {
    recordCheck ??= claude().clock.every(recordCheckMs, () => {
      checking ??= recover().then(() => {
        return;
      }).catch((error) => claude().ui.warn("record:watch", `${definition.name} could not read whether another cmod installed it: ${messageOf(error)}`)).finally(() => {
        checking = undefined;
      });
    });
  };
  const stopWatchingRecord = () => {
    recordCheck?.cancel();
    recordCheck = undefined;
  };
  const whenActive = async () => {
    if (phase === "ready")
      activation ??= activate().catch(report);
    if (activation !== undefined && phase !== "active")
      await activation;
  };
  const held = (work, signal) => runtime === undefined ? work.then(() => false) : new Promise((resolve) => {
    const limit = claude().clock.after(startHoldMs, () => resolve(true));
    if (signal?.aborted === true)
      resolve(false);
    signal?.addEventListener("abort", () => resolve(false), { once: true });
    work.then(() => {
      limit.cancel();
      resolve(false);
    });
  });
  const holdUntilStarted = (signal) => held(startSettled.then(whenActive), signal);
  const holdUntilInstalled = (signal) => held(startSettled.then(whenInstalled).then(whenActive), signal);
  const holdUntilActive = (signal) => {
    const activating = whenActive();
    return activation !== undefined && phase !== "active" ? held(activating, signal) : activating.then(() => false);
  };
  const routed = async (event, e, next, signal) => {
    if (imports !== undefined)
      bind(imports);
    const asked = e;
    if (event === "cmod.call" && asked.to === definition.name && asked.caller === cmodPluginName) {
      if (asked.method === partMethods.shown)
        installer.hear(asked.input);
      const answered = installer.answer(asked.method, asked.input);
      if (answered !== undefined)
        return await answered.catch((error) => ({ deny: `${definition.name}: ${messageOf(error)}` }));
      if (asked.method === partMethods.shown && phase !== "active")
        return { value: null };
    }
    if (event === "classic.SessionStart") {
      missedSessionStart = undefined;
      hasHeardSessionStart = true;
    }
    if (event === "classic.SessionStart" && runtime === undefined) {
      missedSessionStart = e;
      return next(e);
    }
    if (shouldRecord && event === "classic.UserPromptSubmit")
      record();
    if (event === "classic.UserPromptSubmit" || event === "classic.SessionStart")
      await recover().catch((error) => claude().ui.warn("recover", `${definition.name} stays stopped: ${messageOf(error)}`));
    const tool = e.tool;
    const isCallToThisMod = event === "cmod.call" && e.to === definition.name || event === "tool.call" && typeof tool === "string" && tool.startsWith(`mcp__${definition.name}__`);
    if (event === "cmod.call" && !isCallToThisMod)
      return next(e);
    const isListen = isCallToThisMod && event === "cmod.call" && listenMethods.includes(asked.method);
    if (isListen && phase !== "active") {
      heldListens.set(`${asked.caller}
${asked.method}
${String(asked.input.session)}`, asked);
      startSettled.then(whenInstalled).then(whenActive);
      return { value: null };
    }
    const waitsForInstall = isCallToThisMod && !(event === "cmod.call" && answeredAtOnce.includes(asked.method));
    const isLate = await (waitsForInstall ? holdUntilInstalled(signal) : event === "classic.SessionStart" || event === "session.append" || isCallToThisMod ? holdUntilStarted(signal) : holdUntilActive(signal));
    if (event === "classic.SessionStart" && phase !== "active") {
      missedSessionStart = e;
      return next(e);
    }
    if (isCallToThisMod && phase !== "active")
      return { deny: phase === "failed" ? notSetUp() : stillInstalling(definition.name) };
    if (isLate && phase !== "active")
      return (startingRouter ?? router).dispatchFailure(event, e, new Error(`it was still starting after ${startHoldMs / 1000} s`), next, false);
    const call = e;
    if (event === "cmod.call" && call.to === definition.name && mod !== undefined) {
      if (call.method === pendingStepsMethod)
        return { value: await pendingSteps(mod) };
      if (call.method === finishStepsMethod) {
        const active = mod;
        const opened = await installer.collect(() => Promise.race([runSteps(active).catch((error) => void toastFailure({ id: "cmod:steps", message: "Could not finish the setup", error, isCritical: true })), installer.shown()]));
        return { value: opened };
      }
    }
    if (event === "classic.UserPromptSubmit" && phase === "active" && !hasHeardSessionStart) {
      const { session_id, transcript_path, cwd } = e;
      if (session_id === await claude().session.id())
        await replaySessionStart({ session_id, transcript_path, cwd, hook_event_name: "SessionStart", source: "resume" });
    }
    const answer = router.dispatch(event, e, next, signal);
    const render = e;
    if (event !== "ui.render" || render.component !== "AbovePrompt" || runtime === undefined)
      return answer;
    return runtime.toaster.draw(await answer, runtime.claude.ui.resolve(render), render.props, render.requestId);
  };
  return {
    get phase() {
      return phase;
    },
    get mod() {
      return mod;
    },
    get failure() {
      return failure;
    },
    get toasts() {
      return runtime?.toaster.shown ?? [];
    },
    async raise(method, payload) {
      if (raise === undefined || imports === undefined)
        throw new Error(`${definition.name} has not started, so ${method} has no listener yet.`);
      bind(imports);
      return raise(method, payload, unaborted);
    },
    async settingsLoaded() {
      await settingsLoaded?.();
    },
    async start(claudeCalls, read) {
      if (runtime !== undefined)
        return;
      const open = (href, press) => void openLink(claudeCalls, href, press.surface).then((done) => done === "copied" && runtime?.toaster.toast.success("Copied the link", { description: "Paste it in your browser." }), (error) => toastFailure({ id: "open-link", message: "Could not open the link", error, isCritical: true }));
      const drawnFacts = followDrawnIn(claudeCalls, definition.name);
      const naming = {
        ...claudeCalls,
        ui: {
          ...claudeCalls.ui,
          warn: (id, text) => runtime === undefined ? claudeCalls.ui.warn(id, text) : runtime.toaster.warn(id, text),
          resolve: (e) => {
            drawnFacts.drawn();
            return forClaudeCode(claudeCalls.ui.resolve(e), e.surface, open, drawnFacts.facts());
          }
        },
        session: { ...claudeCalls.session, id: async () => startingSession ?? claudeCalls.session.id() }
      };
      programs = locatingPrograms(naming);
      const callingCmod = {
        ...naming,
        cmod: {
          async call(input) {
            if (input.to === definition.name)
              await holdUntilStarted();
            return answeringOwnCalls(claudeCalls, router).cmod.call(input);
          }
        }
      };
      runtime = { claude: programs.claude, toaster: createToaster(callingCmod, definition.name, () => plugin?.version) };
      readStarted = read;
      try {
        drawCount = await claudeCalls.clock.now() * drawsPerMs;
        await Promise.all([drawnFacts.read(), programs.refresh().then(() => begin().catch(report))]);
      } finally {
        settleStart();
      }
    },
    async route(event, e, next, signal) {
      if (event !== "classic.SessionStart")
        return settledAfterAbort(routed(event, e, next, signal), signal);
      const started = e.session_id;
      startingSession = started;
      try {
        return await settledAfterAbort(routed(event, e, next, signal), signal);
      } finally {
        if (startingSession === started)
          startingSession = undefined;
      }
    },
    async caught(event, e, next, { error: { kind, message }, called }) {
      const call = e;
      const isAsk = event === "cmod.call" && call.to === definition.name && beforeAskOf(call) !== undefined;
      const reasons = { timeout: overranHook, throw: message ?? "it threw" };
      const reason = reasons[kind];
      if (reason === undefined)
        return isAsk ? { value: null } : next(e);
      const error = new Error(reason);
      const failedBeneath = called && kind === "throw" ? await next(e).then(() => {
        return;
      }, messageOf) : undefined;
      if (failedBeneath === undefined || failedBeneath !== message)
        toastFailure({ id: `stopped:${event}`, message: `Claude Code stopped its ${event.replace(/^classic\./, "")} hook`, error });
      return (startingRouter ?? router).dispatchFailure(event, e, error, next, called);
    }
  };
}
async function createMod(definition, runtime) {
  const { router, toaster } = runtime;
  const report = (failure) => void toaster.fail(failure);
  const claude = answeringOwnCalls(withBareRefusals(runtime.claude), router);
  const added = [];
  const announce = (feature) => {
    added.push(feature);
  };
  const [session, root, startCwd, home, configHome, cacheHome] = await Promise.all([claude.session.id().then(SessionId.parse), claude.session.root(), claude.session.cwd(), claude.env.home(), claude.env.configHome(), claude.env.cacheHome()]);
  const configRoot = configHome ?? (home === undefined ? undefined : `${home}/.claude`);
  const places = { home, configRoot, projectRoot: () => modState.root };
  let cwd = startCwd;
  let loadedCwd = startCwd;
  let staleCwd;
  let forkedFrom;
  let parentAsked;
  let hasEarlierPrompts = true;
  let agentType;
  let parts;
  const borrowed = (styler, cached, input, scope) => {
    const name = `The markdown style of ${styler}`;
    parts?.fill(styler, cached, input, name)?.then(() => claude.ui.invalidate("ui.render"));
    return parts?.element(styler, cached, `${styler}/markdown:${scope}:`, name, `markdown:${styler}`) ?? undefined;
  };
  const provided = createProviders({
    name: definition.name,
    call: (to, method, input) => new Promise((resolve) => claude.clock.after(0, () => resolve(claude.cmod.call({ to, method, input })))),
    changed: () => area.relisted(),
    after: (ms, run) => claude.clock.after(ms, run),
    report: (error) => report({ id: "interfaces", message: "A provider listener failed", error })
  });
  const area = createUi({ name: definition.name, claude, router, report, announce, mod: () => mod, borrowed, nextDraw: runtime.nextDraw, provided: () => provided.provided() });
  const files = createModFiles({ name: definition.name, served: () => provided.serveProvider(filesInterface), places, report });
  const askParent = async () => {
    if (definition.name === cmodPluginName)
      return;
    try {
      const parent = await claude.cmod.call({ to: cmodPluginName, method: "forkParent", input: null });
      return SessionId.is(parent) ? parent : undefined;
    } catch (error) {
      claude.ui.warn("fork:values", `${definition.name} starts without the session values of the conversation it was forked from: ${messageOf(error)}`);
      return;
    }
  };
  const forkParent = () => parentAsked ??= askParent().then((parent) => {
    forkedFrom = parent;
    return parent;
  });
  const stateChanged = () => {
    area.changed();
    runtime.installer.changed();
  };
  const modState = createState({ name: definition.name, initial: definition.state ?? {}, session, root, claude, report, changed: stateChanged, forkParent });
  const modOptions = createOptions({ name: definition.name, declared: definition.options ?? {}, fromClaude: runtime.options, claude, report, changed: modState.changed });
  const hookOn = (hook, listener, failed) => router.add(`classic.${hook}`, classicHook(hook, listener, report), failed === undefined ? undefined : classicFailure(failed));
  const expand = (path) => homePrefix.test(path) ? resolvedPath(path, places) : path;
  const settingsFile = (source) => ({
    read: () => claude.settings.read({ source }),
    async update(values) {
      await claude.cmod.call({ to: cmodPluginName, method: "updateSettings", input: { mod: definition.name, source, project: modState.root, values } });
    }
  });
  const client = createSessionsClient({
    name: definition.name,
    claude,
    report: (id, message, error) => report({ id, message, error }),
    hearChanges: (session, provider, heard) => provided.serveProvider(sessionsInterface, provider).onChange({ session }, heard),
    hookOn: (hook, listener, failed) => hookOn(hook, listener, failed),
    routeOn: (event, hook, failed) => router.add(event, hook, failed),
    permissionRoutes: runtime.permissionRoutes
  });
  let followed;
  const watches = createWatches(claude, report);
  const listing = createListing({
    claude,
    files,
    places,
    watches,
    run: (listener) => {
      bind(imports);
      return listener();
    },
    report
  });
  router.add("tool.list", (e, next) => {
    listing.changed();
    return next(e);
  });
  const followFolders = (project, folder) => {
    if (followed === undefined)
      return;
    followed = { ...followed, project, cwd: folder };
    client.follow(followed);
  };
  let device;
  const settingsChangeOf = ({ source, file_path }) => ({ source: source.replace("_settings", ""), ...file_path === undefined ? {} : { path: file_path } });
  const matchedListener = (matcherOrListener, maybeListener) => (change) => (maybeListener === undefined || matches(change, matcherOrListener)) && (maybeListener ?? matcherOrListener)(change);
  const settingsListeners = new Set;
  const loadingSettings = [];
  const settingsLoaded = async () => {
    if (loadingSettings.length === 0)
      return;
    bind(imports);
    await Promise.all(loadingSettings.splice(0).flatMap((change) => [...settingsListeners].map(async (listener) => {
      try {
        await listener(change);
      } catch (error) {
        report({ id: "settings:onChange", message: "The settings.onChange listener failed", error });
      }
    })));
  };
  router.add("classic.ConfigChange", async (e, next) => {
    const below = await next(e);
    if (below.block === undefined && settingsListeners.size > 0) {
      loadingSettings.push(settingsChangeOf(e));
      claude.clock.after(settingsLoadMs, () => void settingsLoaded());
    }
    return below;
  });
  const imports = {
    sessions: client.sessions,
    commands: {
      list: async () => (await claude.command.list()).map(({ name, description, source, plugin }) => ({ name, description, source, ...plugin === undefined ? {} : { plugin } })),
      run: async (command, args) => {
        const { text, context } = await claude.command.run({ command, ...args === undefined ? {} : { args } });
        return { ...text === undefined ? {} : { text }, ...context === undefined || context.length === 0 ? {} : { note: context.join(`
`) } };
      },
      beforeRun: (...args) => client.listen("beforeRun", args),
      onRun: (...args) => client.listen("onRun", args)
    },
    tools: listing.tools,
    agents: listing.agents,
    skills: listing.skills,
    config: {
      list: async () => (await claude.config.list()).map(({ key, label, description, kind, value, options, provider, isLocked }) => ({
        key,
        label,
        kind,
        value,
        isLocked,
        ...description === undefined ? {} : { description },
        ...options === undefined ? {} : { options },
        ...provider.plugin === "engine" ? {} : { plugin: provider.plugin }
      }))
    },
    settings: {
      user: settingsFile("user"),
      project: settingsFile("project"),
      local: settingsFile("local"),
      beforeChange: (matcherOrListener, maybeListener) => {
        const listener = matchedListener(matcherOrListener, maybeListener);
        return hookOn("ConfigChange", async (input) => {
          const refuse = (await listener(settingsChangeOf(input)))?.refuse;
          return typeof refuse === "string" ? { block: refuse } : undefined;
        });
      },
      onChange: (matcherOrListener, maybeListener) => {
        const listener = matchedListener(matcherOrListener, maybeListener);
        settingsListeners.add(listener);
        return { remove: () => void settingsListeners.delete(listener) };
      }
    },
    model: { complete: (completion, options) => claude.model.complete(completion, options) },
    fs: {
      read: (path) => claude.fs.read(expand(path)),
      write: (path, text) => claude.fs.write(expand(path), text),
      exists: (path) => claude.fs.exists(expand(path)),
      find: (glob) => files.find(glob),
      list: async (path) => (await claude.fs.list(path === undefined ? undefined : expand(path))).map(({ name, kind, size, mtimeMs, isLink }) => ({ name, isFile: kind === "file", isFolder: kind === "dir", isLink, size, modifiedAt: mtimeMs })),
      async stat(path, options) {
        const { kind, size, mtimeMs, isLink, realPath } = await claude.fs.stat(expand(path), options);
        return { isFile: kind === "file", isFolder: kind === "dir", isLink, size, modifiedAt: mtimeMs, ...realPath === undefined ? {} : { realPath } };
      },
      onChange: ({ path }, listener) => watches.add([path].flat().map((each) => resolvedPath(each, places)), (change) => {
        bind(imports);
        return listener(change);
      })
    },
    metadata: {
      read: (path) => files.read(path),
      update: (path, change) => files.update(path, change)
    },
    process: {
      run: (argv, init) => claude.process.run(argv, init),
      spawn: (argv, init) => claude.process.spawn({ ...init, argv })
    },
    http: { fetch: (url, init) => claude.http.fetch(url, init) },
    device: {
      read: () => device ??= claude.device.read().catch((error) => {
        device = undefined;
        throw error;
      })
    },
    clipboard: {
      async write(text) {
        await toaster.copy(text);
      }
    },
    board: createModBoard({ served: () => provided.serveProvider(boardInterface), session: () => claude.session.id() }),
    mods: {
      isLoaded: async (name) => await claude.cmod.call({ to: cmodPluginName, method: loadedMethod, input: { name } }) === true
    },
    provide: (name, methods) => provided.provide(name, methods),
    providers: (name) => provided.providers(name)
  };
  const timer = (ms, subject, repeats, listener) => {
    let isFiring = false;
    let isRunning = true;
    let firedAt = 0;
    let isStallTold = false;
    const tellStall = async () => {
      const ranMs = await claude.clock.now() - firedAt;
      if (isStallTold || ranMs < Math.max(checked * stallTicks, stallMs))
        return;
      isStallTold = true;
      claude.ui.warn(`${subject}:${ms}:stalled`, `${definition.name}: one run of its ${subject} ${ms} ms timer has gone on for ${Math.round(ranMs / 1000)} s, so the timer skipped every tick since. Give what the listener awaits a deadline.`);
    };
    const fire = () => {
      if (!repeats)
        isRunning = false;
      if (isFiring) {
        tellStall();
        return;
      }
      isFiring = true;
      isStallTold = false;
      Promise.resolve().then(async () => {
        firedAt = await claude.clock.now();
        bind(imports);
        return listener();
      }).catch((error) => report({ id: `${subject}:${ms}`, message: `The ${subject} ${ms} ms timer failed`, error })).finally(() => {
        isFiring = false;
      });
    };
    const checked = checkedMs(definition.name, `mod.${subject}`, ms);
    const started = repeats ? claude.clock.every(checked, fire) : claude.clock.after(checked, fire);
    return {
      get isRunning() {
        return isRunning;
      },
      stop() {
        isRunning = false;
        started.cancel();
      }
    };
  };
  const hotkeys = await createHotkeys({ name: definition.name, declared: definition.hotkeys ?? {}, configRoot, claude, router, answerInput: area.answerInput, report });
  const secret = async (action, key, value) => {
    const { exitCode, stdout, stderr } = await claude.process.run(["cmod", "secrets", action, definition.name, key], value === undefined ? undefined : { stdin: value });
    if (exitCode !== 0)
      throw new Error(`${definition.name}: mod.secrets.${action}: ${cmodError(stderr, "secrets") || `cmod secrets ${formatExit(exitCode, "")}.`}`);
    return stdout;
  };
  const mod = {
    name: definition.name,
    folder: claude.plugin.root,
    dataFolder: runtime.dataFolder,
    cacheFolder: cacheFolder({ HOME: home, XDG_CACHE_HOME: cacheHome }, claude.plugin.name),
    secrets: {
      get: async (key) => await secret("get", key) || undefined,
      store: async (key, value) => void await secret("store", key, value),
      delete: async (key) => void await secret("delete", key)
    },
    state: modState.state,
    get options() {
      return modOptions.values;
    },
    hotkeys,
    every: (ms, listener) => timer(ms, "every", true, listener),
    after: (ms, listener) => timer(ms, "after", false, listener),
    use: (job) => job({ mod, announce, reserveName }),
    log: (text, options) => {
      if (options?.level === "error")
        report({ id: `log:${text}`, message: text });
      else if (options?.level === "warning")
        claude.ui.warn(`log:${text}`, `${definition.name}: ${text}`);
      else
        claude.ui.log(`${definition.name}: ${text}`, { to: options?.to ?? "debug" });
    },
    panes: area.panes,
    views: area.views,
    pages: area.pages,
    settings: area.settings,
    widgets: area.widgets,
    styles: area.styles,
    toast: toaster.toast,
    ask: (question, options) => claude.ui.ask(question, options),
    dependencies: dependencyCalls(claude, (call, task) => beforeDeadline(claude.clock, callDeadline, call, () => task))
  };
  bind(imports);
  const followSession = async (isAfterCd = false) => {
    try {
      const [nextRoot, reportedCwd] = await Promise.all([claude.session.root(), claude.session.cwd()]);
      const oldCwd = cwd;
      const hasMovedRoot = nextRoot !== modState.root;
      if (isAfterCd && hasMovedRoot && relativePath(nextRoot, reportedCwd) === undefined)
        staleCwd = reportedCwd;
      if (reportedCwd !== staleCwd)
        staleCwd = undefined;
      const nextCwd = staleCwd === undefined ? reportedCwd : nextRoot;
      if (!hasMovedRoot && nextCwd === oldCwd)
        return;
      cwd = nextCwd;
      followFolders(nextRoot, nextCwd);
      await modState.moveTo(nextRoot).catch((error) => {
        if (cwd === nextCwd)
          cwd = loadedCwd;
        followFolders(modState.root, cwd);
        throw error;
      });
      if (hasMovedRoot)
        await modOptions.load(nextRoot);
      loadedCwd = nextCwd;
      if (!hasMovedRoot)
        area.changed();
      if (nextCwd === oldCwd)
        return;
      const moved = { session_id: await claude.session.id(), cwd: nextCwd, hook_event_name: "CwdChanged", old_cwd: oldCwd, new_cwd: nextCwd };
      await router.dispatch("classic.CwdChanged", moved, async () => ({}));
    } catch (error) {
      report({ id: "cmod:follow", message: `Keeps the state of ${modState.root} until the next prompt or folder move`, error });
    }
  };
  const isHeadlessIn = async (id) => followed?.id === id ? followed.isHeadless : !await claude.session.isInteractive();
  const followCurrent = async (id, title) => {
    const [model, usage, isHeadless] = await Promise.all([claude.session.model(), claude.session.usage(), isHeadlessIn(id)]);
    followed = { id, title: title ?? "", project: modState.root, cwd, model, harness: claudeCodeHarness, isHeadless, metadata: {}, startedAt: new Date(usage.startedAt).toISOString(), ...forkedFrom === undefined ? {} : { forkedFrom }, ...agentType === undefined ? {} : { agentType } };
    client.follow(followed);
  };
  router.add("classic.SessionStart", async (e, next) => {
    agentType = e.agent_id === undefined ? e.agent_type ?? agentType : agentType;
    const previous = followed?.id;
    if (e.source === "fork" && previous !== undefined && previous !== e.session_id)
      forkedFrom = SessionId.parse(previous);
    else if (e.session_id !== previous) {
      forkedFrom = undefined;
      parentAsked = undefined;
    }
    hasEarlierPrompts = e.source !== "startup" && e.source !== "clear";
    await followCurrent(SessionId.parse(e.session_id), e.session_title).catch((error) => report({ id: "cmod:current", message: "Kept the details of the session from before", error }));
    await modState.switchSession(e.session_id, e.source, e.transcript_path).catch((error) => {
      report({ id: "cmod:session", message: `Kept its session values from before the ${e.source}`, error });
    });
    return next(e);
  });
  router.add("classic.UserPromptSubmit", async (e, next) => {
    staleCwd = undefined;
    await followSession();
    if (e.session_id !== await claude.session.id())
      return next(e);
    const isPerson = e.source === undefined || e.source === "user" || e.source === "sdk";
    await followCurrent(SessionId.parse(e.session_id), e.session_title || (isPerson && !hasEarlierPrompts && client.sessions.current.title === "" ? firstLine(e.prompt) : undefined)).catch((error) => report({ id: "cmod:current", message: "Kept the details of the session from before", error }));
    return next(e);
  });
  for (const event of ["classic.PostToolUse", "classic.PostToolUseFailure"]) {
    router.add(event, async (e, next) => {
      if (shellTools.includes(e.tool_name))
        await followSession();
      return next(e);
    });
  }
  router.add("command.run", async (e, next) => {
    const answer = await next(e);
    if (e.command === "cd") {
      await followSession(true);
      conversations?.moved();
    }
    return answer;
  });
  router.add("skill.prompt", userSkillHook(claude));
  router.add("ui.press", (e, next) => area.asked(() => next(e)));
  let api = {};
  let servedParts;
  const reportPart = (id, message, error) => report({ id, message, error });
  const tellRefusedPress = (to, error) => {
    if (messageOf(error).includes(stalePress))
      toaster.toast.warning(`The ${to} button was from an older drawing, so nothing ran`, { id: `press:${to}`, description: "Press the button it shows now." });
    else
      report({ id: `press:${to}`, message: `${to} did not take the press`, error, isCritical: true });
  };
  const pressElsewhere = (to, input) => void claude.cmod.call({ to, method: partMethods.press, input }).catch((error) => {
    parts?.forget(to);
    claude.ui.invalidate("ui.render");
    tellRefusedPress(to, error);
  });
  parts = drawnParts({ claude, report: reportPart, press: (to, input) => servedParts === undefined ? pressElsewhere(to, input) : servedParts.press(to, input) });
  const served = runtime.serveCmodPlugin?.({ claude, router, store: runtime.store, project: () => modState.root, report: reportPart, clear: (id) => toaster.toast.dismiss(id), tellRefusedPress, parts, markdownIn: area.markdownIn, tellStylers: area.restyled });
  const conversations = served?.conversations;
  const widgets = served?.widgets;
  servedParts = served?.parts;
  const tellColor = (to, told) => {
    if (told.session === "" || to === cmodPluginName)
      return;
    claude.clock.after(0, () => void claude.cmod.call({ to, method: conversationMethods.sessionColor, input: told }).catch((error) => {
      if (!isStillInstalling(to, error) && !isNoMethod(to, conversationMethods.sessionColor, error))
        claude.ui.warn("color:tell", `cmod: ${to} did not hear the session's color: ${messageOf(error)}`);
    }));
  };
  conversations?.onColor((told) => {
    client.recolor(told);
    for (const { mod: to } of servedParts?.declared() ?? [])
      tellColor(to, told);
  });
  const tellMetadata = (to, told) => {
    if (told === undefined || to === cmodPluginName)
      return;
    claude.clock.after(0, () => void claude.cmod.call({ to, method: conversationMethods.sessionMetadata, input: told }).catch((error) => {
      if (!isStillInstalling(to, error) && !isNoMethod(to, conversationMethods.sessionMetadata, error))
        claude.ui.warn("metadata:tell", `cmod: ${to} did not hear the session's metadata: ${messageOf(error)}`);
    }));
  };
  conversations?.onMetadata((told) => {
    client.redescribe(told);
    for (const { mod: to } of servedParts?.declared() ?? [])
      tellMetadata(to, told);
  });
  const replyToAsk = async (ask, replyTo) => {
    await new Promise((resolve) => claude.clock.after(0, resolve));
    const reply = await client.answerBefore(ask.session, ask.event, ask.change, new AbortController().signal, ask.process).then((value) => ({ replyTo, value: value ?? null }), (error) => {
      const refusal = client.failedBefore(ask.session, ask.event, ask.change, error instanceof Error ? error : new Error(messageOf(error)));
      return refusal === undefined ? { replyTo, error: messageOf(error) } : { replyTo, value: refusal };
    });
    await claude.cmod.call({ to: cmodPluginName, method: conversationMethods.reply, input: reply }).catch((error) => report({ id: "cmod:reply", message: "Could not send the cmod plugin the answer of a listener", error }));
  };
  router.add("cmod.call", async (e, next) => {
    if (e.to !== definition.name)
      return next(e);
    const call = e;
    if (e.method === conversationMethods.changed && call.caller === cmodPluginName) {
      const { session: changedSession, change } = e.input;
      client.changed(changedSession, change, next.signal);
      return { value: null };
    }
    if (e.method === conversationMethods.sessionColor && call.caller === cmodPluginName) {
      client.recolor(e.input);
      return { value: null };
    }
    if (e.method === conversationMethods.sessionMetadata && call.caller === cmodPluginName) {
      client.redescribe(e.input);
      return { value: null };
    }
    const forProvider = call.caller === undefined ? undefined : provided.answer(e.method, e.input ?? {}, call.caller, next.signal);
    if (forProvider !== undefined)
      return { value: await forProvider };
    const ask = beforeAskOf(call);
    if (ask?.replyTo !== undefined) {
      replyToAsk(ask, ask.replyTo);
      return { value: { isReplying: true } };
    }
    if (ask !== undefined)
      return { value: await client.answerBefore(ask.session, ask.event, ask.change, next.signal, ask.process) ?? null };
    if (e.method === partMethods.changed && call.caller !== undefined && servedParts !== undefined) {
      const update = e.input;
      if (update.parts !== undefined && conversations !== undefined) {
        tellColor(call.caller, conversations.color());
        tellMetadata(call.caller, conversations.metadata());
      }
      return { value: { isHeld: servedParts.update(call.caller, update), stylers: servedParts.stylers() } };
    }
    if (call.caller !== undefined) {
      const turn = e.method === partMethods.draw ? e.input.turn : undefined;
      const answered = area.answer(e.method, turn === undefined ? e.input : { ...e.input, turn: client.turn(turn) }, call.caller);
      if (answered !== undefined)
        return answered.catch((error) => ({ deny: `${definition.name}: ${messageOf(error)}` }));
    }
    const served = await conversations?.answer(call);
    return served ?? answerCall(definition.name, api, e);
  }, (e, error) => {
    if (e.to !== definition.name)
      return;
    const ask = beforeAskOf(e);
    return ask === undefined ? { deny: `${definition.name}: ${error.message}` } : { value: client.failedBefore(ask.session, ask.event, ask.change, error) ?? null };
  });
  const agents = toolCalls(claude, router);
  keepEngine(mod, {
    claude,
    router,
    toolCalls: agents,
    report,
    hasPermissionCheck: () => runtime.permissionRoutes() !== undefined,
    answerInput: area.answerInput,
    spawnCmod: (args, env) => spawnCmod(claude, args, session, env),
    isInstalledCopy: runtime.isInstalledCopy,
    watches,
    interfaces: provided,
    ...widgets === undefined ? {} : { widgets },
    onServeUnreached: (listener) => conversations?.onUnreached(listener),
    onStoreChange: (listener) => conversations?.onStoreChange(listener),
    storeChanged: (part) => conversations?.tellStore(part),
    onReloadPlugins: (reload) => conversations?.onReloadPlugins(reload),
    ...servedParts === undefined ? {} : { parts: servedParts }
  });
  const names = new Set;
  const reserveName = (type, name, taken) => {
    const key = `${type}:${name}`;
    if (names.has(key))
      throw new Error(taken);
    names.add(key);
    return { remove: () => void names.delete(key) };
  };
  const removeUndeclaredServices = async () => {
    if (!await runtime.isInstalledCopy())
      return;
    for (const { name } of await claude.fs.list(serviceFolder(runtime.store, definition.name)).catch(ifMissing([]))) {
      const program = name.endsWith(".json") ? name.slice(0, -".json".length) : undefined;
      if (program !== undefined && !names.has(`service:${program}`))
        await runCmod(claude, ["program", definition.name, "--remove-service", "--", program], session);
    }
  };
  await failsAs("its state did not load", () => modState.load());
  await failsAs("its options did not load", () => modOptions.load(root));
  const missing = modOptions.missing;
  if (missing.length > 0)
    throw new MissingOptions(missing, missing.map((key) => definition.options?.[key]?.title ?? key));
  agentType = await failsAs("its session info did not load", async () => (await claude.session.info()).agentType);
  await failsAs("the details of its session did not load", () => followCurrent(session, undefined));
  const returned = await failsAs("its setup function threw", () => definition.setup(mod));
  api = apiOf(definition.name, returned);
  await failsAs("its open panes did not load", () => area.restorePanes());
  area.started();
  removeUndeclaredServices().catch((error) => report({ id: "program:services", message: "Could not stop a service it no longer runs", error }));
  return { mod, added, imports, raise: client.raise, settingsLoaded, area };
}
function apiOf(name, returned) {
  if (returned === undefined || returned === null)
    return {};
  if (typeof returned !== "object" || !Object.values(returned).every((method) => typeof method === "function"))
    throw new Error(`${name}: setup returns its API, an object of methods other mods call, or nothing. It returned ${typeof returned === "object" ? "an object with values that are not methods" : typeof returned}.`);
  return returned;
}
var longestTimerMs = 2147483647;
function checkedMs(name, subject, ms) {
  if (!Number.isInteger(ms) || ms <= 0 || ms > longestTimerMs)
    throw new Error(`${name}: ${subject} is ${ms}. Give a whole number of milliseconds above 0 and at most ${longestTimerMs}.`);
  return ms;
}
function beforeAskOf(call) {
  return call.method === conversationMethods.before && call.caller === cmodPluginName ? call.input : undefined;
}
async function failsAs(subject, step) {
  try {
    return await step();
  } catch (error) {
    throw new Error(`${subject}: ${messageOf(error)}`, { cause: error });
  }
}
function progressOf({ done, total, label }) {
  return Box({ gap: 2, children: [Progress({ value: total > 0 ? done / total * 100 : 0 }), Text({ dimColor: true, wrap: "truncate-end", children: label })] });
}

// node_modules/@cmodjs/core/register.js
var lifecycle;
var permissionCheck;
var registered;
var lockedRetryMs = [100, 300, 600];
var heldLock = "Lock file is already being held";
var timers3 = globalThis;
async function whenUnlocked(write) {
  for (const waitMs of lockedRetryMs) {
    try {
      return await write();
    } catch (error) {
      if (!messageOf(error).includes(heldLock))
        throw error;
      await new Promise((resolve) => void timers3.setTimeout(resolve, waitMs));
    }
  }
  return write();
}
async function startMod($, eventInput, passOn) {
  const claude = {
    plugin: { name: $.plugin.name, root: $.plugin.root },
    ui: {
      log: (text, options) => $.ui.log(text, options),
      warn: (_id, text) => $.ui.log(text, { to: "debug" }),
      notice: (toolUseId, text) => $.ui.notice(toolUseId, text),
      toast: (text, options) => $.ui.toast(text, options),
      invalidate: (event, loop) => loop === undefined ? $.ui.invalidate(event) : $.ui.invalidate(event, loop),
      ask: (question, options) => $.ui.ask(question, options),
      open: (pane) => $.ui.open(pane),
      close: (pane) => $.ui.close(pane),
      panes: () => $.ui.panes(),
      scroll: (args) => $.ui.scroll(args),
      copy: (args) => $.ui.copy(args),
      focus: (args) => $.ui.focus(args),
      resolve: (render) => $.ui.resolve(render)
    },
    process: {
      run: (argv, init) => $.process.run(argv, init),
      spawn: (request) => $.process.spawn(request),
      hookEnv: () => $.process.hookEnv()
    },
    fs: {
      read: (path) => $.fs.read(path),
      write: (path, text) => $.fs.write(path, text),
      list: (path) => $.fs.list(path),
      exists: (path) => $.fs.exists(path),
      stat: (path, options) => $.fs.stat(path, options)
    },
    http: { fetch: (url, init) => $.http.fetch(url, init) },
    settings: { read: (args) => $.settings.read(args) },
    config: { list: () => $.config.list() },
    store: {
      get: (key) => $.store.get(key),
      set: (key, value) => whenUnlocked(() => $.store.set(key, value)),
      delete: (key) => whenUnlocked(() => $.store.delete(key)),
      keys: () => $.store.keys()
    },
    clock: {
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn)
    },
    session: {
      id: () => $.session.id(),
      root: () => $.session.root(),
      cwd: () => $.session.cwd(),
      model: () => $.session.model(),
      usage: (args) => $.session.usage(args),
      surfaces: () => $.session.surfaces(),
      isInteractive: async () => eventInput.isInteractive,
      version: async () => (await $.session.version()).version,
      info: () => $.session.info(),
      messages: (args) => args === undefined ? $.session.messages() : $.session.messages(args),
      append: (args) => $.session.append(args),
      send: (args) => $.session.send(args)
    },
    prompt: { submit: (args) => $.prompt.submit(args) },
    turn: { abort: (args) => $.turn.abort(args) },
    model: { complete: (request, options) => $.model.complete(request, options) },
    command: { register: (command) => $.command.register(command), list: () => $.command.list(), run: (args) => $.command.run(args) },
    tool: { register: (tool) => $.tool.register(tool), list: () => $.tool.list(), call: (input) => $.tool.call(input) },
    agent: {
      list: () => $.agent.list(),
      spawn: (args) => $.agent.spawn(args),
      call: (args, options) => $.agent.call(args, options)
    },
    env: {
      home: () => $.env.get("HOME"),
      dataHome: () => $.env.get("XDG_DATA_HOME"),
      cacheHome: () => $.env.get("XDG_CACHE_HOME"),
      configHome: () => $.env.get("CLAUDE_CONFIG_DIR"),
      browser: () => $.env.get("BROWSER"),
      sshConnection: () => $.env.get("SSH_CONNECTION"),
      display: () => $.env.get("DISPLAY"),
      waylandDisplay: () => $.env.get("WAYLAND_DISPLAY"),
      terminal: async () => ({ program: await $.env.get("TERM_PROGRAM"), ghostty: await $.env.get("GHOSTTY_RESOURCES_DIR"), wezterm: await $.env.get("WEZTERM_EXECUTABLE"), kitty: await $.env.get("KITTY_WINDOW_ID") })
    },
    device: { read: async () => readDevice(claude, await cmodStore(claude)) },
    cmod: { call: (input) => $.cmod.call(input) }
  };
  const [, answer] = await settledAfterAbort(Promise.all([lifecycle.start(claude, readPlugin), passOn(eventInput)]), passOn.signal);
  return answer;
}
function routeToMod(_$, eventInput, passOn) {
  return lifecycle.route(passOn.event, eventInput, (passed) => passOn(passed), passOn.signal);
}
function routeFailure(_$, eventInput, passOn) {
  return lifecycle.caught(passOn.event, eventInput, (passed) => passOn(passed), passOn);
}
var withCaller = (eventInput, next) => ({ ...eventInput, caller: next.origin.plugin });
var withoutCaller = (next) => (passed) => next(Object.fromEntries(Object.entries(passed).filter(([key]) => key !== "caller")));
async function hideHotkey(_$, eventInput, passOn) {
  return { ...await passOn(eventInput), isHidden: true };
}
function routeCallToMod(_$, eventInput, passOn) {
  return lifecycle.route("cmod.call", withCaller(eventInput, passOn), withoutCaller(passOn), passOn.signal);
}
function routeCallFailure(_$, eventInput, passOn) {
  return lifecycle.caught("cmod.call", withCaller(eventInput, passOn), withoutCaller(passOn), passOn);
}
var serveCmodPlugin = ({ claude, router, store, project, report, clear, tellRefusedPress, parts, markdownIn, tellStylers }) => {
  const conversations = serveConversations({ claude, router, store, project, report, clear, sessionCode: (name) => served.providers(name) });
  const widgets = serveWidgets({ claude, router, store, report, turnClosedBy: (rowId) => conversations.turnClosedBy(rowId), parts, markdownIn, tellStore: (part) => conversations.tellStore(part) });
  const served = serveParts({ claude, router, report, tellRefusedPress, widgets, parts, tellStylers, tellUi: (event, payload) => conversations.tellUi(event, payload), tellProviders: (names) => conversations.tellProviders(names) });
  conversations.serveUi(served.ui);
  conversations.onTurnClosed((turn) => served.turnClosed(turn));
  return { conversations, widgets, parts: served };
};
function registerCmodPlugin(addHook, definition, options) {
  registerHooks(addHook, definition, options, serveCmodPlugin);
  addHook("ui.render", { component: ["AbovePrompt", "PromptHint", "SessionMode", "Spinner", "TurnDuration", "Pane", "UserMessage", "AssistantMessage"] }, routeToMod).catch(routeFailure);
  addHook("session.append", routeToMod).catch(routeFailure);
  addHook("session.receive", routeToMod).catch(routeFailure);
  addHook("session.end", routeToMod).catch(routeFailure);
  addHook("agent.spawn", routeToMod).catch(routeFailure);
  addHook("tool.offer", routeToMod).catch(routeFailure);
  addHook("agent.offer", routeToMod).catch(routeFailure);
  addHook("prompt.attachment", routeToMod).catch(routeFailure);
  addHook("turn.start", routeToMod).catch(routeFailure);
  addHook("turn.complete", routeToMod).catch(routeFailure);
}
function registerHooks(addHook, definition, options, serve) {
  permissionCheck = undefined;
  registered = definition;
  lifecycle = createLifecycle(definition, () => permissionCheck, options, true, serve);
  addHook("session.start", startMod);
  addHook("classic.Setup", routeToMod).catch(routeFailure);
  addHook("classic.SessionStart", routeToMod).catch(routeFailure);
  addHook("classic.SessionEnd", routeToMod).catch(routeFailure);
  addHook("classic.UserPromptSubmit", routeToMod).catch(routeFailure);
  addHook("classic.UserPromptExpansion", routeToMod).catch(routeFailure);
  addHook("classic.InstructionsLoaded", routeToMod).catch(routeFailure);
  addHook("classic.ConfigChange", routeToMod).catch(routeFailure);
  addHook("classic.DirectoryAdded", routeToMod).catch(routeFailure);
  addHook("classic.PreModelSwitch", routeToMod).catch(routeFailure);
  addHook("classic.PostModelSwitch", routeToMod).catch(routeFailure);
  addHook("classic.PermissionDenied", routeToMod).catch(routeFailure);
  addHook("classic.PostToolUse", routeToMod).catch(routeFailure);
  addHook("classic.PostToolUseFailure", routeToMod).catch(routeFailure);
  addHook("classic.PostToolBatch", routeToMod).catch(routeFailure);
  addHook("classic.MessageDisplay", routeToMod).catch(routeFailure);
  addHook("classic.SubagentStart", routeToMod).catch(routeFailure);
  addHook("classic.SubagentStop", routeToMod).catch(routeFailure);
  addHook("classic.TaskCreated", routeToMod).catch(routeFailure);
  addHook("classic.TaskCompleted", routeToMod).catch(routeFailure);
  addHook("classic.TeammateIdle", routeToMod).catch(routeFailure);
  addHook("classic.Elicitation", routeToMod).catch(routeFailure);
  addHook("classic.ElicitationResult", routeToMod).catch(routeFailure);
  addHook("classic.Notification", routeToMod).catch(routeFailure);
  addHook("classic.PreCompact", routeToMod).catch(routeFailure);
  addHook("classic.PostCompact", routeToMod).catch(routeFailure);
  addHook("classic.Stop", routeToMod).catch(routeFailure);
  addHook("classic.StopFailure", routeToMod).catch(routeFailure);
  addHook("classic.WorktreeCreate", routeToMod).catch(routeFailure);
  addHook("classic.WorktreeRemove", routeToMod).catch(routeFailure);
  addHook("tool.call", routeToMod).catch(routeFailure);
  addHook("tool.list", routeToMod).catch(routeFailure);
  addHook("prompt.submit", routeToMod).catch(routeFailure);
  addHook("prompt.context", routeToMod).catch(routeFailure);
  addHook("command.run", routeToMod).catch(routeFailure);
  addHook("session.measure", routeToMod).catch(routeFailure);
  addHook("skill.prompt", routeToMod).catch(routeFailure);
  addHook("ui.press", routeToMod).catch(routeFailure);
  addHook("ui.scroll", routeToMod).catch(routeFailure);
  addHook("ui.close", routeToMod).catch(routeFailure);
  addHook("cmod.call", { to: definition.name }, routeCallToMod).catch(routeCallFailure);
  addHook("session.compact", routeToMod).catch(routeFailure);
  const hotkeyCommands = Object.keys(definition.hotkeys ?? {}).map((hotkey) => hotkeyCommand(definition.name, hotkey));
  if (hotkeyCommands.length > 0) {
    addHook("command.describe", { command: hotkeyCommands }, hideHotkey).catch(hideHotkey);
  }
}

// node_modules/@cmodjs/core/jobs/program.js
var backoffSeconds = [1, 2, 4, 8, 16];
var leaseCheckMs = 5000;
var staleMs = 15000;
var retryWithinMs = 1000;
var provideWithinMs = 60000;
function program(options) {
  const { command, environment, singleInstance = false, isService = false, isWebApp = false, processType } = options;
  return ({ mod, announce, reserveName }) => {
    const { claude, report, spawnCmod, isInstalledCopy, interfaces } = engineOf(mod);
    const [executable] = command;
    if (executable === undefined)
      throw new Error(`${mod.name}: the program has no command. Name the program on PATH and its arguments, such as ['preview-server', '--port', '0'].`);
    if (isService)
      for (const type of ["program", "service"])
        reserveName(type, ft(executable), `${mod.name}: the service ${executable} is already added. Give each isService program its own executable.`);
    else if (singleInstance)
      reserveName("program", ft(executable), `${mod.name}: the single instance of ${executable} is already added. Give each singleInstance program its own executable.`);
    const isElected = singleInstance || isService;
    if (isWebApp && !isElected)
      throw new Error(`${mod.name}: the web app ${executable} runs a copy per session, and your tailnet reaches one copy per computer. Add singleInstance: true or isService: true.`);
    if (processType !== undefined && !processTypes.includes(processType))
      throw new Error(`${mod.name}: ${executable}'s processType is ${String(processType)}. Give ${processTypes.join(" or ")}.`);
    if (processType !== undefined && !isService)
      throw new Error(`${mod.name}: ${executable}'s processType names the launchd class of a service. Add isService: true.`);
    const holderFlags = isWebApp ? ["--web-app"] : [];
    const serviceClass = processType === undefined ? [] : ["--process-type", processType];
    const request = { argv: command, env: { CMOD_DATA: mod.dataFolder, CMOD_CACHE: mod.cacheFolder, ...environment } };
    let state = "stopped";
    let address;
    let failure;
    let exits = 0;
    const waiting = [];
    const failing = new Set;
    let isFollowing = false;
    let isWatching = false;
    let instance;
    let leaseCheck;
    let development;
    const isSharedProcess = isService && mod.name === cmodPluginName;
    const developmentSession = () => development ??= (async () => {
      if (isSharedProcess)
        return;
      const session = await claude.session.id();
      const listed = await claude.fs.read(developmentPath(await cmodStore(claude), session)).catch(ifMissing(undefined));
      if (listed === undefined)
        return;
      const { pluginDirs } = JSON.parse(listed);
      const root = (await claude.fs.stat(claude.plugin.root, { resolve: true })).realPath;
      return Array.isArray(pluginDirs) && pluginDirs.includes(root) ? session : undefined;
    })();
    const developmentBuild = async (session) => {
      if (session === undefined)
        return;
      const build = developmentProgramPath(await cmodStore(claude), session, ft(executable));
      return (await claude.fs.stat(build).catch(ifMissing(undefined)))?.kind === "file" ? build : undefined;
    };
    const spawn = async (isOwnService, session) => {
      if (isOwnService)
        return spawnCmod(["program", mod.name, ...holderFlags, "--service", ...serviceClass, ...Object.keys(environment ?? {}).flatMap((name) => ["--env", name]), "--", ...command], environment);
      const developing = session === undefined ? [] : ["--development", session];
      if (isElected)
        return spawnCmod(["program", mod.name, ...holderFlags, ...developing, "--no-wait", "--", ...command], environment);
      const build = await developmentBuild(session);
      return claude.process.spawn(build === undefined ? request : { ...request, argv: [build, ...command.slice(1)] });
    };
    const instanceFile = () => instance ??= Promise.all([cmodStore(claude), isElected ? developmentSession() : undefined]).then(([store, session]) => instancePath(store, mod.name, ft(executable), session));
    const following = (run) => void run.catch((error) => report({ id: `program:${executable}:follow`, message: `Could not follow the ${executable} program`, error }));
    const stop = (reason) => {
      address = undefined;
      state = "fatal";
      failure = new Error(`${mod.name}: the ${executable} program stopped: ${reason}`);
      const retry = () => {
        exits = 0;
        failure = undefined;
        start();
      };
      report({ id: `program:${executable}`, message: `The ${executable} program stopped`, description: reason, retry });
      for (const waiter of waiting.splice(0))
        waiter.reject(failure);
      for (const fail of failing)
        fail(failure);
      failing.clear();
    };
    const ownProvider = async (name) => {
      const session = await developmentSession();
      const found = await claude.cmod.call({ to: cmodPluginName, method: interfaceMethods.provider, input: { interface: name, mod: mod.name, program: ft(executable), ...session === undefined ? {} : { session } } });
      if (found === null)
        return;
      return (await interfaces.providers(name)).find((each) => each["mod"] === found.mod && each["program"] === found.program && each["session"] === found.session && each["device"]?.id === found.device?.id);
    };
    const providedHere = async (name) => {
      const deadline = await claude.clock.now() + provideWithinMs;
      while (state !== "fatal") {
        const own = await ownProvider(name).catch((error) => {
          if (isUnanswered(error))
            return;
          throw error;
        });
        if (own !== undefined)
          return own;
        if (await claude.clock.now() >= deadline)
          throw new Error(`${mod.name}: the ${executable} program did not provide ${name} within ${provideWithinMs / 1000} s, and it is ${state}.`);
      }
      throw failure;
    };
    const recordedInstance = async (file) => {
      const recorded = await claude.fs.read(file).catch(ifMissing(undefined));
      if (recorded === undefined)
        return;
      const instance = JSON.parse(recorded);
      const next = typeof instance.address === "string" ? addressOf(instance.address.trim()) : undefined;
      if (next === undefined)
        return {};
      return { address: typeof instance.tailnetUrl === "string" ? { ...next, tailnetUrl: instance.tailnetUrl } : next };
    };
    const show = (next) => {
      address = next;
      state = "running";
      exits = 0;
      for (const waiter of waiting.splice(0))
        waiter.resolve(next);
    };
    const noAddress = () => new Error(`${mod.name}: the ${executable} program printed no address, because it only provides interfaces. Reach them through provider(name).`);
    const started = () => {
      if (state !== "starting")
        return;
      state = "running";
      exits = 0;
      for (const waiter of waiting.splice(0))
        waiter.reject(noAddress());
    };
    const checkLease = (file) => leaseCheck ??= (async () => {
      if (!isFollowing || await isHeld(claude, `${file}.lock`, staleMs))
        return;
      isFollowing = false;
      start();
    })().finally(() => {
      leaseCheck = undefined;
    });
    const track = async (file) => {
      if (!isFollowing)
        return;
      const instance = await recordedInstance(file);
      if (instance?.address !== undefined)
        return show(instance.address);
      if (instance !== undefined)
        return started();
      address = undefined;
      state = "starting";
      claude.clock.after(Math.random() * retryWithinMs, () => following(checkLease(file)));
    };
    const follow = async (file) => {
      isFollowing = true;
      if (!isWatching) {
        isWatching = true;
        const programs = interfaces.serveProvider(programsInterface);
        programs.onChange({ mod: mod.name, program: ft(executable) }, () => following(track(file)));
        claude.clock.every(leaseCheckMs, () => following(checkLease(file).then(() => isFollowing && state === "starting" ? track(file) : undefined)));
      }
      await track(file);
    };
    const start = async () => {
      isFollowing = false;
      address = undefined;
      state = "starting";
      let pending = "";
      let lastError = "";
      let isShown = false;
      try {
        const session = await developmentSession();
        const isOwnService = isService && session === undefined && await isInstalledCopy();
        if (isElected && !isOwnService) {
          const file = await instanceFile();
          if (await isHeld(claude, `${file}.lock`, staleMs))
            return await follow(file);
        }
        for await (const piece of await spawn(isOwnService, session)) {
          if (piece.stream === "stderr") {
            lastError = piece.text.trim().split(`
`).at(-1) ?? lastError;
            continue;
          }
          if (isShown)
            continue;
          const lines = `${pending}${piece.text}`.split(`
`);
          pending = lines.pop() ?? "";
          for (const line of lines.slice(0, 1)) {
            if (isElected && line.trim() === "held")
              return await follow(await instanceFile());
            isShown = true;
            const next = addressOf(line.trim());
            if (isElected && line.trim() === "provided")
              started();
            else if (next === undefined) {
              stop(`its first line is "${line.trim()}". Write 127.0.0.1:<port> or unix:<socket path> as the first line on standard output.`);
              return;
            } else
              show(isWebApp ? (await recordedInstance(await instanceFile()))?.address ?? next : next);
          }
        }
      } catch (error) {
        lastError = messageOf(error);
      }
      address = undefined;
      exits += 1;
      const wait = backoffSeconds[exits - 1];
      if (wait === undefined) {
        stop(`it did not start again after ${backoffSeconds.length} tries: ${lastError === "" ? "no standard error" : lastError}.`);
        return;
      }
      state = "backoff";
      claude.clock.after(wait * 1000, () => void start());
    };
    const answer = () => {
      if (state === "running")
        return address === undefined ? Promise.reject(noAddress()) : Promise.resolve(address);
      if (state === "fatal")
        return Promise.reject(failure);
      if (state === "stopped")
        start();
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    };
    announce(`the ${executable} program`);
    claude.session.surfaces().then((surfaces) => {
      if (surfaces.length > 0 && state === "stopped")
        start();
    });
    return {
      get state() {
        return state;
      },
      ready() {
        return state === "running" && isFollowing ? instanceFile().then(track).then(answer) : answer();
      },
      provider(name) {
        if (!isElected)
          return Promise.reject(new Error(`${mod.name}: provider(${name}) needs the ${executable} program to run as singleInstance or isService, because only one copy of a program can provide an interface.`));
        if (state === "fatal")
          return Promise.reject(failure);
        if (state === "stopped")
          start();
        return new Promise((resolve, reject) => {
          failing.add(reject);
          providedHere(name).then((own) => resolve(own), reject).finally(() => failing.delete(reject));
        });
      }
    };
  };
}
function addressOf(line) {
  const tcp = /^127\.0\.0\.1:(\d{1,5})$/.exec(line);
  if (tcp !== null)
    return { url: `http://127.0.0.1:${tcp[1]}` };
  const unix = /^unix:(\/.+)$/.exec(line);
  if (unix?.[1] !== undefined)
    return { url: "http://localhost", socketPath: unix[1] };
  return;
}

// node_modules/@cmodjs/core/jobs/context.js
function withinDeadline(mod, deadline, subject, run) {
  return beforeDeadline(engineOf(mod).claude.clock, deadline, subject, () => Promise.resolve().then(run));
}

// node_modules/@cmodjs/core/jobs/slash-command.js
var deadline = { ms: 30000, job: "slashCommand" };
var commandName = /^[A-Za-z0-9_-]{1,64}$/;
function slashCommand(options) {
  const { name, description, argumentHint, immediate, reply } = options;
  return (job) => {
    const { mod, announce, reserveName } = job;
    const { claude, router, report, answerInput } = engineOf(mod);
    if (!commandName.test(name))
      throw new Error(`${mod.name}: "${name}" is not a slash command name. Use 1 to 64 letters, digits, "_", or "-", without the slash.`);
    const reserved = reserveName("slashCommand", name, `${mod.name}: the slash command /${name} is already added. Give each slashCommand its own name.`);
    let registered;
    claude.command.register({ name, description, ...argumentHint === undefined ? {} : { argumentHint }, ...immediate === undefined ? {} : { immediate } }).then(({ command }) => {
      registered = command;
    }, (error) => {
      report({ id: `command:${name}`, message: `/${name} is not added`, error });
    });
    announce(`/${name}`);
    const answering = router.add("command.run", async (e, next) => {
      if (e.command !== registered)
        return next(e);
      try {
        return await answerInput(async () => answerOf(mod.name, await withinDeadline(mod, deadline, `/${name}`, () => reply({ args: e.args, positionals: splitWords(e.args) }, mod))), () => next(e));
      } catch (error) {
        return { text: `/${name} failed: ${oneLine(error)}` };
      }
    });
    return {
      name,
      remove() {
        answering.remove();
        reserved.remove();
      }
    };
  };
}
function answerOf(name, reply) {
  if (reply === undefined)
    return {};
  if (typeof reply === "string")
    return { text: reply };
  return { ...reply.text === undefined ? {} : { text: reply.text }, ...reply.note === undefined ? {} : { context: [modNote(name, reply.note)] } };
}
function splitWords(args) {
  return Dt(args, (key) => `$${key}`).flatMap((entry) => {
    if (typeof entry === "string")
      return [entry];
    if ("comment" in entry)
      return [];
    if (entry.op === "glob")
      return [entry.pattern];
    return [entry.op];
  });
}
function oneLine(error) {
  return messageOf(error).replace(/\s*\n\s*/g, " ");
}

// node_modules/@cmodjs/core/runtime/claude.js
var heldInput = "the session was stopped and nobody has sent input since";

// node_modules/@cmodjs/core/utils/changelog.js
var unreleased = "Unreleased";
var heading = /^##\s+\[?([^\]\s]+)\]?(?:\s+-\s+(\S+))?\s*$/;
var linkReference = /^\[[^\]]+\]:\s/;
function changelogSections(markdown) {
  const sections = [];
  for (const line of markdown.split(`
`)) {
    const match = heading.exec(line);
    if (match !== null)
      sections.push({ version: match[1], date: match[2], lines: [] });
    else if (!linkReference.test(line))
      sections.at(-1)?.lines.push(line);
  }
  return sections.map(({ version, date, lines }) => ({ version, ...date === undefined ? {} : { date }, text: lines.join(`
`).trim() }));
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/settings.ts
var settingsMemory = { removing: null, views: [], log: [], reporting: null, preferences: parsePreferences(undefined, "preferences.json") };
var settingsSession = { selected: null, viewParams: null, notice: null, widget: null, logPage: 1 };
var areaTitles = {
  [AbovePrompt]: "Above the prompt",
  [BelowPrompt]: "Below the prompt",
  [Working]: "While Claude works",
  [TurnEnd]: "When a turn ends",
  [Dashboard]: "On the Dashboard, in the Sidebar"
};
var moves = [
  { move: "left", hotkey: "h", label: "← left" },
  { move: "down", hotkey: "j", label: "↓ down" },
  { move: "up", hotkey: "k", label: "↑ up" },
  { move: "right", hotkey: "l", label: "→ right" }
];
var logPageSize = 10;
var preferenceTitles = {
  showsInstalledModErrors: "Show errors from installed mods",
  servesWebUi: "Show the Sidebar in your browser",
  servesTailnet: "Open web apps from your other devices, through Tailscale",
  servesApi: "Let agents on your tailnet reach your sessions, with the token cmod serve status prints",
  runsAgentsAsSessions: "Run Claude's background agents as background sessions, which any session or device can message",
  roundsBarEnds: "Round the ends of bars in every terminal, for a font with Nerd Font symbols."
};
var viewSection = "view:";
var panelColumns = 4;
var shownVersions = 5;
function storeOf(mod) {
  return cmodStore(engineOf(mod).claude);
}
async function setUpMods(mod) {
  const records = await fs.list(`${await storeOf(mod)}/records`).catch(ifMissing([]));
  return records.filter((entry) => entry.name.endsWith(".json")).map((entry) => entry.name.slice(0, -".json".length)).filter((name) => name !== mod.name);
}
async function configRootOf(mod) {
  const { claude } = engineOf(mod);
  const [configHome, home] = await Promise.all([claude.env.configHome(), claude.env.home()]);
  return configHome ?? (home === undefined ? undefined : `${home}/.claude`);
}
async function readJson2(path) {
  const text = await fs.read(path).catch(ifMissing(undefined));
  return text === undefined ? undefined : JSON.parse(text);
}
var isText = (value) => typeof value === "string";
var sameFailure = (left) => (right) => left.mod === right.mod && left.id === right.id;
async function readEntries(path) {
  const value = await readJson2(path).catch((error) => {
    throw new Error(`${path} is not JSON (${messageOf(error)}). cmod serve sets it aside at its next start.`);
  });
  return parseLog(value, path);
}
async function readLog(mod) {
  const folder = logFolder(await storeOf(mod));
  const files = (await fs.list(folder).catch(ifMissing([]))).filter((file) => file.isFile && file.name.endsWith(".json")).toSorted((left, right) => right.modifiedAt - left.modifiedAt);
  const read = [];
  for (const file of files) {
    const oldestKept = newestLog(read)[loggedFailures - 1];
    if (oldestKept !== undefined && Date.parse(oldestKept.at) > file.modifiedAt)
      break;
    const entries = await readEntries(`${folder}/${file.name}`).catch(async (error) => {
      const { claude } = engineOf(mod);
      if (!isLogMidWrite(file.modifiedAt, await claude.clock.now()))
        claude.ui.warn("log:read", `cmod: the Log skips a file: ${messageOf(error)}`);
      return [];
    });
    read.push(...entries);
  }
  return newestLog(read);
}
async function readPreferences(mod) {
  const path = preferencesPath(await storeOf(mod));
  return parsePreferences(await readJson2(path), path);
}
async function refreshPreferences(mod) {
  mod.state.memory.preferences = await readPreferences(mod);
}
function failureLog(mod) {
  const { claude } = engineOf(mod);
  let writing = Promise.resolve();
  const writer = crypto.randomUUID().slice(0, 8);
  const cmodVersion = fs.read(`${claude.plugin.root}/.claude-plugin/plugin.json`).then((text) => String(JSON.parse(text).version)).catch((error) => `unknown (${messageOf(error)})`);
  const versionsOf = async (failure) => {
    const program = await newestCmodVersion(claude).catch((error) => `unknown (${messageOf(error)})`);
    const claudeCode = await claude.session.version().catch((error) => `unknown (${messageOf(error)})`);
    return { ...failure.version === undefined ? {} : { mod: failure.version }, ...failure.core === undefined ? {} : { core: failure.core }, cmod: await cmodVersion, ...program === undefined ? {} : { program }, claudeCode };
  };
  const add = async (entry) => {
    const path = `${logFolder(await storeOf(mod))}/${entry.session}-${writer}.json`;
    const kept = countedLog(logEntriesOf(await fs.read(path).catch(ifMissing(undefined))), entry);
    await fs.write(path, `${JSON.stringify(kept, null, 2)}
`);
    const [counted] = kept;
    mod.state.memory.log = [counted, ...mod.state.memory.log.filter((each) => !sameFailure(entry)(each))].slice(0, loggedFailures);
  };
  return async (failure) => {
    if (!isLogEntry(failure) || !isText(failure.root) || typeof failure.isCritical !== "boolean")
      throw new Error(`${failedMethod} takes the failure's mod, id, message, details, at, and root as text, and isCritical as true or false.`);
    const { mod: name, id, message, details, at, contact } = failure;
    const level = failure.level === "warning" ? "warning" : "error";
    const [session, versions] = await Promise.all([claude.session.id().then(SessionId.parse), versionsOf(failure)]);
    const added = writing.then(() => add({ mod: name, id, level, message, details, at, session, versions, ...contact === undefined ? {} : { contact } }));
    writing = Promise.allSettled([added]);
    await added;
    if (level === "warning")
      return { showsToast: false };
    if (failure.isCritical)
      return { showsToast: true };
    if (marketplaceOf(failure.root, failure.mod) === undefined)
      return { showsToast: await isInside(mod, failure.root) };
    return { showsToast: (await readPreferences(mod)).showsInstalledModErrors };
  };
}
async function isInside(mod, folder) {
  const { claude } = engineOf(mod);
  const real = async (path) => (await claude.fs.stat(path, { resolve: true }).catch(ifMissing(undefined)))?.realPath ?? path;
  return relativePath(await real(folder), await real(await claude.session.root())) !== undefined;
}
async function writePreference(mod, key, isOn) {
  const store = await storeOf(mod);
  const path = preferencesPath(store);
  const saved = await readJson2(path);
  parsePreferences(saved, path);
  await fs.write(path, `${JSON.stringify({ ...isObject(saved) ? saved : {}, [key]: isOn }, null, 2)}
`);
  await fs.write(storeChangedPath(store), "");
  engineOf(mod).storeChanged("preferences");
}
function timeOf(at) {
  const date = new Date(at);
  const two = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}
function widgetsLayout(current, widgets) {
  const widgetFor = (key, area) => widgets.widgets().find((widget) => widget.key === key) ?? { key, mod: key.slice(0, key.indexOf("/")), title: key, areas: [area] };
  const layout = widgets.layout();
  const selected = current.state.session.widget;
  const item = (key, area) => {
    const widget = widgetFor(key, area);
    const isRunning = widgets.widgets().some((each) => each.key === key);
    const isHidden = layout.hidden.includes(widget.key);
    const notes = [widget.mod === "claude" || widget.title === widget.key ? undefined : widget.mod, isRunning ? undefined : "not running", isHidden ? "hidden" : undefined].filter((note) => note !== undefined);
    return ListItem({ key: `widget:${widget.key}`, label: widget.title, ...notes.length === 0 ? {} : { description: notes.join(" · ") }, ...isHidden || !isRunning ? { tone: "off" } : {}, isSelected: selected === widget.key, onPress: () => void (current.state.session.widget = widget.key) });
  };
  const groups = areas.map((area) => {
    const keys = [...area === BelowPrompt ? builtInWidgets.map(({ key }) => key) : [], ...layout.areas[area].flatMap((row) => [...row.left, ...row.right])];
    return Box({ key: `area:${area}`, flexDirection: "column", children: [Text({ dimColor: true, children: areaTitles[area] }), keys.length === 0 ? Text({ dimColor: true, children: "No widgets" }) : List({ label: areaTitles[area], children: keys.map((key) => item(key, area)) })] });
  });
  const area = selected === null ? undefined : placedIn(layout, selected);
  const isBuiltIn = builtInWidgets.some((widget) => widget.key === selected);
  const actions = selected === null || area === undefined && !isBuiltIn ? [Text({ dimColor: true, children: "Pick a widget to move it, hide it, or show it." })] : [
    Box({
      columnGap: 2,
      flexWrap: "wrap",
      children: [
        ...area === undefined ? [] : moves.map(({ move, hotkey, label }) => Button({ plain: true, key: `move:${move}`, hotkey, label, onPress: () => widgets.change((now) => moved(now, widgetFor(selected, area), move)) })),
        Button({ plain: true, key: "hide", hotkey: "x", label: layout.hidden.includes(selected) ? "Show" : "Hide", onPress: () => widgets.change((now) => toggled(now, selected)) })
      ]
    })
  ];
  return Box({ flexDirection: "column", gap: 1, children: [...groups, ...actions] });
}
function settings2(mod) {
  return (pane, changed, isShown) => {
    const { parts, widgets, claude } = engineOf(mod);
    if (parts === undefined || widgets === undefined)
      throw new Error("cmod draws no Settings, because the cmod plugin started without its pages and widgets.");
    const read = (path) => fs.read(path).catch(ifMissing(undefined));
    const roots = new Map;
    const viewOf = async (store, name, root, version, isOn, rows, combos) => {
      const readIn = async (file) => root === undefined ? undefined : read(`${root}/${file}`);
      const manifest = await readIn("package.json").then((text) => text === undefined ? undefined : JSON.parse(text));
      const plugin = await readIn(".claude-plugin/plugin.json").then((text) => text === undefined ? undefined : JSON.parse(text));
      const steps = isObject(manifest) ? readSteps(manifest) : undefined;
      const known = mod.state.memory.views.find((each) => each.name === name);
      roots.set(name, root);
      return {
        name,
        version,
        description: isObject(plugin) && typeof plugin["description"] === "string" ? plugin["description"] : undefined,
        isOn,
        hotkeys: Object.entries(steps?.hotkeys ?? {}).map(([hotkey, { title }]) => ({ name: hotkey, title, combo: combos.get(hotkeyCommand(name, hotkey)) })),
        options: rows.filter((row) => row.key.startsWith(`${name}.`)),
        pendingSteps: known?.pendingSteps ?? [],
        changelog: known?.changelog ?? [],
        isService: (await fs.list(serviceFolder(store, name)).catch(ifMissing([]))).some((entry) => entry.name.endsWith(".json")),
        webApps: await webAppsOf(store, name)
      };
    };
    const pendingStepsOf = async ({ name, isOn }) => {
      if (name === mod.name || !isOn)
        return [];
      const answer = await claude.cmod.call({ to: name, method: pendingStepsMethod, input: null }).catch((error) => {
        if (!isStillInstalling(name, error) && !isNotInstalled(name, error))
          claude.ui.warn(`settings:${name}:${pendingStepsMethod}`, `cmod: ${name} did not answer ${pendingStepsMethod}: ${messageOf(error)}`);
        return;
      });
      return Array.isArray(answer) ? answer : [];
    };
    const fill = async (view) => {
      const root = roots.get(view.name);
      const [pendingSteps, changelog] = await Promise.all([pendingStepsOf(view), root === undefined ? undefined : read(`${root}/CHANGELOG.md`)]);
      mod.state.memory.views = mod.state.memory.views.map((each) => each.name === view.name ? { ...each, pendingSteps, changelog: changelogSections(changelog ?? "") } : each);
    };
    const webAppsOf = async (store, name) => {
      const folder = tailnetFolder(store, name);
      const files = (await fs.list(folder).catch(ifMissing([]))).filter((entry) => entry.name.endsWith(".json"));
      const views = await Promise.all(files.map(async (file) => ({ name: file.name.slice(0, -".json".length), record: parseTailnetRecord(await readJson2(`${folder}/${file.name}`), `${folder}/${file.name}`) })));
      return views.flatMap(({ name: program, record }) => record === undefined ? [] : [{ name: program, url: record.url, reason: record.reason }]);
    };
    const load = async () => {
      const store = await storeOf(mod);
      const rows = await claude.config.list();
      const combos = await readCombos(claude, await configRootOf(mod));
      const enabledPlugins = (await claude.settings.read())["enabledPlugins"];
      const enabled = Object.entries(isObject(enabledPlugins) ? enabledPlugins : {}).map(([id, isEnabled]) => ({ name: id.replace(/@[^@]*$/, ""), isEnabled }));
      const turnedOff = enabled.filter(({ name, isEnabled }) => isEnabled === false && !enabled.some((each) => each.name === name && each.isEnabled === true)).map(({ name }) => name);
      const records = (await Promise.all((await setUpMods(mod)).map((name) => readRecord(read, store, name)))).filter((record) => record !== undefined);
      const own = JSON.parse(await read(`${mod.folder}/.claude-plugin/plugin.json`) ?? "{}");
      const cmod = await viewOf(store, mod.name, mod.folder, own.version ?? "", true, [], combos);
      const told = parts.declared().filter((each) => each.mod !== mod.name && !records.some((record) => record.name === each.mod));
      const loaded = [...records, ...told.map((each) => ({ name: each.mod, root: undefined, version: "" }))];
      const views = await Promise.all(loaded.map(({ name, root, version }) => viewOf(store, name, root, version, !turnedOff.includes(name), rows, combos)));
      return [cmod, ...views.sort((left, right) => left.name.localeCompare(right.name))];
    };
    let isStale = true;
    const fillAll = async () => {
      isStale = false;
      await Promise.all(mod.state.memory.views.map(fill));
    };
    const refresh = async () => {
      const failed = (what) => (error) => void (mod.state.session.notice = `${what} did not load: ${messageOf(error)}`);
      await load().then((views) => void (mod.state.memory.views = views), failed("The mods"));
      await readLog(mod).then((log) => void (mod.state.memory.log = log), failed("The Log"));
      await readPreferences(mod).then((preferences) => void (mod.state.memory.preferences = preferences), failed("The preferences"));
      if (isShown())
        await fillAll();
      else
        isStale = true;
    };
    refresh();
    const act = (task) => task().then((notice) => {
      mod.state.session.notice = notice ?? null;
      return refresh();
    }).catch((error) => void (mod.state.session.notice = messageOf(error)));
    const runCmod = async (argv, done, timeoutMs) => {
      const { exitCode, stdout, stderr } = await process.run(["cmod", ...argv], timeoutMs === undefined ? {} : { timeoutMs });
      return exitCode === 0 ? done || stdout.trim() : `cmod ${argv.slice(0, 2).join(" ")} ${formatExit(exitCode, cmodError(stderr, argv[0]))}`;
    };
    const remove = (name) => act(async () => {
      mod.state.memory.removing = null;
      mod.state.session.notice = `Removing ${name}…`;
      return runCmod(["remove", name], `Removed ${name}.`, longestMs);
    });
    const turn = (name, isOn) => act(() => runCmod([isOn ? "enable" : "disable", name], `Turned ${name} ${isOn ? "on" : "off"}.`));
    const setOption = (name, row, text) => act(() => runCmod(["options", "set", name, row.key.slice(name.length + 1), text.split(",").map((item) => item.trim()).join(",")], `Saved ${row.label}. ${name} reads it at its next start.`));
    const bind = (name, hotkey, combo) => act(() => runCmod(["hotkeys", "set", name, hotkey.name, combo.trim()], `Bound ${combo.trim()} to ${hotkey.title}.`));
    const settingsViewsOf = (view) => parts.declared().find((each) => each.mod === view.name)?.views.filter((settingsView) => settingsView.place === "settings") ?? [];
    const selectedView = () => mod.state.memory.views.find((each) => each.name === mod.state.session.selected);
    const select = (name) => {
      mod.state.session.selected = name;
      mod.state.session.viewParams = null;
      mod.state.memory.removing = null;
      changed();
    };
    const failuresLog = () => {
      const { log, reporting } = mod.state.memory;
      if (log.length === 0)
        return Text({ dimColor: true, children: "No mod has failed." });
      const copy = (entry) => act(async () => {
        await clipboard.write(logReport(entry));
        return "Copied the error.";
      });
      const askClaude = (entry) => act(async () => {
        mod.state.memory.reporting = null;
        await claude.prompt.submit({ text: reportPrompt(entry.mod, entry.contact, logReport(entry)), asUser: true });
        return;
      });
      const pages = Math.ceil(log.length / logPageSize);
      const page = Math.min(Math.max(mod.state.session.logPage, 1), pages);
      return Box({
        flexDirection: "column",
        gap: 1,
        children: [
          ...log.slice((page - 1) * logPageSize, page * logPageSize).map((entry) => {
            const key = `${entry.mod}/${entry.id}`;
            const choices = reporting === key ? [
              Button({ plain: true, dimColor: true, key: `ask-claude:${key}`, label: "Ask Claude to report it", onPress: () => askClaude(entry) }),
              ...entry.contact === undefined ? [] : [reportLink(`report-link:${key}`, entry.contact, entry.mod, entry.message, logReport(entry))],
              Button({ plain: true, dimColor: true, key: `back:${key}`, label: "Back", onPress: () => void (mod.state.memory.reporting = null) })
            ] : [
              Button({ plain: true, dimColor: true, key: `copy:${key}`, label: "Copy", onPress: () => copy(entry) }),
              Button({ plain: true, dimColor: true, key: `report:${key}`, label: "Report", onPress: () => void (mod.state.memory.reporting = key) })
            ];
            return Box({
              key: `log:${key}`,
              flexDirection: "column",
              children: [
                Box({
                  justifyContent: "space-between",
                  columnGap: 2,
                  children: [
                    Box({
                      columnGap: 1,
                      minWidth: 0,
                      children: [
                        Box({ columnGap: 1, flexShrink: 0, children: [Text({ bold: true, children: entry.mod }), ...entry.level === "warning" ? [Badge({ tone: "warning", children: "warning" })] : []] }),
                        Text({ dimColor: true, wrap: "truncate-end", children: `${timeOf(entry.at)}${(entry.count ?? 1) > 1 ? ` · ${entry.count} times since ${timeOf(entry.firstAt ?? entry.at)}` : ""}` })
                      ]
                    }),
                    Box({ columnGap: 2, flexShrink: 0, children: choices })
                  ]
                }),
                Text({ wrap: "wrap", children: entry.message }),
                ...entry.versions === undefined ? [] : [Text({ dimColor: true, wrap: "truncate-end", children: versionsLine(entry.versions) })]
              ]
            });
          }),
          ...pages > 1 ? [Pagination({ page, pages, onPage: (next) => void (mod.state.session.logPage = next) })] : []
        ]
      });
    };
    const section = (key, title, children) => Box({ key: `section:${key}`, flexDirection: "column", children: Panel({ title, children }) });
    const preferences = () => Object.entries(preferenceTitles).map(([key, title]) => {
      const isOn = mod.state.memory.preferences[key];
      const turn = async () => {
        await writePreference(mod, key, !isOn);
        return;
      };
      return Toggle({ label: title, checked: isOn, onChange: () => act(turn) });
    });
    const optionRows = (view) => view.options.map((row) => row.isLocked ? ListItem({ key: `option:${row.key}`, label: row.label, description: `${String(row.value)} · set by your organization` }) : Input({ key: `option:${row.key}`, label: row.label, value: Array.isArray(row.value) ? row.value.join(", ") : String(row.value), submitLabel: "save", onSubmit: (text) => setOption(view.name, row, text) }));
    const hotkeyRows = (view) => view.hotkeys.map((hotkey) => Input({ key: `hotkey:${hotkey.name}`, label: hotkey.title, value: hotkey.combo ?? "", placeholder: "Unbound", submitLabel: "bind", onSubmit: (combo) => bind(view.name, hotkey, combo) }));
    const changes = (view) => {
      const installed = view.changelog.findIndex(({ version }) => version === view.version);
      const shown = view.changelog.filter((_, index) => index < shownVersions || index === installed);
      return shown.map(({ version, date, text }) => Box({
        key: `changelog:${version}`,
        flexDirection: "column",
        children: [Text({ children: [Text({ bold: true, children: version }), Text({ dimColor: true, children: `${date === undefined ? "" : ` · ${date}`}${version === view.version ? " · installed" : ""}` })] }), Markdown({ text: text === "" ? "_No changes listed._" : text })]
      }));
    };
    const finishSetup = (view) => act(async () => {
      const opened = await claude.cmod.call({ to: view.name, method: finishStepsMethod, input: null });
      if (isObject(opened))
        parts.update(view.name, opened);
      return;
    });
    const detail = (view, columns, isFocused, surface) => {
      const { removing } = mod.state.memory;
      const { notice, viewParams } = mod.state.session;
      const isCmod = view.name === mod.name;
      const actions = isCmod || removing === view.name ? undefined : [filledButton({ key: "turn", label: view.isOn ? "Turn off" : "Turn on", onPress: () => turn(view.name, !view.isOn) }), filledButton({ key: "remove", label: "Remove", onPress: () => void (mod.state.memory.removing = view.name) })];
      const facts = [...view.isService ? ["Runs as a service of this computer"] : [], ...view.webApps.flatMap((app) => app.url !== null ? [`${app.name} opens from your other devices at ${app.url}`] : app.reason !== null ? [`${app.name} is not on your tailnet: ${app.reason}`] : [])];
      const removal = removing === view.name ? [Banner({ tone: "warning", children: `Remove ${view.name}? Its uninstall step runs, and Claude Code deletes it.`, actions: [filledButton({ key: "keep", variant: "primary", label: "Keep", onPress: () => void (mod.state.memory.removing = null) }), filledButton({ key: "remove-confirmed", label: "Remove", onPress: () => remove(view.name) })] })] : [];
      const attention = [
        ...view.isOn ? [] : [Banner({ tone: "warning", children: "Off: Claude Code does not load it." })],
        ...view.pendingSteps.length === 0 ? [] : [Banner({ tone: "warning", children: `Needs setup: ${view.pendingSteps.join(", ")}`, actions: [filledButton({ key: "finish", variant: "primary", label: "Finish setup", onPress: () => finishSetup(view) })] })]
      ];
      const inner = columns - panelColumns * 2;
      const about = [view.version, view.description].filter((part) => part !== undefined && part !== "").join(" · ");
      const sections = [
        ...settingsViewsOf(view).map((each) => section(`${viewSection}${each.id}`, each.title, parts.element(view.name, each.id, viewParams, inner, isFocused, surface) ?? Text({ dimColor: true, children: "Drawing…" }))),
        ...isCmod || view.options.length === 0 ? [] : [section("options", "Options", Box({ flexDirection: "column", gap: 1, children: optionRows(view) }))],
        ...view.hotkeys.length === 0 ? [] : [section("hotkeys", "Hotkeys", Box({ flexDirection: "column", gap: 1, children: hotkeyRows(view) }))],
        ...isCmod ? [section("widgets", "Widgets", widgetsLayout(mod, widgets)), section("log", "Log", failuresLog()), section("preferences", "Preferences", Box({ flexDirection: "column", gap: 1, children: preferences() }))] : [],
        ...view.changelog.length === 0 ? [] : [section("changelog", "Changelog", Box({ flexDirection: "column", gap: 1, children: changes(view) }))]
      ];
      return Box({
        flexDirection: "column",
        gap: 1,
        children: [
          Button({ plain: true, dimColor: true, key: "back", label: "← All mods", onPress: () => select(null) }),
          Panel({
            title: view.name,
            ...about === "" ? {} : { description: about },
            ...actions === undefined ? {} : { actions },
            children: Box({ flexDirection: "column", gap: 1, children: [...facts.map((fact) => Text({ dimColor: true, wrap: "wrap", children: fact })), ...removal, ...attention, ...notice === null ? [] : [Text({ dimColor: true, wrap: "wrap", children: notice })], ...sections] })
          })
        ]
      });
    };
    const modList = (views) => {
      const { notice } = mod.state.session;
      const toneOf = (each) => !each.isOn ? { tone: "off" } : each.pendingSteps.length > 0 ? { tone: "warning" } : {};
      return Box({
        flexDirection: "column",
        gap: 1,
        children: [
          ...notice === null ? [] : [Text({ dimColor: true, wrap: "wrap", children: notice })],
          List({ label: "Mods", children: views.map((each) => ListItem({ key: `mod:${each.name}`, label: each.name, ...each.isOn ? each.version === "" ? {} : { description: each.version } : { description: "off" }, ...toneOf(each), onPress: () => select(each.name) })) })
        ]
      });
    };
    return {
      draw(columns, isFocused, surface) {
        const { views } = mod.state.memory;
        if (views.length === 0)
          return Text({ dimColor: true, children: mod.state.session.notice ?? "Reading your mods…" });
        if (isStale && isShown())
          fillAll();
        const view = selectedView();
        return view === undefined ? modList(views) : detail(view, columns, isFocused, surface);
      },
      refresh,
      shownView() {
        const view = selectedView();
        const first = view === undefined ? undefined : settingsViewsOf(view)[0];
        return view === undefined || first === undefined ? undefined : { mod: view.name, id: first.id };
      },
      closeView(name, shown) {
        const view = selectedView();
        if (view === undefined || view.name !== name || !settingsViewsOf(view).some((each) => each.id === shown))
          return false;
        mod.state.session.viewParams = null;
        return true;
      },
      async show(name, section, params) {
        await refresh();
        const view = mod.state.memory.views.find((each) => each.name === name);
        if (view === undefined)
          throw new Error(`${name} is not a mod cmod set up.`);
        mod.state.session.selected = name;
        mod.state.memory.removing = null;
        mod.state.session.viewParams = section?.startsWith(viewSection) === true ? params ?? null : null;
        if (section === undefined)
          return;
        const shown = view.changelog.some(({ version }) => version === view.version) ? view.version : unreleased;
        await pane.scrollTo({ key: section === "changelog" ? `changelog:${shown}` : `section:${section}` }, { block: "start" });
      }
    };
  };
}
// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/agents.ts
var forkType = "fork";
var builtInType = "general-purpose";
function routeAgents(mod) {
  sessions.current.beforeToolCall({ name: "Agent" }, async (call) => {
    const { input } = call;
    const { isHeadless } = sessions.current;
    const { transcriptPath } = await engineOf(mod).claude.session.info();
    if (isHeadless || input["run_in_background"] === false || input["name"] !== undefined || input["isolation"] !== undefined)
      return;
    if (!(await readPreferences(mod)).runsAgentsAsSessions)
      return;
    const title = typeof input["description"] === "string" && input["description"].trim() !== "" ? input["description"].trim() : "Agent";
    const prompt = typeof input["prompt"] === "string" ? input["prompt"] : "";
    const type = typeof input["subagent_type"] === "string" ? input["subagent_type"] : undefined;
    const model = typeof input["model"] === "string" ? { model: input["model"] } : {};
    const parent = sessions.current.id;
    const started = await sessions.start(type === forkType ? { title, prompt, parent, fork: { source: parent } } : { title, prompt, parent, ...type === undefined || type === builtInType ? {} : { agentType: type }, ...model });
    const short = started.id.slice(0, 8);
    return {
      result: { status: "async_launched", agentId: started.id, description: title, prompt, outputFile: ot(at(transcriptPath), `${started.id}.jsonl`), canReadOutputFile: false, canContinueAgent: false },
      note: [
        `"${title}" runs as the background Claude Code session ${started.id}, which keeps running after this session ends. Its answer arrives as a message from that session, so go on with other work until it does.`,
        `Message it with \`cmod sessions send ${short} <text>\`, read it with \`cmod sessions read messages ${short}\`, and stop it with \`cmod sessions end ${short}\`.`
      ].join(`

`)
    };
  });
}

// node_modules/@cmodjs/core/vendor-markdown.js
var tr2 = Object.defineProperty;
var er2 = (t) => t;
function nr2(t, n) {
  this[t] = er2.bind(null, n);
}
var rr2 = (t, n) => {
  for (var e in n)
    tr2(t, e, { get: n[e], enumerable: true, configurable: true, set: nr2.bind(n, e) });
};
var Se2 = {};
rr2(Se2, { attentionMarkers: () => Si, contentInitial: () => di, disable: () => Ei, document: () => gi, flow: () => xi, flowInitial: () => ki, insideSpan: () => yi, string: () => bi, text: () => wi });
var ir2 = {};
function Wt(t, n) {
  let e = n || ir2, r = typeof e.includeImageAlt === "boolean" ? e.includeImageAlt : true, o = typeof e.includeHtml === "boolean" ? e.includeHtml : true;
  return tn(t, r, o);
}
function tn(t, n, e) {
  if (or2(t)) {
    if ("value" in t)
      return t.type === "html" && !e ? "" : t.value;
    if (n && "alt" in t && t.alt)
      return t.alt;
    if ("children" in t)
      return $e(t.children, n, e);
  }
  if (Array.isArray(t))
    return $e(t, n, e);
  return "";
}
function $e(t, n, e) {
  let r = [], o = -1;
  while (++o < t.length)
    r[o] = tn(t[o], n, e);
  return r.join("");
}
function or2(t) {
  return Boolean(t && typeof t === "object");
}
var ue = { AElig: "Æ", AMP: "&", Aacute: "Á", Abreve: "Ă", Acirc: "Â", Acy: "А", Afr: "\uD835\uDD04", Agrave: "À", Alpha: "Α", Amacr: "Ā", And: "⩓", Aogon: "Ą", Aopf: "\uD835\uDD38", ApplyFunction: "⁡", Aring: "Å", Ascr: "\uD835\uDC9C", Assign: "≔", Atilde: "Ã", Auml: "Ä", Backslash: "∖", Barv: "⫧", Barwed: "⌆", Bcy: "Б", Because: "∵", Bernoullis: "ℬ", Beta: "Β", Bfr: "\uD835\uDD05", Bopf: "\uD835\uDD39", Breve: "˘", Bscr: "ℬ", Bumpeq: "≎", CHcy: "Ч", COPY: "©", Cacute: "Ć", Cap: "⋒", CapitalDifferentialD: "ⅅ", Cayleys: "ℭ", Ccaron: "Č", Ccedil: "Ç", Ccirc: "Ĉ", Cconint: "∰", Cdot: "Ċ", Cedilla: "¸", CenterDot: "·", Cfr: "ℭ", Chi: "Χ", CircleDot: "⊙", CircleMinus: "⊖", CirclePlus: "⊕", CircleTimes: "⊗", ClockwiseContourIntegral: "∲", CloseCurlyDoubleQuote: "”", CloseCurlyQuote: "’", Colon: "∷", Colone: "⩴", Congruent: "≡", Conint: "∯", ContourIntegral: "∮", Copf: "ℂ", Coproduct: "∐", CounterClockwiseContourIntegral: "∳", Cross: "⨯", Cscr: "\uD835\uDC9E", Cup: "⋓", CupCap: "≍", DD: "ⅅ", DDotrahd: "⤑", DJcy: "Ђ", DScy: "Ѕ", DZcy: "Џ", Dagger: "‡", Darr: "↡", Dashv: "⫤", Dcaron: "Ď", Dcy: "Д", Del: "∇", Delta: "Δ", Dfr: "\uD835\uDD07", DiacriticalAcute: "´", DiacriticalDot: "˙", DiacriticalDoubleAcute: "˝", DiacriticalGrave: "`", DiacriticalTilde: "˜", Diamond: "⋄", DifferentialD: "ⅆ", Dopf: "\uD835\uDD3B", Dot: "¨", DotDot: "⃜", DotEqual: "≐", DoubleContourIntegral: "∯", DoubleDot: "¨", DoubleDownArrow: "⇓", DoubleLeftArrow: "⇐", DoubleLeftRightArrow: "⇔", DoubleLeftTee: "⫤", DoubleLongLeftArrow: "⟸", DoubleLongLeftRightArrow: "⟺", DoubleLongRightArrow: "⟹", DoubleRightArrow: "⇒", DoubleRightTee: "⊨", DoubleUpArrow: "⇑", DoubleUpDownArrow: "⇕", DoubleVerticalBar: "∥", DownArrow: "↓", DownArrowBar: "⤓", DownArrowUpArrow: "⇵", DownBreve: "̑", DownLeftRightVector: "⥐", DownLeftTeeVector: "⥞", DownLeftVector: "↽", DownLeftVectorBar: "⥖", DownRightTeeVector: "⥟", DownRightVector: "⇁", DownRightVectorBar: "⥗", DownTee: "⊤", DownTeeArrow: "↧", Downarrow: "⇓", Dscr: "\uD835\uDC9F", Dstrok: "Đ", ENG: "Ŋ", ETH: "Ð", Eacute: "É", Ecaron: "Ě", Ecirc: "Ê", Ecy: "Э", Edot: "Ė", Efr: "\uD835\uDD08", Egrave: "È", Element: "∈", Emacr: "Ē", EmptySmallSquare: "◻", EmptyVerySmallSquare: "▫", Eogon: "Ę", Eopf: "\uD835\uDD3C", Epsilon: "Ε", Equal: "⩵", EqualTilde: "≂", Equilibrium: "⇌", Escr: "ℰ", Esim: "⩳", Eta: "Η", Euml: "Ë", Exists: "∃", ExponentialE: "ⅇ", Fcy: "Ф", Ffr: "\uD835\uDD09", FilledSmallSquare: "◼", FilledVerySmallSquare: "▪", Fopf: "\uD835\uDD3D", ForAll: "∀", Fouriertrf: "ℱ", Fscr: "ℱ", GJcy: "Ѓ", GT: ">", Gamma: "Γ", Gammad: "Ϝ", Gbreve: "Ğ", Gcedil: "Ģ", Gcirc: "Ĝ", Gcy: "Г", Gdot: "Ġ", Gfr: "\uD835\uDD0A", Gg: "⋙", Gopf: "\uD835\uDD3E", GreaterEqual: "≥", GreaterEqualLess: "⋛", GreaterFullEqual: "≧", GreaterGreater: "⪢", GreaterLess: "≷", GreaterSlantEqual: "⩾", GreaterTilde: "≳", Gscr: "\uD835\uDCA2", Gt: "≫", HARDcy: "Ъ", Hacek: "ˇ", Hat: "^", Hcirc: "Ĥ", Hfr: "ℌ", HilbertSpace: "ℋ", Hopf: "ℍ", HorizontalLine: "─", Hscr: "ℋ", Hstrok: "Ħ", HumpDownHump: "≎", HumpEqual: "≏", IEcy: "Е", IJlig: "Ĳ", IOcy: "Ё", Iacute: "Í", Icirc: "Î", Icy: "И", Idot: "İ", Ifr: "ℑ", Igrave: "Ì", Im: "ℑ", Imacr: "Ī", ImaginaryI: "ⅈ", Implies: "⇒", Int: "∬", Integral: "∫", Intersection: "⋂", InvisibleComma: "⁣", InvisibleTimes: "⁢", Iogon: "Į", Iopf: "\uD835\uDD40", Iota: "Ι", Iscr: "ℐ", Itilde: "Ĩ", Iukcy: "І", Iuml: "Ï", Jcirc: "Ĵ", Jcy: "Й", Jfr: "\uD835\uDD0D", Jopf: "\uD835\uDD41", Jscr: "\uD835\uDCA5", Jsercy: "Ј", Jukcy: "Є", KHcy: "Х", KJcy: "Ќ", Kappa: "Κ", Kcedil: "Ķ", Kcy: "К", Kfr: "\uD835\uDD0E", Kopf: "\uD835\uDD42", Kscr: "\uD835\uDCA6", LJcy: "Љ", LT: "<", Lacute: "Ĺ", Lambda: "Λ", Lang: "⟪", Laplacetrf: "ℒ", Larr: "↞", Lcaron: "Ľ", Lcedil: "Ļ", Lcy: "Л", LeftAngleBracket: "⟨", LeftArrow: "←", LeftArrowBar: "⇤", LeftArrowRightArrow: "⇆", LeftCeiling: "⌈", LeftDoubleBracket: "⟦", LeftDownTeeVector: "⥡", LeftDownVector: "⇃", LeftDownVectorBar: "⥙", LeftFloor: "⌊", LeftRightArrow: "↔", LeftRightVector: "⥎", LeftTee: "⊣", LeftTeeArrow: "↤", LeftTeeVector: "⥚", LeftTriangle: "⊲", LeftTriangleBar: "⧏", LeftTriangleEqual: "⊴", LeftUpDownVector: "⥑", LeftUpTeeVector: "⥠", LeftUpVector: "↿", LeftUpVectorBar: "⥘", LeftVector: "↼", LeftVectorBar: "⥒", Leftarrow: "⇐", Leftrightarrow: "⇔", LessEqualGreater: "⋚", LessFullEqual: "≦", LessGreater: "≶", LessLess: "⪡", LessSlantEqual: "⩽", LessTilde: "≲", Lfr: "\uD835\uDD0F", Ll: "⋘", Lleftarrow: "⇚", Lmidot: "Ŀ", LongLeftArrow: "⟵", LongLeftRightArrow: "⟷", LongRightArrow: "⟶", Longleftarrow: "⟸", Longleftrightarrow: "⟺", Longrightarrow: "⟹", Lopf: "\uD835\uDD43", LowerLeftArrow: "↙", LowerRightArrow: "↘", Lscr: "ℒ", Lsh: "↰", Lstrok: "Ł", Lt: "≪", Map: "⤅", Mcy: "М", MediumSpace: " ", Mellintrf: "ℳ", Mfr: "\uD835\uDD10", MinusPlus: "∓", Mopf: "\uD835\uDD44", Mscr: "ℳ", Mu: "Μ", NJcy: "Њ", Nacute: "Ń", Ncaron: "Ň", Ncedil: "Ņ", Ncy: "Н", NegativeMediumSpace: "​", NegativeThickSpace: "​", NegativeThinSpace: "​", NegativeVeryThinSpace: "​", NestedGreaterGreater: "≫", NestedLessLess: "≪", NewLine: `
`, Nfr: "\uD835\uDD11", NoBreak: "⁠", NonBreakingSpace: " ", Nopf: "ℕ", Not: "⫬", NotCongruent: "≢", NotCupCap: "≭", NotDoubleVerticalBar: "∦", NotElement: "∉", NotEqual: "≠", NotEqualTilde: "≂̸", NotExists: "∄", NotGreater: "≯", NotGreaterEqual: "≱", NotGreaterFullEqual: "≧̸", NotGreaterGreater: "≫̸", NotGreaterLess: "≹", NotGreaterSlantEqual: "⩾̸", NotGreaterTilde: "≵", NotHumpDownHump: "≎̸", NotHumpEqual: "≏̸", NotLeftTriangle: "⋪", NotLeftTriangleBar: "⧏̸", NotLeftTriangleEqual: "⋬", NotLess: "≮", NotLessEqual: "≰", NotLessGreater: "≸", NotLessLess: "≪̸", NotLessSlantEqual: "⩽̸", NotLessTilde: "≴", NotNestedGreaterGreater: "⪢̸", NotNestedLessLess: "⪡̸", NotPrecedes: "⊀", NotPrecedesEqual: "⪯̸", NotPrecedesSlantEqual: "⋠", NotReverseElement: "∌", NotRightTriangle: "⋫", NotRightTriangleBar: "⧐̸", NotRightTriangleEqual: "⋭", NotSquareSubset: "⊏̸", NotSquareSubsetEqual: "⋢", NotSquareSuperset: "⊐̸", NotSquareSupersetEqual: "⋣", NotSubset: "⊂⃒", NotSubsetEqual: "⊈", NotSucceeds: "⊁", NotSucceedsEqual: "⪰̸", NotSucceedsSlantEqual: "⋡", NotSucceedsTilde: "≿̸", NotSuperset: "⊃⃒", NotSupersetEqual: "⊉", NotTilde: "≁", NotTildeEqual: "≄", NotTildeFullEqual: "≇", NotTildeTilde: "≉", NotVerticalBar: "∤", Nscr: "\uD835\uDCA9", Ntilde: "Ñ", Nu: "Ν", OElig: "Œ", Oacute: "Ó", Ocirc: "Ô", Ocy: "О", Odblac: "Ő", Ofr: "\uD835\uDD12", Ograve: "Ò", Omacr: "Ō", Omega: "Ω", Omicron: "Ο", Oopf: "\uD835\uDD46", OpenCurlyDoubleQuote: "“", OpenCurlyQuote: "‘", Or: "⩔", Oscr: "\uD835\uDCAA", Oslash: "Ø", Otilde: "Õ", Otimes: "⨷", Ouml: "Ö", OverBar: "‾", OverBrace: "⏞", OverBracket: "⎴", OverParenthesis: "⏜", PartialD: "∂", Pcy: "П", Pfr: "\uD835\uDD13", Phi: "Φ", Pi: "Π", PlusMinus: "±", Poincareplane: "ℌ", Popf: "ℙ", Pr: "⪻", Precedes: "≺", PrecedesEqual: "⪯", PrecedesSlantEqual: "≼", PrecedesTilde: "≾", Prime: "″", Product: "∏", Proportion: "∷", Proportional: "∝", Pscr: "\uD835\uDCAB", Psi: "Ψ", QUOT: '"', Qfr: "\uD835\uDD14", Qopf: "ℚ", Qscr: "\uD835\uDCAC", RBarr: "⤐", REG: "®", Racute: "Ŕ", Rang: "⟫", Rarr: "↠", Rarrtl: "⤖", Rcaron: "Ř", Rcedil: "Ŗ", Rcy: "Р", Re: "ℜ", ReverseElement: "∋", ReverseEquilibrium: "⇋", ReverseUpEquilibrium: "⥯", Rfr: "ℜ", Rho: "Ρ", RightAngleBracket: "⟩", RightArrow: "→", RightArrowBar: "⇥", RightArrowLeftArrow: "⇄", RightCeiling: "⌉", RightDoubleBracket: "⟧", RightDownTeeVector: "⥝", RightDownVector: "⇂", RightDownVectorBar: "⥕", RightFloor: "⌋", RightTee: "⊢", RightTeeArrow: "↦", RightTeeVector: "⥛", RightTriangle: "⊳", RightTriangleBar: "⧐", RightTriangleEqual: "⊵", RightUpDownVector: "⥏", RightUpTeeVector: "⥜", RightUpVector: "↾", RightUpVectorBar: "⥔", RightVector: "⇀", RightVectorBar: "⥓", Rightarrow: "⇒", Ropf: "ℝ", RoundImplies: "⥰", Rrightarrow: "⇛", Rscr: "ℛ", Rsh: "↱", RuleDelayed: "⧴", SHCHcy: "Щ", SHcy: "Ш", SOFTcy: "Ь", Sacute: "Ś", Sc: "⪼", Scaron: "Š", Scedil: "Ş", Scirc: "Ŝ", Scy: "С", Sfr: "\uD835\uDD16", ShortDownArrow: "↓", ShortLeftArrow: "←", ShortRightArrow: "→", ShortUpArrow: "↑", Sigma: "Σ", SmallCircle: "∘", Sopf: "\uD835\uDD4A", Sqrt: "√", Square: "□", SquareIntersection: "⊓", SquareSubset: "⊏", SquareSubsetEqual: "⊑", SquareSuperset: "⊐", SquareSupersetEqual: "⊒", SquareUnion: "⊔", Sscr: "\uD835\uDCAE", Star: "⋆", Sub: "⋐", Subset: "⋐", SubsetEqual: "⊆", Succeeds: "≻", SucceedsEqual: "⪰", SucceedsSlantEqual: "≽", SucceedsTilde: "≿", SuchThat: "∋", Sum: "∑", Sup: "⋑", Superset: "⊃", SupersetEqual: "⊇", Supset: "⋑", THORN: "Þ", TRADE: "™", TSHcy: "Ћ", TScy: "Ц", Tab: "\t", Tau: "Τ", Tcaron: "Ť", Tcedil: "Ţ", Tcy: "Т", Tfr: "\uD835\uDD17", Therefore: "∴", Theta: "Θ", ThickSpace: "  ", ThinSpace: " ", Tilde: "∼", TildeEqual: "≃", TildeFullEqual: "≅", TildeTilde: "≈", Topf: "\uD835\uDD4B", TripleDot: "⃛", Tscr: "\uD835\uDCAF", Tstrok: "Ŧ", Uacute: "Ú", Uarr: "↟", Uarrocir: "⥉", Ubrcy: "Ў", Ubreve: "Ŭ", Ucirc: "Û", Ucy: "У", Udblac: "Ű", Ufr: "\uD835\uDD18", Ugrave: "Ù", Umacr: "Ū", UnderBar: "_", UnderBrace: "⏟", UnderBracket: "⎵", UnderParenthesis: "⏝", Union: "⋃", UnionPlus: "⊎", Uogon: "Ų", Uopf: "\uD835\uDD4C", UpArrow: "↑", UpArrowBar: "⤒", UpArrowDownArrow: "⇅", UpDownArrow: "↕", UpEquilibrium: "⥮", UpTee: "⊥", UpTeeArrow: "↥", Uparrow: "⇑", Updownarrow: "⇕", UpperLeftArrow: "↖", UpperRightArrow: "↗", Upsi: "ϒ", Upsilon: "Υ", Uring: "Ů", Uscr: "\uD835\uDCB0", Utilde: "Ũ", Uuml: "Ü", VDash: "⊫", Vbar: "⫫", Vcy: "В", Vdash: "⊩", Vdashl: "⫦", Vee: "⋁", Verbar: "‖", Vert: "‖", VerticalBar: "∣", VerticalLine: "|", VerticalSeparator: "❘", VerticalTilde: "≀", VeryThinSpace: " ", Vfr: "\uD835\uDD19", Vopf: "\uD835\uDD4D", Vscr: "\uD835\uDCB1", Vvdash: "⊪", Wcirc: "Ŵ", Wedge: "⋀", Wfr: "\uD835\uDD1A", Wopf: "\uD835\uDD4E", Wscr: "\uD835\uDCB2", Xfr: "\uD835\uDD1B", Xi: "Ξ", Xopf: "\uD835\uDD4F", Xscr: "\uD835\uDCB3", YAcy: "Я", YIcy: "Ї", YUcy: "Ю", Yacute: "Ý", Ycirc: "Ŷ", Ycy: "Ы", Yfr: "\uD835\uDD1C", Yopf: "\uD835\uDD50", Yscr: "\uD835\uDCB4", Yuml: "Ÿ", ZHcy: "Ж", Zacute: "Ź", Zcaron: "Ž", Zcy: "З", Zdot: "Ż", ZeroWidthSpace: "​", Zeta: "Ζ", Zfr: "ℨ", Zopf: "ℤ", Zscr: "\uD835\uDCB5", aacute: "á", abreve: "ă", ac: "∾", acE: "∾̳", acd: "∿", acirc: "â", acute: "´", acy: "а", aelig: "æ", af: "⁡", afr: "\uD835\uDD1E", agrave: "à", alefsym: "ℵ", aleph: "ℵ", alpha: "α", amacr: "ā", amalg: "⨿", amp: "&", and: "∧", andand: "⩕", andd: "⩜", andslope: "⩘", andv: "⩚", ang: "∠", ange: "⦤", angle: "∠", angmsd: "∡", angmsdaa: "⦨", angmsdab: "⦩", angmsdac: "⦪", angmsdad: "⦫", angmsdae: "⦬", angmsdaf: "⦭", angmsdag: "⦮", angmsdah: "⦯", angrt: "∟", angrtvb: "⊾", angrtvbd: "⦝", angsph: "∢", angst: "Å", angzarr: "⍼", aogon: "ą", aopf: "\uD835\uDD52", ap: "≈", apE: "⩰", apacir: "⩯", ape: "≊", apid: "≋", apos: "'", approx: "≈", approxeq: "≊", aring: "å", ascr: "\uD835\uDCB6", ast: "*", asymp: "≈", asympeq: "≍", atilde: "ã", auml: "ä", awconint: "∳", awint: "⨑", bNot: "⫭", backcong: "≌", backepsilon: "϶", backprime: "‵", backsim: "∽", backsimeq: "⋍", barvee: "⊽", barwed: "⌅", barwedge: "⌅", bbrk: "⎵", bbrktbrk: "⎶", bcong: "≌", bcy: "б", bdquo: "„", becaus: "∵", because: "∵", bemptyv: "⦰", bepsi: "϶", bernou: "ℬ", beta: "β", beth: "ℶ", between: "≬", bfr: "\uD835\uDD1F", bigcap: "⋂", bigcirc: "◯", bigcup: "⋃", bigodot: "⨀", bigoplus: "⨁", bigotimes: "⨂", bigsqcup: "⨆", bigstar: "★", bigtriangledown: "▽", bigtriangleup: "△", biguplus: "⨄", bigvee: "⋁", bigwedge: "⋀", bkarow: "⤍", blacklozenge: "⧫", blacksquare: "▪", blacktriangle: "▴", blacktriangledown: "▾", blacktriangleleft: "◂", blacktriangleright: "▸", blank: "␣", blk12: "▒", blk14: "░", blk34: "▓", block: "█", bne: "=⃥", bnequiv: "≡⃥", bnot: "⌐", bopf: "\uD835\uDD53", bot: "⊥", bottom: "⊥", bowtie: "⋈", boxDL: "╗", boxDR: "╔", boxDl: "╖", boxDr: "╓", boxH: "═", boxHD: "╦", boxHU: "╩", boxHd: "╤", boxHu: "╧", boxUL: "╝", boxUR: "╚", boxUl: "╜", boxUr: "╙", boxV: "║", boxVH: "╬", boxVL: "╣", boxVR: "╠", boxVh: "╫", boxVl: "╢", boxVr: "╟", boxbox: "⧉", boxdL: "╕", boxdR: "╒", boxdl: "┐", boxdr: "┌", boxh: "─", boxhD: "╥", boxhU: "╨", boxhd: "┬", boxhu: "┴", boxminus: "⊟", boxplus: "⊞", boxtimes: "⊠", boxuL: "╛", boxuR: "╘", boxul: "┘", boxur: "└", boxv: "│", boxvH: "╪", boxvL: "╡", boxvR: "╞", boxvh: "┼", boxvl: "┤", boxvr: "├", bprime: "‵", breve: "˘", brvbar: "¦", bscr: "\uD835\uDCB7", bsemi: "⁏", bsim: "∽", bsime: "⋍", bsol: "\\", bsolb: "⧅", bsolhsub: "⟈", bull: "•", bullet: "•", bump: "≎", bumpE: "⪮", bumpe: "≏", bumpeq: "≏", cacute: "ć", cap: "∩", capand: "⩄", capbrcup: "⩉", capcap: "⩋", capcup: "⩇", capdot: "⩀", caps: "∩︀", caret: "⁁", caron: "ˇ", ccaps: "⩍", ccaron: "č", ccedil: "ç", ccirc: "ĉ", ccups: "⩌", ccupssm: "⩐", cdot: "ċ", cedil: "¸", cemptyv: "⦲", cent: "¢", centerdot: "·", cfr: "\uD835\uDD20", chcy: "ч", check: "✓", checkmark: "✓", chi: "χ", cir: "○", cirE: "⧃", circ: "ˆ", circeq: "≗", circlearrowleft: "↺", circlearrowright: "↻", circledR: "®", circledS: "Ⓢ", circledast: "⊛", circledcirc: "⊚", circleddash: "⊝", cire: "≗", cirfnint: "⨐", cirmid: "⫯", cirscir: "⧂", clubs: "♣", clubsuit: "♣", colon: ":", colone: "≔", coloneq: "≔", comma: ",", commat: "@", comp: "∁", compfn: "∘", complement: "∁", complexes: "ℂ", cong: "≅", congdot: "⩭", conint: "∮", copf: "\uD835\uDD54", coprod: "∐", copy: "©", copysr: "℗", crarr: "↵", cross: "✗", cscr: "\uD835\uDCB8", csub: "⫏", csube: "⫑", csup: "⫐", csupe: "⫒", ctdot: "⋯", cudarrl: "⤸", cudarrr: "⤵", cuepr: "⋞", cuesc: "⋟", cularr: "↶", cularrp: "⤽", cup: "∪", cupbrcap: "⩈", cupcap: "⩆", cupcup: "⩊", cupdot: "⊍", cupor: "⩅", cups: "∪︀", curarr: "↷", curarrm: "⤼", curlyeqprec: "⋞", curlyeqsucc: "⋟", curlyvee: "⋎", curlywedge: "⋏", curren: "¤", curvearrowleft: "↶", curvearrowright: "↷", cuvee: "⋎", cuwed: "⋏", cwconint: "∲", cwint: "∱", cylcty: "⌭", dArr: "⇓", dHar: "⥥", dagger: "†", daleth: "ℸ", darr: "↓", dash: "‐", dashv: "⊣", dbkarow: "⤏", dblac: "˝", dcaron: "ď", dcy: "д", dd: "ⅆ", ddagger: "‡", ddarr: "⇊", ddotseq: "⩷", deg: "°", delta: "δ", demptyv: "⦱", dfisht: "⥿", dfr: "\uD835\uDD21", dharl: "⇃", dharr: "⇂", diam: "⋄", diamond: "⋄", diamondsuit: "♦", diams: "♦", die: "¨", digamma: "ϝ", disin: "⋲", div: "÷", divide: "÷", divideontimes: "⋇", divonx: "⋇", djcy: "ђ", dlcorn: "⌞", dlcrop: "⌍", dollar: "$", dopf: "\uD835\uDD55", dot: "˙", doteq: "≐", doteqdot: "≑", dotminus: "∸", dotplus: "∔", dotsquare: "⊡", doublebarwedge: "⌆", downarrow: "↓", downdownarrows: "⇊", downharpoonleft: "⇃", downharpoonright: "⇂", drbkarow: "⤐", drcorn: "⌟", drcrop: "⌌", dscr: "\uD835\uDCB9", dscy: "ѕ", dsol: "⧶", dstrok: "đ", dtdot: "⋱", dtri: "▿", dtrif: "▾", duarr: "⇵", duhar: "⥯", dwangle: "⦦", dzcy: "џ", dzigrarr: "⟿", eDDot: "⩷", eDot: "≑", eacute: "é", easter: "⩮", ecaron: "ě", ecir: "≖", ecirc: "ê", ecolon: "≕", ecy: "э", edot: "ė", ee: "ⅇ", efDot: "≒", efr: "\uD835\uDD22", eg: "⪚", egrave: "è", egs: "⪖", egsdot: "⪘", el: "⪙", elinters: "⏧", ell: "ℓ", els: "⪕", elsdot: "⪗", emacr: "ē", empty: "∅", emptyset: "∅", emptyv: "∅", emsp13: " ", emsp14: " ", emsp: " ", eng: "ŋ", ensp: " ", eogon: "ę", eopf: "\uD835\uDD56", epar: "⋕", eparsl: "⧣", eplus: "⩱", epsi: "ε", epsilon: "ε", epsiv: "ϵ", eqcirc: "≖", eqcolon: "≕", eqsim: "≂", eqslantgtr: "⪖", eqslantless: "⪕", equals: "=", equest: "≟", equiv: "≡", equivDD: "⩸", eqvparsl: "⧥", erDot: "≓", erarr: "⥱", escr: "ℯ", esdot: "≐", esim: "≂", eta: "η", eth: "ð", euml: "ë", euro: "€", excl: "!", exist: "∃", expectation: "ℰ", exponentiale: "ⅇ", fallingdotseq: "≒", fcy: "ф", female: "♀", ffilig: "ﬃ", fflig: "ﬀ", ffllig: "ﬄ", ffr: "\uD835\uDD23", filig: "ﬁ", fjlig: "fj", flat: "♭", fllig: "ﬂ", fltns: "▱", fnof: "ƒ", fopf: "\uD835\uDD57", forall: "∀", fork: "⋔", forkv: "⫙", fpartint: "⨍", frac12: "½", frac13: "⅓", frac14: "¼", frac15: "⅕", frac16: "⅙", frac18: "⅛", frac23: "⅔", frac25: "⅖", frac34: "¾", frac35: "⅗", frac38: "⅜", frac45: "⅘", frac56: "⅚", frac58: "⅝", frac78: "⅞", frasl: "⁄", frown: "⌢", fscr: "\uD835\uDCBB", gE: "≧", gEl: "⪌", gacute: "ǵ", gamma: "γ", gammad: "ϝ", gap: "⪆", gbreve: "ğ", gcirc: "ĝ", gcy: "г", gdot: "ġ", ge: "≥", gel: "⋛", geq: "≥", geqq: "≧", geqslant: "⩾", ges: "⩾", gescc: "⪩", gesdot: "⪀", gesdoto: "⪂", gesdotol: "⪄", gesl: "⋛︀", gesles: "⪔", gfr: "\uD835\uDD24", gg: "≫", ggg: "⋙", gimel: "ℷ", gjcy: "ѓ", gl: "≷", glE: "⪒", gla: "⪥", glj: "⪤", gnE: "≩", gnap: "⪊", gnapprox: "⪊", gne: "⪈", gneq: "⪈", gneqq: "≩", gnsim: "⋧", gopf: "\uD835\uDD58", grave: "`", gscr: "ℊ", gsim: "≳", gsime: "⪎", gsiml: "⪐", gt: ">", gtcc: "⪧", gtcir: "⩺", gtdot: "⋗", gtlPar: "⦕", gtquest: "⩼", gtrapprox: "⪆", gtrarr: "⥸", gtrdot: "⋗", gtreqless: "⋛", gtreqqless: "⪌", gtrless: "≷", gtrsim: "≳", gvertneqq: "≩︀", gvnE: "≩︀", hArr: "⇔", hairsp: " ", half: "½", hamilt: "ℋ", hardcy: "ъ", harr: "↔", harrcir: "⥈", harrw: "↭", hbar: "ℏ", hcirc: "ĥ", hearts: "♥", heartsuit: "♥", hellip: "…", hercon: "⊹", hfr: "\uD835\uDD25", hksearow: "⤥", hkswarow: "⤦", hoarr: "⇿", homtht: "∻", hookleftarrow: "↩", hookrightarrow: "↪", hopf: "\uD835\uDD59", horbar: "―", hscr: "\uD835\uDCBD", hslash: "ℏ", hstrok: "ħ", hybull: "⁃", hyphen: "‐", iacute: "í", ic: "⁣", icirc: "î", icy: "и", iecy: "е", iexcl: "¡", iff: "⇔", ifr: "\uD835\uDD26", igrave: "ì", ii: "ⅈ", iiiint: "⨌", iiint: "∭", iinfin: "⧜", iiota: "℩", ijlig: "ĳ", imacr: "ī", image: "ℑ", imagline: "ℐ", imagpart: "ℑ", imath: "ı", imof: "⊷", imped: "Ƶ", in: "∈", incare: "℅", infin: "∞", infintie: "⧝", inodot: "ı", int: "∫", intcal: "⊺", integers: "ℤ", intercal: "⊺", intlarhk: "⨗", intprod: "⨼", iocy: "ё", iogon: "į", iopf: "\uD835\uDD5A", iota: "ι", iprod: "⨼", iquest: "¿", iscr: "\uD835\uDCBE", isin: "∈", isinE: "⋹", isindot: "⋵", isins: "⋴", isinsv: "⋳", isinv: "∈", it: "⁢", itilde: "ĩ", iukcy: "і", iuml: "ï", jcirc: "ĵ", jcy: "й", jfr: "\uD835\uDD27", jmath: "ȷ", jopf: "\uD835\uDD5B", jscr: "\uD835\uDCBF", jsercy: "ј", jukcy: "є", kappa: "κ", kappav: "ϰ", kcedil: "ķ", kcy: "к", kfr: "\uD835\uDD28", kgreen: "ĸ", khcy: "х", kjcy: "ќ", kopf: "\uD835\uDD5C", kscr: "\uD835\uDCC0", lAarr: "⇚", lArr: "⇐", lAtail: "⤛", lBarr: "⤎", lE: "≦", lEg: "⪋", lHar: "⥢", lacute: "ĺ", laemptyv: "⦴", lagran: "ℒ", lambda: "λ", lang: "⟨", langd: "⦑", langle: "⟨", lap: "⪅", laquo: "«", larr: "←", larrb: "⇤", larrbfs: "⤟", larrfs: "⤝", larrhk: "↩", larrlp: "↫", larrpl: "⤹", larrsim: "⥳", larrtl: "↢", lat: "⪫", latail: "⤙", late: "⪭", lates: "⪭︀", lbarr: "⤌", lbbrk: "❲", lbrace: "{", lbrack: "[", lbrke: "⦋", lbrksld: "⦏", lbrkslu: "⦍", lcaron: "ľ", lcedil: "ļ", lceil: "⌈", lcub: "{", lcy: "л", ldca: "⤶", ldquo: "“", ldquor: "„", ldrdhar: "⥧", ldrushar: "⥋", ldsh: "↲", le: "≤", leftarrow: "←", leftarrowtail: "↢", leftharpoondown: "↽", leftharpoonup: "↼", leftleftarrows: "⇇", leftrightarrow: "↔", leftrightarrows: "⇆", leftrightharpoons: "⇋", leftrightsquigarrow: "↭", leftthreetimes: "⋋", leg: "⋚", leq: "≤", leqq: "≦", leqslant: "⩽", les: "⩽", lescc: "⪨", lesdot: "⩿", lesdoto: "⪁", lesdotor: "⪃", lesg: "⋚︀", lesges: "⪓", lessapprox: "⪅", lessdot: "⋖", lesseqgtr: "⋚", lesseqqgtr: "⪋", lessgtr: "≶", lesssim: "≲", lfisht: "⥼", lfloor: "⌊", lfr: "\uD835\uDD29", lg: "≶", lgE: "⪑", lhard: "↽", lharu: "↼", lharul: "⥪", lhblk: "▄", ljcy: "љ", ll: "≪", llarr: "⇇", llcorner: "⌞", llhard: "⥫", lltri: "◺", lmidot: "ŀ", lmoust: "⎰", lmoustache: "⎰", lnE: "≨", lnap: "⪉", lnapprox: "⪉", lne: "⪇", lneq: "⪇", lneqq: "≨", lnsim: "⋦", loang: "⟬", loarr: "⇽", lobrk: "⟦", longleftarrow: "⟵", longleftrightarrow: "⟷", longmapsto: "⟼", longrightarrow: "⟶", looparrowleft: "↫", looparrowright: "↬", lopar: "⦅", lopf: "\uD835\uDD5D", loplus: "⨭", lotimes: "⨴", lowast: "∗", lowbar: "_", loz: "◊", lozenge: "◊", lozf: "⧫", lpar: "(", lparlt: "⦓", lrarr: "⇆", lrcorner: "⌟", lrhar: "⇋", lrhard: "⥭", lrm: "‎", lrtri: "⊿", lsaquo: "‹", lscr: "\uD835\uDCC1", lsh: "↰", lsim: "≲", lsime: "⪍", lsimg: "⪏", lsqb: "[", lsquo: "‘", lsquor: "‚", lstrok: "ł", lt: "<", ltcc: "⪦", ltcir: "⩹", ltdot: "⋖", lthree: "⋋", ltimes: "⋉", ltlarr: "⥶", ltquest: "⩻", ltrPar: "⦖", ltri: "◃", ltrie: "⊴", ltrif: "◂", lurdshar: "⥊", luruhar: "⥦", lvertneqq: "≨︀", lvnE: "≨︀", mDDot: "∺", macr: "¯", male: "♂", malt: "✠", maltese: "✠", map: "↦", mapsto: "↦", mapstodown: "↧", mapstoleft: "↤", mapstoup: "↥", marker: "▮", mcomma: "⨩", mcy: "м", mdash: "—", measuredangle: "∡", mfr: "\uD835\uDD2A", mho: "℧", micro: "µ", mid: "∣", midast: "*", midcir: "⫰", middot: "·", minus: "−", minusb: "⊟", minusd: "∸", minusdu: "⨪", mlcp: "⫛", mldr: "…", mnplus: "∓", models: "⊧", mopf: "\uD835\uDD5E", mp: "∓", mscr: "\uD835\uDCC2", mstpos: "∾", mu: "μ", multimap: "⊸", mumap: "⊸", nGg: "⋙̸", nGt: "≫⃒", nGtv: "≫̸", nLeftarrow: "⇍", nLeftrightarrow: "⇎", nLl: "⋘̸", nLt: "≪⃒", nLtv: "≪̸", nRightarrow: "⇏", nVDash: "⊯", nVdash: "⊮", nabla: "∇", nacute: "ń", nang: "∠⃒", nap: "≉", napE: "⩰̸", napid: "≋̸", napos: "ŉ", napprox: "≉", natur: "♮", natural: "♮", naturals: "ℕ", nbsp: " ", nbump: "≎̸", nbumpe: "≏̸", ncap: "⩃", ncaron: "ň", ncedil: "ņ", ncong: "≇", ncongdot: "⩭̸", ncup: "⩂", ncy: "н", ndash: "–", ne: "≠", neArr: "⇗", nearhk: "⤤", nearr: "↗", nearrow: "↗", nedot: "≐̸", nequiv: "≢", nesear: "⤨", nesim: "≂̸", nexist: "∄", nexists: "∄", nfr: "\uD835\uDD2B", ngE: "≧̸", nge: "≱", ngeq: "≱", ngeqq: "≧̸", ngeqslant: "⩾̸", nges: "⩾̸", ngsim: "≵", ngt: "≯", ngtr: "≯", nhArr: "⇎", nharr: "↮", nhpar: "⫲", ni: "∋", nis: "⋼", nisd: "⋺", niv: "∋", njcy: "њ", nlArr: "⇍", nlE: "≦̸", nlarr: "↚", nldr: "‥", nle: "≰", nleftarrow: "↚", nleftrightarrow: "↮", nleq: "≰", nleqq: "≦̸", nleqslant: "⩽̸", nles: "⩽̸", nless: "≮", nlsim: "≴", nlt: "≮", nltri: "⋪", nltrie: "⋬", nmid: "∤", nopf: "\uD835\uDD5F", not: "¬", notin: "∉", notinE: "⋹̸", notindot: "⋵̸", notinva: "∉", notinvb: "⋷", notinvc: "⋶", notni: "∌", notniva: "∌", notnivb: "⋾", notnivc: "⋽", npar: "∦", nparallel: "∦", nparsl: "⫽⃥", npart: "∂̸", npolint: "⨔", npr: "⊀", nprcue: "⋠", npre: "⪯̸", nprec: "⊀", npreceq: "⪯̸", nrArr: "⇏", nrarr: "↛", nrarrc: "⤳̸", nrarrw: "↝̸", nrightarrow: "↛", nrtri: "⋫", nrtrie: "⋭", nsc: "⊁", nsccue: "⋡", nsce: "⪰̸", nscr: "\uD835\uDCC3", nshortmid: "∤", nshortparallel: "∦", nsim: "≁", nsime: "≄", nsimeq: "≄", nsmid: "∤", nspar: "∦", nsqsube: "⋢", nsqsupe: "⋣", nsub: "⊄", nsubE: "⫅̸", nsube: "⊈", nsubset: "⊂⃒", nsubseteq: "⊈", nsubseteqq: "⫅̸", nsucc: "⊁", nsucceq: "⪰̸", nsup: "⊅", nsupE: "⫆̸", nsupe: "⊉", nsupset: "⊃⃒", nsupseteq: "⊉", nsupseteqq: "⫆̸", ntgl: "≹", ntilde: "ñ", ntlg: "≸", ntriangleleft: "⋪", ntrianglelefteq: "⋬", ntriangleright: "⋫", ntrianglerighteq: "⋭", nu: "ν", num: "#", numero: "№", numsp: " ", nvDash: "⊭", nvHarr: "⤄", nvap: "≍⃒", nvdash: "⊬", nvge: "≥⃒", nvgt: ">⃒", nvinfin: "⧞", nvlArr: "⤂", nvle: "≤⃒", nvlt: "<⃒", nvltrie: "⊴⃒", nvrArr: "⤃", nvrtrie: "⊵⃒", nvsim: "∼⃒", nwArr: "⇖", nwarhk: "⤣", nwarr: "↖", nwarrow: "↖", nwnear: "⤧", oS: "Ⓢ", oacute: "ó", oast: "⊛", ocir: "⊚", ocirc: "ô", ocy: "о", odash: "⊝", odblac: "ő", odiv: "⨸", odot: "⊙", odsold: "⦼", oelig: "œ", ofcir: "⦿", ofr: "\uD835\uDD2C", ogon: "˛", ograve: "ò", ogt: "⧁", ohbar: "⦵", ohm: "Ω", oint: "∮", olarr: "↺", olcir: "⦾", olcross: "⦻", oline: "‾", olt: "⧀", omacr: "ō", omega: "ω", omicron: "ο", omid: "⦶", ominus: "⊖", oopf: "\uD835\uDD60", opar: "⦷", operp: "⦹", oplus: "⊕", or: "∨", orarr: "↻", ord: "⩝", order: "ℴ", orderof: "ℴ", ordf: "ª", ordm: "º", origof: "⊶", oror: "⩖", orslope: "⩗", orv: "⩛", oscr: "ℴ", oslash: "ø", osol: "⊘", otilde: "õ", otimes: "⊗", otimesas: "⨶", ouml: "ö", ovbar: "⌽", par: "∥", para: "¶", parallel: "∥", parsim: "⫳", parsl: "⫽", part: "∂", pcy: "п", percnt: "%", period: ".", permil: "‰", perp: "⊥", pertenk: "‱", pfr: "\uD835\uDD2D", phi: "φ", phiv: "ϕ", phmmat: "ℳ", phone: "☎", pi: "π", pitchfork: "⋔", piv: "ϖ", planck: "ℏ", planckh: "ℎ", plankv: "ℏ", plus: "+", plusacir: "⨣", plusb: "⊞", pluscir: "⨢", plusdo: "∔", plusdu: "⨥", pluse: "⩲", plusmn: "±", plussim: "⨦", plustwo: "⨧", pm: "±", pointint: "⨕", popf: "\uD835\uDD61", pound: "£", pr: "≺", prE: "⪳", prap: "⪷", prcue: "≼", pre: "⪯", prec: "≺", precapprox: "⪷", preccurlyeq: "≼", preceq: "⪯", precnapprox: "⪹", precneqq: "⪵", precnsim: "⋨", precsim: "≾", prime: "′", primes: "ℙ", prnE: "⪵", prnap: "⪹", prnsim: "⋨", prod: "∏", profalar: "⌮", profline: "⌒", profsurf: "⌓", prop: "∝", propto: "∝", prsim: "≾", prurel: "⊰", pscr: "\uD835\uDCC5", psi: "ψ", puncsp: " ", qfr: "\uD835\uDD2E", qint: "⨌", qopf: "\uD835\uDD62", qprime: "⁗", qscr: "\uD835\uDCC6", quaternions: "ℍ", quatint: "⨖", quest: "?", questeq: "≟", quot: '"', rAarr: "⇛", rArr: "⇒", rAtail: "⤜", rBarr: "⤏", rHar: "⥤", race: "∽̱", racute: "ŕ", radic: "√", raemptyv: "⦳", rang: "⟩", rangd: "⦒", range: "⦥", rangle: "⟩", raquo: "»", rarr: "→", rarrap: "⥵", rarrb: "⇥", rarrbfs: "⤠", rarrc: "⤳", rarrfs: "⤞", rarrhk: "↪", rarrlp: "↬", rarrpl: "⥅", rarrsim: "⥴", rarrtl: "↣", rarrw: "↝", ratail: "⤚", ratio: "∶", rationals: "ℚ", rbarr: "⤍", rbbrk: "❳", rbrace: "}", rbrack: "]", rbrke: "⦌", rbrksld: "⦎", rbrkslu: "⦐", rcaron: "ř", rcedil: "ŗ", rceil: "⌉", rcub: "}", rcy: "р", rdca: "⤷", rdldhar: "⥩", rdquo: "”", rdquor: "”", rdsh: "↳", real: "ℜ", realine: "ℛ", realpart: "ℜ", reals: "ℝ", rect: "▭", reg: "®", rfisht: "⥽", rfloor: "⌋", rfr: "\uD835\uDD2F", rhard: "⇁", rharu: "⇀", rharul: "⥬", rho: "ρ", rhov: "ϱ", rightarrow: "→", rightarrowtail: "↣", rightharpoondown: "⇁", rightharpoonup: "⇀", rightleftarrows: "⇄", rightleftharpoons: "⇌", rightrightarrows: "⇉", rightsquigarrow: "↝", rightthreetimes: "⋌", ring: "˚", risingdotseq: "≓", rlarr: "⇄", rlhar: "⇌", rlm: "‏", rmoust: "⎱", rmoustache: "⎱", rnmid: "⫮", roang: "⟭", roarr: "⇾", robrk: "⟧", ropar: "⦆", ropf: "\uD835\uDD63", roplus: "⨮", rotimes: "⨵", rpar: ")", rpargt: "⦔", rppolint: "⨒", rrarr: "⇉", rsaquo: "›", rscr: "\uD835\uDCC7", rsh: "↱", rsqb: "]", rsquo: "’", rsquor: "’", rthree: "⋌", rtimes: "⋊", rtri: "▹", rtrie: "⊵", rtrif: "▸", rtriltri: "⧎", ruluhar: "⥨", rx: "℞", sacute: "ś", sbquo: "‚", sc: "≻", scE: "⪴", scap: "⪸", scaron: "š", sccue: "≽", sce: "⪰", scedil: "ş", scirc: "ŝ", scnE: "⪶", scnap: "⪺", scnsim: "⋩", scpolint: "⨓", scsim: "≿", scy: "с", sdot: "⋅", sdotb: "⊡", sdote: "⩦", seArr: "⇘", searhk: "⤥", searr: "↘", searrow: "↘", sect: "§", semi: ";", seswar: "⤩", setminus: "∖", setmn: "∖", sext: "✶", sfr: "\uD835\uDD30", sfrown: "⌢", sharp: "♯", shchcy: "щ", shcy: "ш", shortmid: "∣", shortparallel: "∥", shy: "­", sigma: "σ", sigmaf: "ς", sigmav: "ς", sim: "∼", simdot: "⩪", sime: "≃", simeq: "≃", simg: "⪞", simgE: "⪠", siml: "⪝", simlE: "⪟", simne: "≆", simplus: "⨤", simrarr: "⥲", slarr: "←", smallsetminus: "∖", smashp: "⨳", smeparsl: "⧤", smid: "∣", smile: "⌣", smt: "⪪", smte: "⪬", smtes: "⪬︀", softcy: "ь", sol: "/", solb: "⧄", solbar: "⌿", sopf: "\uD835\uDD64", spades: "♠", spadesuit: "♠", spar: "∥", sqcap: "⊓", sqcaps: "⊓︀", sqcup: "⊔", sqcups: "⊔︀", sqsub: "⊏", sqsube: "⊑", sqsubset: "⊏", sqsubseteq: "⊑", sqsup: "⊐", sqsupe: "⊒", sqsupset: "⊐", sqsupseteq: "⊒", squ: "□", square: "□", squarf: "▪", squf: "▪", srarr: "→", sscr: "\uD835\uDCC8", ssetmn: "∖", ssmile: "⌣", sstarf: "⋆", star: "☆", starf: "★", straightepsilon: "ϵ", straightphi: "ϕ", strns: "¯", sub: "⊂", subE: "⫅", subdot: "⪽", sube: "⊆", subedot: "⫃", submult: "⫁", subnE: "⫋", subne: "⊊", subplus: "⪿", subrarr: "⥹", subset: "⊂", subseteq: "⊆", subseteqq: "⫅", subsetneq: "⊊", subsetneqq: "⫋", subsim: "⫇", subsub: "⫕", subsup: "⫓", succ: "≻", succapprox: "⪸", succcurlyeq: "≽", succeq: "⪰", succnapprox: "⪺", succneqq: "⪶", succnsim: "⋩", succsim: "≿", sum: "∑", sung: "♪", sup1: "¹", sup2: "²", sup3: "³", sup: "⊃", supE: "⫆", supdot: "⪾", supdsub: "⫘", supe: "⊇", supedot: "⫄", suphsol: "⟉", suphsub: "⫗", suplarr: "⥻", supmult: "⫂", supnE: "⫌", supne: "⊋", supplus: "⫀", supset: "⊃", supseteq: "⊇", supseteqq: "⫆", supsetneq: "⊋", supsetneqq: "⫌", supsim: "⫈", supsub: "⫔", supsup: "⫖", swArr: "⇙", swarhk: "⤦", swarr: "↙", swarrow: "↙", swnwar: "⤪", szlig: "ß", target: "⌖", tau: "τ", tbrk: "⎴", tcaron: "ť", tcedil: "ţ", tcy: "т", tdot: "⃛", telrec: "⌕", tfr: "\uD835\uDD31", there4: "∴", therefore: "∴", theta: "θ", thetasym: "ϑ", thetav: "ϑ", thickapprox: "≈", thicksim: "∼", thinsp: " ", thkap: "≈", thksim: "∼", thorn: "þ", tilde: "˜", times: "×", timesb: "⊠", timesbar: "⨱", timesd: "⨰", tint: "∭", toea: "⤨", top: "⊤", topbot: "⌶", topcir: "⫱", topf: "\uD835\uDD65", topfork: "⫚", tosa: "⤩", tprime: "‴", trade: "™", triangle: "▵", triangledown: "▿", triangleleft: "◃", trianglelefteq: "⊴", triangleq: "≜", triangleright: "▹", trianglerighteq: "⊵", tridot: "◬", trie: "≜", triminus: "⨺", triplus: "⨹", trisb: "⧍", tritime: "⨻", trpezium: "⏢", tscr: "\uD835\uDCC9", tscy: "ц", tshcy: "ћ", tstrok: "ŧ", twixt: "≬", twoheadleftarrow: "↞", twoheadrightarrow: "↠", uArr: "⇑", uHar: "⥣", uacute: "ú", uarr: "↑", ubrcy: "ў", ubreve: "ŭ", ucirc: "û", ucy: "у", udarr: "⇅", udblac: "ű", udhar: "⥮", ufisht: "⥾", ufr: "\uD835\uDD32", ugrave: "ù", uharl: "↿", uharr: "↾", uhblk: "▀", ulcorn: "⌜", ulcorner: "⌜", ulcrop: "⌏", ultri: "◸", umacr: "ū", uml: "¨", uogon: "ų", uopf: "\uD835\uDD66", uparrow: "↑", updownarrow: "↕", upharpoonleft: "↿", upharpoonright: "↾", uplus: "⊎", upsi: "υ", upsih: "ϒ", upsilon: "υ", upuparrows: "⇈", urcorn: "⌝", urcorner: "⌝", urcrop: "⌎", uring: "ů", urtri: "◹", uscr: "\uD835\uDCCA", utdot: "⋰", utilde: "ũ", utri: "▵", utrif: "▴", uuarr: "⇈", uuml: "ü", uwangle: "⦧", vArr: "⇕", vBar: "⫨", vBarv: "⫩", vDash: "⊨", vangrt: "⦜", varepsilon: "ϵ", varkappa: "ϰ", varnothing: "∅", varphi: "ϕ", varpi: "ϖ", varpropto: "∝", varr: "↕", varrho: "ϱ", varsigma: "ς", varsubsetneq: "⊊︀", varsubsetneqq: "⫋︀", varsupsetneq: "⊋︀", varsupsetneqq: "⫌︀", vartheta: "ϑ", vartriangleleft: "⊲", vartriangleright: "⊳", vcy: "в", vdash: "⊢", vee: "∨", veebar: "⊻", veeeq: "≚", vellip: "⋮", verbar: "|", vert: "|", vfr: "\uD835\uDD33", vltri: "⊲", vnsub: "⊂⃒", vnsup: "⊃⃒", vopf: "\uD835\uDD67", vprop: "∝", vrtri: "⊳", vscr: "\uD835\uDCCB", vsubnE: "⫋︀", vsubne: "⊊︀", vsupnE: "⫌︀", vsupne: "⊋︀", vzigzag: "⦚", wcirc: "ŵ", wedbar: "⩟", wedge: "∧", wedgeq: "≙", weierp: "℘", wfr: "\uD835\uDD34", wopf: "\uD835\uDD68", wp: "℘", wr: "≀", wreath: "≀", wscr: "\uD835\uDCCC", xcap: "⋂", xcirc: "◯", xcup: "⋃", xdtri: "▽", xfr: "\uD835\uDD35", xhArr: "⟺", xharr: "⟷", xi: "ξ", xlArr: "⟸", xlarr: "⟵", xmap: "⟼", xnis: "⋻", xodot: "⨀", xopf: "\uD835\uDD69", xoplus: "⨁", xotime: "⨂", xrArr: "⟹", xrarr: "⟶", xscr: "\uD835\uDCCD", xsqcup: "⨆", xuplus: "⨄", xutri: "△", xvee: "⋁", xwedge: "⋀", yacute: "ý", yacy: "я", ycirc: "ŷ", ycy: "ы", yen: "¥", yfr: "\uD835\uDD36", yicy: "ї", yopf: "\uD835\uDD6A", yscr: "\uD835\uDCCE", yucy: "ю", yuml: "ÿ", zacute: "ź", zcaron: "ž", zcy: "з", zdot: "ż", zeetrf: "ℨ", zeta: "ζ", zfr: "\uD835\uDD37", zhcy: "ж", zigrarr: "⇝", zopf: "\uD835\uDD6B", zscr: "\uD835\uDCCF", zwj: "‍", zwnj: "‌" };
var ar2 = {}.hasOwnProperty;
function qt2(t) {
  return ar2.call(ue, t) ? ue[t] : false;
}
function Q(t, n, e, r) {
  let o = t.length, a = 0, i;
  if (n < 0)
    n = -n > o ? 0 : o + n;
  else
    n = n > o ? o : n;
  if (e = e > 0 ? e : 0, r.length < 1e4)
    i = Array.from(r), i.unshift(n, e), t.splice(...i);
  else {
    if (e)
      t.splice(n, e);
    while (a < r.length)
      i = r.slice(a, a + 1e4), i.unshift(n, 0), t.splice(...i), a += 1e4, n += 1e4;
  }
}
function K(t, n) {
  if (t.length > 0)
    return Q(t, t.length, 0, n), t;
  return n;
}
var en = {}.hasOwnProperty;
function Qt(t) {
  let n = {}, e = -1;
  while (++e < t.length)
    lr2(n, t[e]);
  return n;
}
function lr2(t, n) {
  let e;
  for (e in n) {
    let o = (en.call(t, e) ? t[e] : undefined) || (t[e] = {}), a = n[e], i;
    if (a)
      for (i in a) {
        if (!en.call(o, i))
          o[i] = [];
        let l = a[i];
        ur2(o[i], Array.isArray(l) ? l : l ? [l] : []);
      }
  }
}
function ur2(t, n) {
  let e = -1, r = [];
  while (++e < n.length)
    (n[e].add === "after" ? t : r).push(n[e]);
  Q(t, 0, 0, r);
}
function Yt2(t, n) {
  let e = Number.parseInt(t, n);
  if (e < 9 || e === 11 || e > 13 && e < 32 || e > 126 && e < 160 || e > 55295 && e < 57344 || e > 64975 && e < 65008 || (e & 65535) === 65535 || (e & 65535) === 65534 || e > 1114111)
    return "�";
  return String.fromCodePoint(e);
}
function Z(t) {
  return t.replace(/[\t\n\r ]+/g, " ").replace(/^ | $/g, "").toLowerCase().toUpperCase();
}
var G = gt(/[A-Za-z]/);
var W = gt(/[\dA-Za-z]/);
var nn = gt(/[#-'*+\--9=?A-Z^-~]/);
function wt2(t) {
  return t !== null && (t < 32 || t === 127);
}
var Ot = gt(/\d/);
var rn = gt(/[\dA-Fa-f]/);
var on = gt(/[!-/:-@[-`{-~]/);
function S(t) {
  return t !== null && t < -2;
}
function B(t) {
  return t !== null && (t < 0 || t === 32);
}
function T(t) {
  return t === -2 || t === -1 || t === 32;
}
var yt = gt(/\p{P}|\p{S}/u);
var ut2 = gt(/\s/);
function gt(t) {
  return n;
  function n(e) {
    return e !== null && e > -1 && t.test(String.fromCharCode(e));
  }
}
function C(t, n, e, r) {
  let o = r ? r - 1 : 1 / 0, a = 0;
  return i;
  function i(s) {
    if (T(s))
      return t.enter(e), l(s);
    return n(s);
  }
  function l(s) {
    if (T(s) && a++ < o)
      return t.consume(s), l;
    return t.exit(e), n(s);
  }
}
function se(t, n, e, r, o, a) {
  let i = 0;
  return l;
  function l(u) {
    if (a > 0 && T(u))
      return t.enter(r), s(u);
    return f(u);
  }
  function s(u) {
    if (T(u) && i < a)
      return t.consume(u), i++, s;
    return t.exit(r), f(u);
  }
  function f(u) {
    return i >= o ? n(u) : e(u);
  }
}
var an = { tokenize: sr2 };
function sr2(t) {
  let n = t.attempt(this.parser.constructs.contentInitial, r, o), e;
  return n;
  function r(l) {
    if (l === null) {
      t.consume(l);
      return;
    }
    return t.enter("lineEnding"), t.consume(l), t.exit("lineEnding"), C(t, n, "linePrefix");
  }
  function o(l) {
    return t.enter("paragraph"), a(l);
  }
  function a(l) {
    let s = t.enter("chunkText", { contentType: "text", previous: e });
    if (e)
      e.next = s;
    return e = s, i(l);
  }
  function i(l) {
    if (l === null) {
      t.exit("chunkText"), t.exit("paragraph"), t.consume(l);
      return;
    }
    if (S(l))
      return t.consume(l), t.exit("chunkText"), a;
    return t.consume(l), i;
  }
}

class dt {
  constructor() {
    this.index = new Map, this.map = [];
  }
  add(t, n, e) {
    ln(this, t, n, e, false);
  }
  addBefore(t, n, e) {
    ln(this, t, n, e, true);
  }
  consume(t) {
    if (this.map.sort(function(o, a) {
      return o[0] - a[0];
    }), this.map.length === 0)
      return;
    let n = this.map.length, e = [];
    while (n > 0)
      n -= 1, e.push(t.slice(this.map[n][0] + this.map[n][1]), this.map[n][2]), t.length = this.map[n][0];
    e.push(t.slice()), t.length = 0;
    let r = e.pop();
    while (r) {
      for (let o of r)
        t.push(o);
      r = e.pop();
    }
    this.map.length = 0, this.index.clear();
  }
}
function ln(t, n, e, r, o) {
  if (e === 0 && r.length === 0)
    return;
  let a = t.index.get(n);
  if (a) {
    if (a[1] += e, o)
      r.push(...a[2]), a[2] = r;
    else
      a[2].push(...r);
    return;
  }
  let i = [n, e, r];
  t.map.push(i), t.index.set(n, i);
}
var sn = { tokenize: cr2 };
var un = { tokenize: pr2 };
function cr2(t) {
  let n = this, e = [], r = 0, o, a, i;
  return l;
  function l(E) {
    if (r < e.length) {
      let M = e[r];
      return n.containerState = M[1], t.attempt(M[0].continuation, s, f)(E);
    }
    return f(E);
  }
  function s(E) {
    if (r++, n.containerState._closeFlow) {
      if (n.containerState._closeFlow = undefined, o)
        N();
      let M = n.events.length, R = M, b;
      while (R--)
        if (n.events[R][0] === "exit" && n.events[R][1].type === "chunkFlow") {
          b = n.events[R][1].end;
          break;
        }
      w(r);
      let q = M;
      while (q < n.events.length)
        n.events[q][1].end = { ...b }, q++;
      let O = new dt;
      return O.add(R + 1, 0, n.events.slice(M)), O.add(M, q - M, []), O.consume(n.events), f(E);
    }
    return l(E);
  }
  function f(E) {
    if (r === e.length) {
      if (!o)
        return g(E);
      if (o.currentConstruct && o.currentConstruct.concrete)
        return x(E);
      n.interrupt = Boolean(o.currentConstruct && !o._gfmTableDynamicInterruptHack);
    }
    return n.containerState = {}, t.check(un, u, c)(E);
  }
  function u(E) {
    if (o)
      N();
    return w(r), g(E);
  }
  function c(E) {
    return n.parser.lazy[n.now().line] = r !== e.length, i = n.now().offset, x(E);
  }
  function g(E) {
    return n.containerState = {}, t.attempt(un, p, x)(E);
  }
  function p(E) {
    return r++, e.push([n.currentConstruct, n.containerState]), g(E);
  }
  function x(E) {
    if (E === null) {
      if (o)
        N();
      w(0), t.consume(E);
      return;
    }
    return o = o || n.parser.flow(n.now()), t.enter("chunkFlow", { _tokenizer: o, contentType: "flow", previous: a }), A(E);
  }
  function A(E) {
    if (E === null) {
      z(t.exit("chunkFlow"), true), w(0), t.consume(E);
      return;
    }
    if (S(E))
      return t.consume(E), z(t.exit("chunkFlow")), r = 0, n.interrupt = undefined, l;
    return t.consume(E), A;
  }
  function z(E, M) {
    let R = n.sliceStream(E);
    if (M)
      R.push(null);
    if (E.previous = a, a)
      a.next = E;
    if (a = E, o.defineSkip(E.start), o.write(R), n.parser.lazy[E.start.line]) {
      let b = o.events.length;
      while (b--)
        if (o.events[b][1].start.offset < i && (!o.events[b][1].end || o.events[b][1].end.offset > i))
          return;
      let q = n.events.length, O = q, V, d;
      while (O--)
        if (n.events[O][0] === "exit" && n.events[O][1].type === "chunkFlow") {
          if (V) {
            d = n.events[O][1].end;
            break;
          }
          V = true;
        }
      w(r), b = q;
      while (b < n.events.length)
        n.events[b][1].end = { ...d }, b++;
      let v = new dt;
      v.add(O + 1, 0, n.events.slice(q)), v.add(q, b - q, []), v.consume(n.events);
    }
  }
  function w(E) {
    let M = e.length;
    while (M-- > E) {
      let R = e[M];
      n.containerState = R[1], R[0].exit.call(n, t);
    }
    e.length = E;
  }
  function N() {
    o.write([null]), a = undefined, o = undefined, n.containerState._closeFlow = undefined;
  }
}
function pr2(t, n, e) {
  return C(t, t.attempt(this.parser.constructs.document, n, e), "linePrefix", this.parser.constructs.disable.null.includes("codeIndented") ? undefined : 4);
}
function Dt2(t) {
  if (t === null || B(t) || ut2(t))
    return 1;
  if (yt(t))
    return 2;
}
function kt(t, n, e) {
  let r = [], o = -1;
  while (++o < t.length) {
    let a = t[o].resolveAll;
    if (a && !r.includes(a))
      n = a(n, e), r.push(a);
  }
  return n;
}
var vt2 = { name: "attention", resolveAll: fr2, tokenize: mr2 };
function fr2(t, n) {
  let e = -1, r;
  while (++e < t.length)
    if (t[e][0] === "enter" && t[e][1].type === "attentionSequence" && t[e][1]._close) {
      let o = e;
      while (o--)
        if (t[o][0] === "exit" && t[o][1].type === "attentionSequence" && t[o][1]._open && n.sliceSerialize(t[o][1]).charCodeAt(0) === n.sliceSerialize(t[e][1]).charCodeAt(0)) {
          if ((t[o][1]._close || t[e][1]._open) && (t[e][1].end.offset - t[e][1].start.offset) % 3 && !((t[o][1].end.offset - t[o][1].start.offset + t[e][1].end.offset - t[e][1].start.offset) % 3))
            continue;
          let a = t[o][1].end.offset - t[o][1].start.offset > 1 && t[e][1].end.offset - t[e][1].start.offset > 1 ? 2 : 1, i = { ...t[o][1].end }, l = { ...t[e][1].start };
          cn(i, -a), cn(l, a);
          let s = { type: a > 1 ? "strongSequence" : "emphasisSequence", start: i, end: { ...t[o][1].end } }, f = { type: a > 1 ? "strongSequence" : "emphasisSequence", start: { ...t[e][1].start }, end: l }, u = { type: a > 1 ? "strongText" : "emphasisText", start: { ...t[o][1].end }, end: { ...t[e][1].start } }, c = { type: a > 1 ? "strong" : "emphasis", start: { ...s.start }, end: { ...f.end } };
          if (t[o][1].end = { ...s.start }, t[e][1].start = { ...f.end }, r = [], t[o][1].end.offset - t[o][1].start.offset)
            r = K(r, [["enter", t[o][1], n], ["exit", t[o][1], n]]);
          r = K(r, [["enter", c, n], ["enter", s, n], ["exit", s, n], ["enter", u, n]]), r = K(r, kt(n.parser.constructs.insideSpan.null, t.slice(o + 1, e), n)), r = K(r, [["exit", u, n], ["enter", f, n], ["exit", f, n], ["exit", c, n]]);
          let g = 0;
          if (t[e][1].end.offset - t[e][1].start.offset)
            g = 2, r = K(r, [["enter", t[e][1], n], ["exit", t[e][1], n]]);
          Q(t, o - 1, e - o + 3, r), e = o + r.length - g - 2;
          break;
        }
    }
  e = -1;
  while (++e < t.length)
    if (t[e][1].type === "attentionSequence")
      t[e][1].type = "data";
  return t;
}
function mr2(t, n) {
  let e = this.parser.constructs.attentionMarkers.null, r = this.previous, o = Dt2(r), a;
  return i;
  function i(s) {
    return a = s, t.enter("attentionSequence"), l(s);
  }
  function l(s) {
    if (s === a)
      return t.consume(s), l;
    let f = t.exit("attentionSequence"), u = Dt2(s), c = !u || u === 2 && o || e.includes(s) && s !== 42 && s !== 95, g = !o || o === 2 && u || e.includes(r) && r !== 42 && r !== 95;
    return f._open = Boolean(a === 42 ? c : c && (o || !g)), f._close = Boolean(a === 42 ? g : g && (u || !c)), n(s);
  }
}
function cn(t, n) {
  t.column += n, t.offset += n, t._bufferIndex += n;
}
var ce = { name: "autolink", tokenize: hr2 };
function hr2(t, n, e) {
  let r = 0;
  return o;
  function o(p) {
    return t.enter("autolink"), t.enter("autolinkMarker"), t.consume(p), t.exit("autolinkMarker"), t.enter("autolinkProtocol"), a;
  }
  function a(p) {
    if (G(p))
      return t.consume(p), i;
    if (p === 64)
      return e(p);
    return f(p);
  }
  function i(p) {
    if (p === 43 || p === 45 || p === 46 || W(p))
      return r = 1, l(p);
    return f(p);
  }
  function l(p) {
    if (p === 58)
      return t.consume(p), r = 0, s;
    if ((p === 43 || p === 45 || p === 46 || W(p)) && r++ < 32)
      return t.consume(p), l;
    return r = 0, f(p);
  }
  function s(p) {
    if (p === 62)
      return t.exit("autolinkProtocol"), t.enter("autolinkMarker"), t.consume(p), t.exit("autolinkMarker"), t.exit("autolink"), n;
    if (p === null || p === 32 || p === 60 || wt2(p))
      return e(p);
    return t.consume(p), s;
  }
  function f(p) {
    if (p === 64)
      return t.consume(p), u;
    if (nn(p))
      return t.consume(p), f;
    return e(p);
  }
  function u(p) {
    return W(p) ? c(p) : e(p);
  }
  function c(p) {
    if (p === 46)
      return t.consume(p), r = 0, u;
    if (p === 62)
      return t.exit("autolinkProtocol").type = "autolinkEmail", t.enter("autolinkMarker"), t.consume(p), t.exit("autolinkMarker"), t.exit("autolink"), n;
    return g(p);
  }
  function g(p) {
    if ((p === 45 || W(p)) && r++ < 63) {
      let x = p === 45 ? g : c;
      return t.consume(p), x;
    }
    return e(p);
  }
}
var st2 = { partial: true, tokenize: gr2 };
function gr2(t, n, e) {
  return r;
  function r(a) {
    return T(a) ? C(t, o, "linePrefix")(a) : o(a);
  }
  function o(a) {
    return a === null || S(a) ? n(a) : e(a);
  }
}
var Zt = { continuation: { tokenize: kr }, exit: xr2, name: "blockQuote", tokenize: dr2 };
function dr2(t, n, e) {
  let r = this;
  return o;
  function o(i) {
    if (i === 62) {
      let l = r.containerState;
      if (!l.open)
        t.enter("blockQuote", { _container: true }), l.open = true;
      return t.enter("blockQuotePrefix"), t.enter("blockQuoteMarker"), t.consume(i), t.exit("blockQuoteMarker"), a;
    }
    return e(i);
  }
  function a(i) {
    if (T(i))
      return t.enter("blockQuotePrefixWhitespace"), t.consume(i), t.exit("blockQuotePrefixWhitespace"), t.exit("blockQuotePrefix"), n;
    return t.exit("blockQuotePrefix"), n(i);
  }
}
function kr(t, n, e) {
  let r = this;
  return o;
  function o(i) {
    if (T(i))
      return C(t, a, "linePrefix", r.parser.constructs.disable.null.includes("codeIndented") ? undefined : 4)(i);
    return a(i);
  }
  function a(i) {
    return t.attempt(Zt, n, e)(i);
  }
}
function xr2(t) {
  t.exit("blockQuote");
}
var Jt2 = { name: "characterEscape", tokenize: br2 };
function br2(t, n, e) {
  return r;
  function r(a) {
    return t.enter("characterEscape"), t.enter("escapeMarker"), t.consume(a), t.exit("escapeMarker"), o;
  }
  function o(a) {
    if (on(a))
      return t.enter("characterEscapeValue"), t.consume(a), t.exit("characterEscapeValue"), t.exit("characterEscape"), n;
    return e(a);
  }
}
var Kt2 = { name: "characterReference", tokenize: wr };
function wr(t, n, e) {
  let r = this, o = 0, a, i;
  return l;
  function l(c) {
    return t.enter("characterReference"), t.enter("characterReferenceMarker"), t.consume(c), t.exit("characterReferenceMarker"), s;
  }
  function s(c) {
    if (c === 35)
      return t.enter("characterReferenceMarkerNumeric"), t.consume(c), t.exit("characterReferenceMarkerNumeric"), f;
    return t.enter("characterReferenceValue"), a = 31, i = W, u(c);
  }
  function f(c) {
    if (c === 88 || c === 120)
      return t.enter("characterReferenceMarkerHexadecimal"), t.consume(c), t.exit("characterReferenceMarkerHexadecimal"), t.enter("characterReferenceValue"), a = 6, i = rn, u;
    return t.enter("characterReferenceValue"), a = 7, i = Ot, u(c);
  }
  function u(c) {
    if (c === 59 && o) {
      let g = t.exit("characterReferenceValue");
      if (i === W && !qt2(r.sliceSerialize(g)))
        return e(c);
      return t.enter("characterReferenceMarker"), t.consume(c), t.exit("characterReferenceMarker"), t.exit("characterReference"), n;
    }
    if (i(c) && o++ < a)
      return t.consume(c), u;
    return e(c);
  }
}
var _t = { partial: true, tokenize: yr2 };
function yr2(t, n, e) {
  let r = this;
  return o;
  function o(i) {
    if (i === null)
      return e(i);
    return t.enter("lineEnding"), t.consume(i), t.exit("lineEnding"), a;
  }
  function a(i) {
    return r.parser.lazy[r.now().line] ? e(i) : n(i);
  }
}
var Xt = { concrete: true, name: "codeFenced", tokenize: Sr };
function Sr(t, n, e) {
  let r = this, o = { partial: true, tokenize: R }, a = 0, i = 0, l;
  return s;
  function s(b) {
    return f(b);
  }
  function f(b) {
    let q = r.events[r.events.length - 1];
    return a = q && q[1].type === "linePrefix" ? q[2].sliceSerialize(q[1], true).length : 0, l = b, t.enter("codeFenced"), t.enter("codeFencedFence"), t.enter("codeFencedFenceSequence"), u(b);
  }
  function u(b) {
    if (b === l)
      return i++, t.consume(b), u;
    if (i < 3)
      return e(b);
    return t.exit("codeFencedFenceSequence"), T(b) ? C(t, c, "whitespace")(b) : c(b);
  }
  function c(b) {
    if (b === null || S(b))
      return t.exit("codeFencedFence"), r.interrupt ? n(b) : t.check(_t, A, M)(b);
    return t.enter("codeFencedFenceInfo"), t.enter("chunkString", { contentType: "string" }), g(b);
  }
  function g(b) {
    if (b === null || S(b))
      return t.exit("chunkString"), t.exit("codeFencedFenceInfo"), c(b);
    if (T(b))
      return t.exit("chunkString"), t.exit("codeFencedFenceInfo"), C(t, p, "whitespace")(b);
    if (b === 96 && b === l)
      return e(b);
    return t.consume(b), g;
  }
  function p(b) {
    if (b === null || S(b))
      return c(b);
    return t.enter("codeFencedFenceMeta"), t.enter("chunkString", { contentType: "string" }), x(b);
  }
  function x(b) {
    if (b === null || S(b))
      return t.exit("chunkString"), t.exit("codeFencedFenceMeta"), c(b);
    if (b === 96 && b === l)
      return e(b);
    return t.consume(b), x;
  }
  function A(b) {
    return t.attempt(o, M, z)(b);
  }
  function z(b) {
    return t.enter("lineEnding"), t.consume(b), t.exit("lineEnding"), w;
  }
  function w(b) {
    return a > 0 && T(b) ? C(t, N, "linePrefix", a + 1)(b) : N(b);
  }
  function N(b) {
    if (b === null || S(b))
      return t.check(_t, A, M)(b);
    return t.enter("codeFlowValue"), E(b);
  }
  function E(b) {
    if (b === null || S(b))
      return t.exit("codeFlowValue"), N(b);
    return t.consume(b), E;
  }
  function M(b) {
    return t.exit("codeFenced"), n(b);
  }
  function R(b, q, O) {
    let V = 0;
    return d;
    function d(F) {
      return b.enter("lineEnding"), b.consume(F), b.exit("lineEnding"), v;
    }
    function v(F) {
      return b.enter("codeFencedFence"), T(F) ? C(b, _, "linePrefix", r.parser.constructs.disable.null.includes("codeIndented") ? undefined : 4)(F) : _(F);
    }
    function _(F) {
      if (F === l)
        return b.enter("codeFencedFenceSequence"), L(F);
      return O(F);
    }
    function L(F) {
      if (F === l)
        return V++, b.consume(F), L;
      if (V >= i)
        return b.exit("codeFencedFenceSequence"), T(F) ? C(b, P, "whitespace")(F) : P(F);
      return O(F);
    }
    function P(F) {
      if (F === null || S(F))
        return b.exit("codeFencedFence"), q(F);
      return O(F);
    }
  }
}
var Ht = { name: "codeIndented", tokenize: Lr };
var Er2 = { partial: true, tokenize: Tr };
function Lr(t, n, e) {
  return r;
  function r(l) {
    return t.enter("codeIndented"), se(t, o, e, "linePrefix", 4, 4)(l);
  }
  function o(l) {
    if (l === null)
      return i(l);
    if (S(l))
      return t.attempt(Er2, o, i)(l);
    return t.enter("codeFlowValue"), a(l);
  }
  function a(l) {
    if (l === null || S(l))
      return t.exit("codeFlowValue"), o(l);
    return t.consume(l), a;
  }
  function i(l) {
    return t.exit("codeIndented"), n(l);
  }
}
function Tr(t, n, e) {
  let r = this;
  return o;
  function o(i) {
    if (r.parser.lazy[r.now().line])
      return e(i);
    if (S(i))
      return t.enter("lineEnding"), t.consume(i), t.exit("lineEnding"), o;
    return se(t, n, a, "linePrefix", 4, 4)(i);
  }
  function a(i) {
    return S(i) ? o(i) : e(i);
  }
}
var pe = { name: "codeText", previous: Ar2, resolve: Cr, tokenize: Ir };
function Cr(t) {
  let n = t.length - 4, e = 3, r, o;
  if ((t[e][1].type === "lineEnding" || t[e][1].type === "space") && (t[n][1].type === "lineEnding" || t[n][1].type === "space")) {
    r = e;
    while (++r < n)
      if (t[r][1].type === "codeTextData") {
        t[e][1].type = "codeTextPadding", t[n][1].type = "codeTextPadding", e += 2, n -= 2;
        break;
      }
  }
  r = e - 1, n++;
  while (++r <= n)
    if (o === undefined) {
      if (r !== n && t[r][1].type !== "lineEnding")
        o = r;
    } else if (r === n || t[r][1].type === "lineEnding") {
      if (t[o][1].type = "codeTextData", r !== o + 2)
        t[o][1].end = t[r - 1][1].end, t.splice(o + 2, r - o - 2), n -= r - o - 2, r = o + 2;
      o = undefined;
    }
  return t;
}
function Ar2(t) {
  return t !== 96 || this.events[this.events.length - 1][1].type === "characterEscape";
}
function Ir(t, n, e) {
  let r = this, o = 0, a, i;
  return l;
  function l(g) {
    return t.enter("codeText"), t.enter("codeTextSequence"), s(g);
  }
  function s(g) {
    if (g === 96)
      return t.consume(g), o++, s;
    return t.exit("codeTextSequence"), f(g);
  }
  function f(g) {
    if (g === null)
      return e(g);
    if (g === 32)
      return t.enter("space"), t.consume(g), t.exit("space"), f;
    if (g === 96)
      return i = t.enter("codeTextSequence"), a = 0, c(g);
    if (S(g))
      return t.enter("lineEnding"), t.consume(g), t.exit("lineEnding"), f;
    return t.enter("codeTextData"), u(g);
  }
  function u(g) {
    if (g === null || g === 32 || g === 96 || S(g))
      return t.exit("codeTextData"), f(g);
    return t.consume(g), u;
  }
  function c(g) {
    if (g === 96)
      return t.consume(g), a++, c;
    if (a === o)
      return t.exit("codeTextSequence"), t.exit("codeText"), n(g);
    return i.type = "codeTextData", u(g);
  }
}

class fe {
  constructor(t) {
    this.left = t ? [...t] : [], this.right = [];
  }
  get(t) {
    if (t < 0 || t >= this.left.length + this.right.length)
      throw RangeError("Cannot access index `" + t + "` in a splice buffer of size `" + (this.left.length + this.right.length) + "`");
    if (t < this.left.length)
      return this.left[t];
    return this.right[this.right.length - t + this.left.length - 1];
  }
  get length() {
    return this.left.length + this.right.length;
  }
  shift() {
    return this.setCursor(0), this.right.pop();
  }
  slice(t, n) {
    let e = n === null || n === undefined ? Number.POSITIVE_INFINITY : n;
    if (e < this.left.length)
      return this.left.slice(t, e);
    if (t > this.left.length)
      return this.right.slice(this.right.length - e + this.left.length, this.right.length - t + this.left.length).reverse();
    return this.left.slice(t).concat(this.right.slice(this.right.length - e + this.left.length).reverse());
  }
  splice(t, n, e) {
    let r = n || 0;
    this.setCursor(Math.trunc(t));
    let o = this.right.splice(this.right.length - r, Number.POSITIVE_INFINITY);
    if (e)
      Vt2(this.left, e);
    return o.reverse();
  }
  pop() {
    return this.setCursor(Number.POSITIVE_INFINITY), this.left.pop();
  }
  push(t) {
    this.setCursor(Number.POSITIVE_INFINITY), this.left.push(t);
  }
  pushMany(t) {
    this.setCursor(Number.POSITIVE_INFINITY), Vt2(this.left, t);
  }
  unshift(t) {
    this.setCursor(0), this.right.push(t);
  }
  unshiftMany(t) {
    this.setCursor(0), Vt2(this.right, t.reverse());
  }
  setCursor(t) {
    if (t === this.left.length || t > this.left.length && this.right.length === 0 || t < 0 && this.left.length === 0)
      return;
    if (t < this.left.length) {
      let n = this.left.splice(t, Number.POSITIVE_INFINITY);
      Vt2(this.right, n.reverse());
    } else {
      let n = this.right.splice(this.left.length + this.right.length - t, Number.POSITIVE_INFINITY);
      Vt2(this.left, n.reverse());
    }
  }
}
function Vt2(t, n) {
  let e = 0;
  if (n.length < 1e4)
    t.push(...n);
  else
    while (e < n.length)
      t.push(...n.slice(e, e + 1e4)), e += 1e4;
}
function $t(t) {
  let n = {}, e = -1, r, o, a, i, l, s, f, u = new fe(t);
  while (++e < u.length) {
    while (e in n)
      e = n[e];
    if (r = u.get(e), e && r[1].type === "chunkFlow" && u.get(e - 1)[1].type === "listItemPrefix") {
      if (s = r[1]._tokenizer.events, a = 0, a < s.length && s[a][1].type === "lineEndingBlank")
        a += 2;
      if (a < s.length && s[a][1].type === "content")
        while (++a < s.length) {
          if (s[a][1].type === "content")
            break;
          if (s[a][1].type === "chunkText")
            s[a][1]._isInFirstContentOfListItem = true, a++;
        }
    }
    if (r[0] === "enter") {
      if (r[1].contentType)
        Object.assign(n, qr(u, e)), e = n[e], f = true;
    } else if (r[1]._container) {
      a = e, o = undefined;
      while (a--)
        if (i = u.get(a), i[1].type === "lineEnding" || i[1].type === "lineEndingBlank") {
          if (i[0] === "enter") {
            if (o)
              u.get(o)[1].type = "lineEndingBlank";
            i[1].type = "lineEnding", o = a;
          }
        } else if (i[1].type === "linePrefix" || i[1].type === "listItemIndent")
          ;
        else
          break;
      if (o)
        r[1].end = { ...u.get(o)[1].start }, l = u.slice(o, e), l.unshift(r), u.splice(o, e - o + 1, l);
    }
  }
  return Q(t, 0, Number.POSITIVE_INFINITY, u.slice(0)), !f;
}
function qr(t, n) {
  let e = t.get(n)[1], r = t.get(n)[2], o = n - 1, a = [], i = e._tokenizer;
  if (!i) {
    if (i = r.parser[e.contentType](e.start), e._contentTypeTextTrailing)
      i._contentTypeTextTrailing = true;
  }
  let l = i.events, s = [], f = {}, u, c, g = -1, p = e, x = 0, A = 0, z = [A];
  while (p) {
    while (t.get(++o)[1] !== p)
      ;
    if (a.push(o), !p._tokenizer) {
      if (u = r.sliceStream(p), !p.next)
        u.push(null);
      if (c)
        i.defineSkip(p.start);
      if (p._isInFirstContentOfListItem)
        i._gfmTasklistFirstContentOfListItem = true;
      if (i.write(u), p._isInFirstContentOfListItem)
        i._gfmTasklistFirstContentOfListItem = undefined;
    }
    c = p, p = p.next;
  }
  p = e;
  while (++g < l.length)
    if (l[g][0] === "exit" && l[g - 1][0] === "enter" && l[g][1].type === l[g - 1][1].type && l[g][1].start.line !== l[g][1].end.line)
      A = g + 1, z.push(A), p._tokenizer = undefined, p.previous = undefined, p = p.next;
  if (i.events = [], p)
    p._tokenizer = undefined, p.previous = undefined;
  else
    z.pop();
  g = z.length;
  while (g--) {
    let w = l.slice(z[g], z[g + 1]), N = a.pop();
    s.push([N, N + w.length - 1]), t.splice(N, 2, w);
  }
  s.reverse(), g = -1;
  while (++g < s.length)
    f[x + s[g][0]] = x + s[g][1], x += s[g][1] - s[g][0] - 1;
  return f;
}
var me2 = { resolve: Fr, tokenize: zr };
var Dr = { partial: true, tokenize: Rr2 };
function Fr(t) {
  return $t(t), t;
}
function zr(t, n) {
  let e;
  return r;
  function r(l) {
    return t.enter("content"), e = t.enter("chunkContent", { contentType: "content" }), o(l);
  }
  function o(l) {
    if (l === null)
      return a(l);
    if (S(l))
      return t.check(Dr, i, a)(l);
    return t.consume(l), o;
  }
  function a(l) {
    return t.exit("chunkContent"), t.exit("content"), n(l);
  }
  function i(l) {
    return t.consume(l), t.exit("chunkContent"), e.next = t.enter("chunkContent", { contentType: "content", previous: e }), e = e.next, o;
  }
}
function Rr2(t, n, e) {
  let r = this;
  return o;
  function o(i) {
    return t.exit("chunkContent"), t.enter("lineEnding"), t.consume(i), t.exit("lineEnding"), C(t, a, "linePrefix");
  }
  function a(i) {
    if (i === null || S(i))
      return e(i);
    let l = r.events[r.events.length - 1];
    if (!r.parser.constructs.disable.null.includes("codeIndented") && l && l[1].type === "linePrefix" && l[2].sliceSerialize(l[1], true).length >= 4)
      return n(i);
    return t.interrupt(r.parser.constructs.flow, e, n)(i);
  }
}
function te(t, n, e, r, o, a, i, l, s) {
  let f = s || Number.POSITIVE_INFINITY, u = 0;
  return c;
  function c(w) {
    if (w === 60)
      return t.enter(r), t.enter(o), t.enter(a), t.consume(w), t.exit(a), g;
    if (w === null || w === 32 || w === 41 || wt2(w))
      return e(w);
    return t.enter(r), t.enter(i), t.enter(l), t.enter("chunkString", { contentType: "string" }), A(w);
  }
  function g(w) {
    if (w === 62)
      return t.enter(a), t.consume(w), t.exit(a), t.exit(o), t.exit(r), n;
    return t.enter(l), t.enter("chunkString", { contentType: "string" }), p(w);
  }
  function p(w) {
    if (w === 62)
      return t.exit("chunkString"), t.exit(l), g(w);
    if (w === null || w === 60 || S(w))
      return e(w);
    return t.consume(w), w === 92 ? x : p;
  }
  function x(w) {
    if (w === 60 || w === 62 || w === 92)
      return t.consume(w), p;
    return p(w);
  }
  function A(w) {
    if (!u && (w === null || w === 41 || B(w)))
      return t.exit("chunkString"), t.exit(l), t.exit(i), t.exit(r), n(w);
    if (u < f && w === 40)
      return t.consume(w), u++, A;
    if (w === 41)
      return t.consume(w), u--, A;
    if (w === null || w === 32 || w === 40 || wt2(w))
      return e(w);
    return t.consume(w), w === 92 ? z : A;
  }
  function z(w) {
    if (w === 40 || w === 41 || w === 92)
      return t.consume(w), A;
    return A(w);
  }
}
function ee(t, n, e, r, o, a) {
  let i = this, l = 0, s;
  return f;
  function f(p) {
    return t.enter(r), t.enter(o), t.consume(p), t.exit(o), t.enter(a), u;
  }
  function u(p) {
    if (l > 999 || p === null || p === 91 || p === 93 && !s || p === 94 && !l && "_hiddenFootnoteSupport" in i.parser.constructs)
      return e(p);
    if (p === 93)
      return t.exit(a), t.enter(o), t.consume(p), t.exit(o), t.exit(r), n;
    if (S(p))
      return t.enter("lineEnding"), t.consume(p), t.exit("lineEnding"), u;
    return t.enter("chunkString", { contentType: "string" }), c(p);
  }
  function c(p) {
    if (p === null || p === 91 || p === 93 || S(p) || l++ > 999)
      return t.exit("chunkString"), u(p);
    if (t.consume(p), !s)
      s = !T(p);
    return p === 92 ? g : c;
  }
  function g(p) {
    if (p === 91 || p === 92 || p === 93)
      return t.consume(p), l++, c;
    return c(p);
  }
}
function ne(t, n, e, r, o, a) {
  let i;
  return l;
  function l(g) {
    if (g === 34 || g === 39 || g === 40)
      return t.enter(r), t.enter(o), t.consume(g), t.exit(o), i = g === 40 ? 41 : g, s;
    return e(g);
  }
  function s(g) {
    if (g === i)
      return t.enter(o), t.consume(g), t.exit(o), t.exit(r), n;
    return t.enter(a), f(g);
  }
  function f(g) {
    if (g === i)
      return t.exit(a), s(i);
    if (g === null)
      return e(g);
    if (S(g))
      return t.enter("lineEnding"), t.consume(g), t.exit("lineEnding"), C(t, f, "linePrefix");
    return t.enter("chunkString", { contentType: "string" }), u(g);
  }
  function u(g) {
    if (g === i || g === null || S(g))
      return t.exit("chunkString"), f(g);
    return t.consume(g), g === 92 ? c : u;
  }
  function c(g) {
    if (g === i || g === 92)
      return t.consume(g), u;
    return u(g);
  }
}
function St2(t, n) {
  let e;
  return r;
  function r(o) {
    if (S(o))
      return t.enter("lineEnding"), t.consume(o), t.exit("lineEnding"), e = true, r;
    if (T(o))
      return C(t, r, e ? "linePrefix" : "lineSuffix")(o);
    return n(o);
  }
}
var he = { name: "definition", tokenize: Pr };
var Br = { partial: true, tokenize: Mr };
function Pr(t, n, e) {
  let r = this, o;
  return a;
  function a(p) {
    return t.enter("definition"), i(p);
  }
  function i(p) {
    return ee.call(r, t, l, e, "definitionLabel", "definitionLabelMarker", "definitionLabelString")(p);
  }
  function l(p) {
    if (o = Z(r.sliceSerialize(r.events[r.events.length - 1][1]).slice(1, -1)), p === 58)
      return t.enter("definitionMarker"), t.consume(p), t.exit("definitionMarker"), s;
    return e(p);
  }
  function s(p) {
    return B(p) ? St2(t, f)(p) : f(p);
  }
  function f(p) {
    return te(t, u, e, "definitionDestination", "definitionDestinationLiteral", "definitionDestinationLiteralMarker", "definitionDestinationRaw", "definitionDestinationString")(p);
  }
  function u(p) {
    return t.attempt(Br, c, c)(p);
  }
  function c(p) {
    return T(p) ? C(t, g, "whitespace")(p) : g(p);
  }
  function g(p) {
    if (p === null || S(p))
      return t.exit("definition"), r.parser.defined.push(o), n(p);
    return e(p);
  }
}
function Mr(t, n, e) {
  return r;
  function r(l) {
    return B(l) ? St2(t, o)(l) : e(l);
  }
  function o(l) {
    return ne(t, a, e, "definitionTitle", "definitionTitleMarker", "definitionTitleString")(l);
  }
  function a(l) {
    return T(l) ? C(t, i, "whitespace")(l) : i(l);
  }
  function i(l) {
    return l === null || S(l) ? n(l) : e(l);
  }
}
var ge = { name: "hardBreakEscape", tokenize: Nr };
function Nr(t, n, e) {
  return r;
  function r(a) {
    return t.enter("hardBreakEscape"), t.consume(a), o;
  }
  function o(a) {
    if (S(a))
      return t.exit("hardBreakEscape"), n(a);
    return e(a);
  }
}
var de = { name: "headingAtx", resolve: Or, tokenize: vr };
function Or(t, n) {
  let e = t.length - 2, r = 3;
  if (t[r][1].type === "whitespace")
    r += 2;
  if (e - 2 > r && t[e][1].type === "whitespace")
    e -= 2;
  if (t[e][1].type === "atxHeadingSequence" && (r === e - 1 || e - 4 > r && t[e - 2][1].type === "whitespace"))
    e -= r + 1 === e ? 2 : 4;
  if (e > r) {
    let o = { type: "atxHeadingText", start: t[r][1].start, end: t[e][1].end }, a = { type: "chunkText", start: t[r][1].start, end: t[e][1].end, contentType: "text" };
    Q(t, r, e - r + 1, [["enter", o, n], ["enter", a, n], ["exit", a, n], ["exit", o, n]]);
  }
  return t;
}
function vr(t, n, e) {
  let r = 0;
  return o;
  function o(u) {
    return t.enter("atxHeading"), a(u);
  }
  function a(u) {
    return t.enter("atxHeadingSequence"), i(u);
  }
  function i(u) {
    if (u === 35 && r++ < 6)
      return t.consume(u), i;
    if (u === null || B(u))
      return t.exit("atxHeadingSequence"), l(u);
    return e(u);
  }
  function l(u) {
    if (u === 35)
      return t.enter("atxHeadingSequence"), s(u);
    if (u === null || S(u))
      return t.exit("atxHeading"), n(u);
    if (T(u))
      return C(t, l, "whitespace")(u);
    return t.enter("atxHeadingText"), f(u);
  }
  function s(u) {
    if (u === 35)
      return t.consume(u), s;
    return t.exit("atxHeadingSequence"), l(u);
  }
  function f(u) {
    if (u === null || u === 35 || B(u))
      return t.exit("atxHeadingText"), l(u);
    return t.consume(u), f;
  }
}
var pn = ["address", "article", "aside", "base", "basefont", "blockquote", "body", "caption", "center", "col", "colgroup", "dd", "details", "dialog", "dir", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "frame", "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header", "hr", "html", "iframe", "legend", "li", "link", "main", "menu", "menuitem", "nav", "noframes", "ol", "optgroup", "option", "p", "param", "search", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "title", "tr", "track", "ul"];
var ke = ["pre", "script", "style", "textarea"];
var xe = { concrete: true, name: "htmlFlow", resolveTo: Hr, tokenize: Vr };
var _r2 = { partial: true, tokenize: Ur };
function Hr(t) {
  let n = t.length;
  while (n--)
    if (t[n][0] === "enter" && t[n][1].type === "htmlFlow")
      break;
  if (n > 1 && t[n - 2][1].type === "linePrefix")
    t[n][1].start = t[n - 2][1].start, t[n + 1][1].start = t[n - 2][1].start, t.splice(n - 2, 2);
  return t;
}
function Vr(t, n, e) {
  let r = this, o, a, i, l, s;
  return f;
  function f(h) {
    return u(h);
  }
  function u(h) {
    return t.enter("htmlFlow"), t.enter("htmlFlowData"), t.consume(h), c;
  }
  function c(h) {
    if (h === 33)
      return t.consume(h), g;
    if (h === 47)
      return t.consume(h), a = true, A;
    if (h === 63)
      return t.consume(h), o = 3, r.interrupt ? n : m;
    if (G(h))
      return t.consume(h), i = String.fromCharCode(h), z;
    return e(h);
  }
  function g(h) {
    if (h === 45)
      return t.consume(h), o = 2, p;
    if (h === 91)
      return t.consume(h), o = 5, l = 0, x;
    if (G(h))
      return t.consume(h), o = 4, r.interrupt ? n : m;
    return e(h);
  }
  function p(h) {
    if (h === 45)
      return t.consume(h), r.interrupt ? n : m;
    return e(h);
  }
  function x(h) {
    if (h === "CDATA[".charCodeAt(l++)) {
      if (t.consume(h), l === 6)
        return r.interrupt ? n : _;
      return x;
    }
    return e(h);
  }
  function A(h) {
    if (G(h))
      return t.consume(h), i = String.fromCharCode(h), z;
    return e(h);
  }
  function z(h) {
    if (h === null || h === 47 || h === 62 || B(h)) {
      let rt = h === 47, Ct = i.toLowerCase();
      if (!rt && !a && ke.includes(Ct))
        return o = 1, r.interrupt ? n(h) : _(h);
      if (pn.includes(i.toLowerCase())) {
        if (o = 6, rt)
          return t.consume(h), w;
        return r.interrupt ? n(h) : _(h);
      }
      return o = 7, r.interrupt && !r.parser.lazy[r.now().line] ? e(h) : a ? N(h) : E(h);
    }
    if (h === 45 || W(h))
      return t.consume(h), i += String.fromCharCode(h), z;
    return e(h);
  }
  function w(h) {
    if (h === 62)
      return t.consume(h), r.interrupt ? n : _;
    return e(h);
  }
  function N(h) {
    if (T(h))
      return t.consume(h), N;
    return d(h);
  }
  function E(h) {
    if (h === 47)
      return t.consume(h), d;
    if (h === 58 || h === 95 || G(h))
      return t.consume(h), M;
    if (T(h))
      return t.consume(h), E;
    return d(h);
  }
  function M(h) {
    if (h === 45 || h === 46 || h === 58 || h === 95 || W(h))
      return t.consume(h), M;
    return R(h);
  }
  function R(h) {
    if (h === 61)
      return t.consume(h), b;
    if (T(h))
      return t.consume(h), R;
    return E(h);
  }
  function b(h) {
    if (h === null || h === 60 || h === 61 || h === 62 || h === 96)
      return e(h);
    if (h === 34 || h === 39)
      return t.consume(h), s = h, q;
    if (T(h))
      return t.consume(h), b;
    return O(h);
  }
  function q(h) {
    if (h === s)
      return t.consume(h), s = null, V;
    if (h === null || S(h))
      return e(h);
    return t.consume(h), q;
  }
  function O(h) {
    if (h === null || h === 34 || h === 39 || h === 47 || h === 60 || h === 61 || h === 62 || h === 96 || B(h))
      return R(h);
    return t.consume(h), O;
  }
  function V(h) {
    if (h === 47 || h === 62 || T(h))
      return E(h);
    return e(h);
  }
  function d(h) {
    if (h === 62)
      return t.consume(h), v;
    return e(h);
  }
  function v(h) {
    if (h === null || S(h))
      return _(h);
    if (T(h))
      return t.consume(h), v;
    return e(h);
  }
  function _(h) {
    if (h === 45 && o === 2)
      return t.consume(h), U;
    if (h === 60 && o === 1)
      return t.consume(h), j;
    if (h === 62 && o === 4)
      return t.consume(h), at;
    if (h === 63 && o === 3)
      return t.consume(h), m;
    if (h === 93 && o === 5)
      return t.consume(h), ot;
    if (S(h) && (o === 6 || o === 7))
      return t.exit("htmlFlowData"), t.check(_r2, pt, L)(h);
    if (h === null || S(h))
      return t.exit("htmlFlowData"), L(h);
    return t.consume(h), _;
  }
  function L(h) {
    return t.check(_t, P, pt)(h);
  }
  function P(h) {
    return t.enter("lineEnding"), t.consume(h), t.exit("lineEnding"), F;
  }
  function F(h) {
    if (h === null || S(h))
      return L(h);
    return t.enter("htmlFlowData"), _(h);
  }
  function U(h) {
    if (h === 45)
      return t.consume(h), m;
    return _(h);
  }
  function j(h) {
    if (h === 47)
      return t.consume(h), i = "", nt;
    return _(h);
  }
  function nt(h) {
    if (h === 62) {
      let rt = i.toLowerCase();
      if (ke.includes(rt))
        return t.consume(h), at;
      return _(h);
    }
    if (G(h) && i.length < 8)
      return t.consume(h), i += String.fromCharCode(h), nt;
    return _(h);
  }
  function ot(h) {
    if (h === 93)
      return t.consume(h), m;
    return _(h);
  }
  function m(h) {
    if (h === 62)
      return t.consume(h), at;
    if (h === 45 && o === 2)
      return t.consume(h), m;
    return _(h);
  }
  function at(h) {
    if (h === null || S(h))
      return t.exit("htmlFlowData"), pt(h);
    return t.consume(h), at;
  }
  function pt(h) {
    return t.exit("htmlFlow"), n(h);
  }
}
function Ur(t, n, e) {
  return r;
  function r(o) {
    return t.enter("lineEnding"), t.consume(o), t.exit("lineEnding"), t.attempt(st2, n, e);
  }
}
var be = { name: "htmlText", tokenize: jr };
function jr(t, n, e) {
  let r = this, o, a, i;
  return l;
  function l(m) {
    return t.enter("htmlText"), t.enter("htmlTextData"), t.consume(m), s;
  }
  function s(m) {
    if (m === 33)
      return t.consume(m), f;
    if (m === 47)
      return t.consume(m), R;
    if (m === 63)
      return t.consume(m), E;
    if (G(m))
      return t.consume(m), O;
    return e(m);
  }
  function f(m) {
    if (m === 45)
      return t.consume(m), u;
    if (m === 91)
      return t.consume(m), a = 0, x;
    if (G(m))
      return t.consume(m), N;
    return e(m);
  }
  function u(m) {
    if (m === 45)
      return t.consume(m), p;
    return e(m);
  }
  function c(m) {
    if (m === null)
      return e(m);
    if (m === 45)
      return t.consume(m), g;
    if (S(m))
      return i = c, j(m);
    return t.consume(m), c;
  }
  function g(m) {
    if (m === 45)
      return t.consume(m), p;
    return c(m);
  }
  function p(m) {
    return m === 62 ? U(m) : m === 45 ? g(m) : c(m);
  }
  function x(m) {
    if (m === "CDATA[".charCodeAt(a++))
      return t.consume(m), a === 6 ? A : x;
    return e(m);
  }
  function A(m) {
    if (m === null)
      return e(m);
    if (m === 93)
      return t.consume(m), z;
    if (S(m))
      return i = A, j(m);
    return t.consume(m), A;
  }
  function z(m) {
    if (m === 93)
      return t.consume(m), w;
    return A(m);
  }
  function w(m) {
    if (m === 62)
      return U(m);
    if (m === 93)
      return t.consume(m), w;
    return A(m);
  }
  function N(m) {
    if (m === null || m === 62)
      return U(m);
    if (S(m))
      return i = N, j(m);
    return t.consume(m), N;
  }
  function E(m) {
    if (m === null)
      return e(m);
    if (m === 63)
      return t.consume(m), M;
    if (S(m))
      return i = E, j(m);
    return t.consume(m), E;
  }
  function M(m) {
    return m === 62 ? U(m) : E(m);
  }
  function R(m) {
    if (G(m))
      return t.consume(m), b;
    return e(m);
  }
  function b(m) {
    if (m === 45 || W(m))
      return t.consume(m), b;
    return q(m);
  }
  function q(m) {
    if (S(m))
      return i = q, j(m);
    if (T(m))
      return t.consume(m), q;
    return U(m);
  }
  function O(m) {
    if (m === 45 || W(m))
      return t.consume(m), O;
    if (m === 47 || m === 62 || B(m))
      return V(m);
    return e(m);
  }
  function V(m) {
    if (m === 47)
      return t.consume(m), U;
    if (m === 58 || m === 95 || G(m))
      return t.consume(m), d;
    if (S(m))
      return i = V, j(m);
    if (T(m))
      return t.consume(m), V;
    return U(m);
  }
  function d(m) {
    if (m === 45 || m === 46 || m === 58 || m === 95 || W(m))
      return t.consume(m), d;
    return v(m);
  }
  function v(m) {
    if (m === 61)
      return t.consume(m), _;
    if (S(m))
      return i = v, j(m);
    if (T(m))
      return t.consume(m), v;
    return V(m);
  }
  function _(m) {
    if (m === null || m === 60 || m === 61 || m === 62 || m === 96)
      return e(m);
    if (m === 34 || m === 39)
      return t.consume(m), o = m, L;
    if (S(m))
      return i = _, j(m);
    if (T(m))
      return t.consume(m), _;
    return t.consume(m), P;
  }
  function L(m) {
    if (m === o)
      return t.consume(m), o = undefined, F;
    if (m === null)
      return e(m);
    if (S(m))
      return i = L, j(m);
    return t.consume(m), L;
  }
  function P(m) {
    if (m === null || m === 34 || m === 39 || m === 60 || m === 61 || m === 96)
      return e(m);
    if (m === 47 || m === 62 || B(m))
      return V(m);
    return t.consume(m), P;
  }
  function F(m) {
    if (m === 47 || m === 62 || B(m))
      return V(m);
    return e(m);
  }
  function U(m) {
    if (m === 62)
      return t.consume(m), t.exit("htmlTextData"), t.exit("htmlText"), n;
    return e(m);
  }
  function j(m) {
    return t.exit("htmlTextData"), t.enter("lineEnding"), t.consume(m), t.exit("lineEnding"), nt;
  }
  function nt(m) {
    return T(m) ? C(t, ot, "linePrefix", r.parser.constructs.disable.null.includes("codeIndented") ? undefined : 4)(m) : ot(m);
  }
  function ot(m) {
    return t.enter("htmlTextData"), i(m);
  }
}
var Et = { name: "labelEnd", resolveAll: Yr, resolveTo: Zr, tokenize: Jr };
var Gr = { tokenize: Kr };
var Wr = { tokenize: Xr };
var Qr = { tokenize: $r2 };
function Yr(t) {
  let n = -1, e = [];
  while (++n < t.length) {
    let r = t[n][1];
    if (e.push(t[n]), r.type === "labelImage" || r.type === "labelLink" || r.type === "labelEnd") {
      let o = r.type === "labelImage" ? 4 : 2;
      r.type = "data", n += o;
    }
  }
  if (t.length !== e.length)
    Q(t, 0, t.length, e);
  return t;
}
function Zr(t, n) {
  let e = t.length, r = 0, o, a, i;
  while (e--) {
    let u = t[e][1];
    if (o) {
      if (u.type === "link" || u.type === "labelLink" && u._inactive)
        break;
      if (t[e][0] === "enter" && u.type === "labelLink")
        u._inactive = true;
    } else if (a) {
      if (t[e][0] === "enter" && (u.type === "labelImage" || u.type === "labelLink") && !u._balanced) {
        if (o = e, u.type !== "labelLink") {
          r = 2;
          break;
        }
      }
    } else if (u.type === "labelEnd")
      a = e;
  }
  let l = { type: t[o][1].type === "labelLink" ? "link" : "image", start: { ...t[o][1].start }, end: { ...t[t.length - 1][1].end } }, s = { type: "label", start: { ...t[o][1].start }, end: { ...t[a][1].end } }, f = { type: "labelText", start: { ...t[o + r + 2][1].end }, end: { ...t[a - 2][1].start } };
  return i = [["enter", l, n], ["enter", s, n]], i = K(i, t.slice(o + 1, o + r + 3)), i = K(i, [["enter", f, n]]), i = K(i, kt(n.parser.constructs.insideSpan.null, t.slice(o + r + 4, a - 3), n)), i = K(i, [["exit", f, n], t[a - 2], t[a - 1], ["exit", s, n]]), i = K(i, t.slice(a + 1)), i = K(i, [["exit", l, n]]), Q(t, o, t.length, i), t;
}
function Jr(t, n, e) {
  let r = this, o = r._labelStarts, a, i;
  if (o) {
    while (o.length > 0 && o[o.length - 1]._balanced)
      o.pop();
    a = o[o.length - 1];
  }
  return l;
  function l(g) {
    if (!a)
      return e(g);
    if (a._inactive)
      return c(g);
    return i = r.parser.defined.includes(Z(r.sliceSerialize({ start: a.end, end: r.now() }))), t.enter("labelEnd"), t.enter("labelMarker"), t.consume(g), t.exit("labelMarker"), t.exit("labelEnd"), s;
  }
  function s(g) {
    if (g === 40)
      return t.attempt(Gr, u, i ? u : c)(g);
    if (g === 91)
      return t.attempt(Wr, u, i ? f : c)(g);
    return i ? u(g) : c(g);
  }
  function f(g) {
    return t.attempt(Qr, u, c)(g);
  }
  function u(g) {
    return o.pop(), n(g);
  }
  function c(g) {
    return a._balanced = true, e(g);
  }
}
function Kr(t, n, e) {
  return r;
  function r(c) {
    return t.enter("resource"), t.enter("resourceMarker"), t.consume(c), t.exit("resourceMarker"), o;
  }
  function o(c) {
    return B(c) ? St2(t, a)(c) : a(c);
  }
  function a(c) {
    if (c === 41)
      return u(c);
    return te(t, i, l, "resourceDestination", "resourceDestinationLiteral", "resourceDestinationLiteralMarker", "resourceDestinationRaw", "resourceDestinationString", 32)(c);
  }
  function i(c) {
    return B(c) ? St2(t, s)(c) : u(c);
  }
  function l(c) {
    return e(c);
  }
  function s(c) {
    if (c === 34 || c === 39 || c === 40)
      return ne(t, f, e, "resourceTitle", "resourceTitleMarker", "resourceTitleString")(c);
    return u(c);
  }
  function f(c) {
    return B(c) ? St2(t, u)(c) : u(c);
  }
  function u(c) {
    if (c === 41)
      return t.enter("resourceMarker"), t.consume(c), t.exit("resourceMarker"), t.exit("resource"), n;
    return e(c);
  }
}
function Xr(t, n, e) {
  let r = this;
  return o;
  function o(l) {
    return ee.call(r, t, a, i, "reference", "referenceMarker", "referenceString")(l);
  }
  function a(l) {
    return r.parser.defined.includes(Z(r.sliceSerialize(r.events[r.events.length - 1][1]).slice(1, -1))) ? n(l) : e(l);
  }
  function i(l) {
    return e(l);
  }
}
function $r2(t, n, e) {
  return r;
  function r(a) {
    return t.enter("reference"), t.enter("referenceMarker"), t.consume(a), t.exit("referenceMarker"), o;
  }
  function o(a) {
    if (a === 93)
      return t.enter("referenceMarker"), t.consume(a), t.exit("referenceMarker"), t.exit("reference"), n;
    return e(a);
  }
}
var we = { name: "labelStartImage", resolveAll: Et.resolveAll, tokenize: ti };
function ti(t, n, e) {
  let r = this, o;
  return a;
  function a(s) {
    return t.enter("labelImage"), t.enter("labelImageMarker"), t.consume(s), t.exit("labelImageMarker"), i;
  }
  function i(s) {
    if (s === 91)
      return t.enter("labelMarker"), t.consume(s), t.exit("labelMarker"), o = t.exit("labelImage"), l;
    return e(s);
  }
  function l(s) {
    if (s === 94 && "_hiddenFootnoteSupport" in r.parser.constructs)
      return e(s);
    return r._labelStarts = r._labelStarts || [], r._labelStarts.push(o), n(s);
  }
}
var ye2 = { name: "labelStartLink", resolveAll: Et.resolveAll, tokenize: ei };
function ei(t, n, e) {
  let r = this, o;
  return a;
  function a(l) {
    return t.enter("labelLink"), t.enter("labelMarker"), t.consume(l), t.exit("labelMarker"), o = t.exit("labelLink"), i;
  }
  function i(l) {
    if (l === 94 && "_hiddenFootnoteSupport" in r.parser.constructs)
      return e(l);
    return r._labelStarts = r._labelStarts || [], r._labelStarts.push(o), n(l);
  }
}
var Ut2 = { name: "lineEnding", tokenize: ni };
function ni(t, n) {
  return e;
  function e(r) {
    return t.enter("lineEnding"), t.consume(r), t.exit("lineEnding"), C(t, n, "linePrefix");
  }
}
var Lt = { name: "thematicBreak", tokenize: ri };
function ri(t, n, e) {
  let r = 0, o;
  return a;
  function a(f) {
    return t.enter("thematicBreak"), i(f);
  }
  function i(f) {
    return o = f, l(f);
  }
  function l(f) {
    if (f === o)
      return t.enter("thematicBreakSequence"), s(f);
    if (r >= 3 && (f === null || S(f)))
      return t.exit("thematicBreak"), n(f);
    return e(f);
  }
  function s(f) {
    if (f === o)
      return t.consume(f), r++, s;
    return t.exit("thematicBreakSequence"), T(f) ? C(t, l, "whitespace")(f) : l(f);
  }
}
var J = { continuation: { tokenize: li }, exit: si, name: "list", tokenize: ai };
var ii = { partial: true, tokenize: ci };
var oi = { partial: true, tokenize: ui };
function ai(t, n, e) {
  let r = this, o = r.events[r.events.length - 1], a = o && o[1].type === "linePrefix" ? o[2].sliceSerialize(o[1], true).length : 0, i = 0;
  return l;
  function l(p) {
    let x = r.containerState.type || (p === 42 || p === 43 || p === 45 ? "listUnordered" : "listOrdered");
    if (x === "listUnordered" ? !r.containerState.marker || p === r.containerState.marker : Ot(p)) {
      if (!r.containerState.type)
        r.containerState.type = x, t.enter(x, { _container: true });
      if (x === "listUnordered")
        return t.enter("listItemPrefix"), p === 42 || p === 45 ? t.check(Lt, e, f)(p) : f(p);
      if (!r.interrupt || p === 49)
        return t.enter("listItemPrefix"), t.enter("listItemValue"), s(p);
    }
    return e(p);
  }
  function s(p) {
    if (Ot(p) && ++i < 10)
      return t.consume(p), s;
    if ((!r.interrupt || i < 2) && (r.containerState.marker ? p === r.containerState.marker : p === 41 || p === 46))
      return t.exit("listItemValue"), f(p);
    return e(p);
  }
  function f(p) {
    return t.enter("listItemMarker"), t.consume(p), t.exit("listItemMarker"), r.containerState.marker = r.containerState.marker || p, t.check(st2, r.interrupt ? e : u, t.attempt(ii, g, c));
  }
  function u(p) {
    return r.containerState.initialBlankLine = true, a++, g(p);
  }
  function c(p) {
    if (T(p))
      return t.enter("listItemPrefixWhitespace"), t.consume(p), t.exit("listItemPrefixWhitespace"), g;
    return e(p);
  }
  function g(p) {
    return r.containerState.size = a + r.sliceSerialize(t.exit("listItemPrefix"), true).length, n(p);
  }
}
function li(t, n, e) {
  let r = this;
  return r.containerState._closeFlow = undefined, t.check(st2, o, a);
  function o(l) {
    return r.containerState.furtherBlankLines = r.containerState.furtherBlankLines || r.containerState.initialBlankLine, C(t, n, "listItemIndent", r.containerState.size + 1)(l);
  }
  function a(l) {
    if (r.containerState.furtherBlankLines || !T(l))
      return r.containerState.furtherBlankLines = undefined, r.containerState.initialBlankLine = undefined, i(l);
    return r.containerState.furtherBlankLines = undefined, r.containerState.initialBlankLine = undefined, t.attempt(oi, n, i)(l);
  }
  function i(l) {
    return r.containerState._closeFlow = true, r.interrupt = undefined, C(t, t.attempt(J, n, e), "linePrefix", r.parser.constructs.disable.null.includes("codeIndented") ? undefined : 4)(l);
  }
}
function ui(t, n, e) {
  let r = this;
  return C(t, o, "listItemIndent", r.containerState.size + 1);
  function o(a) {
    let i = r.events[r.events.length - 1];
    return i && i[1].type === "listItemIndent" && i[2].sliceSerialize(i[1], true).length === r.containerState.size ? n(a) : e(a);
  }
}
function si(t) {
  t.exit(this.containerState.type);
}
function ci(t, n, e) {
  let r = this;
  return C(t, o, "listItemPrefixWhitespace", r.parser.constructs.disable.null.includes("codeIndented") ? undefined : 5);
  function o(a) {
    let i = r.events[r.events.length - 1];
    return !T(a) && i && i[1].type === "listItemPrefixWhitespace" ? n(a) : e(a);
  }
}
var re = { name: "setextUnderline", resolveTo: pi, tokenize: fi };
function pi(t, n) {
  let e = new dt, r = t.length, o, a, i;
  while (r--)
    if (t[r][0] === "enter") {
      if (t[r][1].type === "content") {
        o = r;
        break;
      }
      if (t[r][1].type === "paragraph")
        a = r;
    } else {
      if (t[r][1].type === "content")
        e.add(r, 1, []);
      if (!i && t[r][1].type === "definition")
        i = r;
    }
  let l = { type: "setextHeading", start: { ...t[o][1].start }, end: { ...t[t.length - 1][1].end } };
  if (t[a][1].type = "setextHeadingText", i)
    e.add(a, 0, [["enter", l, n]]), e.add(i + 1, 0, [["exit", t[o][1], n]]), t[o][1].end = { ...t[i][1].end };
  else
    t[o][1] = l;
  return e.add(t.length, 0, [["exit", l, n]]), e.consume(t), t;
}
function fi(t, n, e) {
  let r = this, o;
  return a;
  function a(f) {
    let u = r.events.length, c;
    while (u--)
      if (r.events[u][1].type !== "lineEnding" && r.events[u][1].type !== "linePrefix" && r.events[u][1].type !== "content") {
        c = r.events[u][1].type === "paragraph";
        break;
      }
    if (!r.parser.lazy[r.now().line] && (r.interrupt || c))
      return t.enter("setextHeadingLine"), o = f, i(f);
    return e(f);
  }
  function i(f) {
    return t.enter("setextHeadingLineSequence"), l(f);
  }
  function l(f) {
    if (f === o)
      return t.consume(f), l;
    return t.exit("setextHeadingLineSequence"), T(f) ? C(t, s, "lineSuffix")(f) : s(f);
  }
  function s(f) {
    if (f === null || S(f))
      return t.exit("setextHeadingLine"), n(f);
    return e(f);
  }
}
var fn = { tokenize: mi };
function mi(t) {
  let n = this, e = t.attempt(st2, r, t.attempt(this.parser.constructs.flowInitial, o, C(t, t.attempt(this.parser.constructs.flow, o, t.attempt(me2, o)), "linePrefix")));
  return e;
  function r(a) {
    if (a === null) {
      t.consume(a);
      return;
    }
    return t.enter("lineEndingBlank"), t.consume(a), t.exit("lineEndingBlank"), n.currentConstruct = undefined, e;
  }
  function o(a) {
    if (a === null) {
      t.consume(a);
      return;
    }
    return t.enter("lineEnding"), t.consume(a), t.exit("lineEnding"), n.currentConstruct = undefined, e;
  }
}
var mn = { resolveAll: kn() };
var hn = dn("string");
var gn = dn("text");
function dn(t) {
  return { resolveAll: kn(t === "text" ? hi : undefined), tokenize: n };
  function n(e) {
    let r = this, o = this.parser.constructs[t], a = e.attempt(o, i, l);
    return i;
    function i(u) {
      return f(u) ? a(u) : l(u);
    }
    function l(u) {
      if (u === null) {
        e.consume(u);
        return;
      }
      return e.enter("data"), e.consume(u), s;
    }
    function s(u) {
      if (f(u))
        return e.exit("data"), a(u);
      return e.consume(u), s;
    }
    function f(u) {
      if (u === null)
        return true;
      let c = o[u], g = -1;
      if (c)
        while (++g < c.length) {
          let p = c[g];
          if (!p.previous || p.previous.call(r, r.previous))
            return true;
        }
      return false;
    }
  }
}
function kn(t) {
  return n;
  function n(e, r) {
    let o = -1, a;
    while (++o <= e.length)
      if (a === undefined) {
        if (e[o] && e[o][1].type === "data")
          a = o, o++;
      } else if (!e[o] || e[o][1].type !== "data") {
        if (o !== a + 2)
          e[a][1].end = e[o - 1][1].end, e.splice(a + 2, o - a - 2), o = a + 2;
        a = undefined;
      }
    return t ? t(e, r) : e;
  }
}
function hi(t, n) {
  let e = new dt, r = 0;
  while (++r <= t.length)
    if ((r === t.length || t[r][1].type === "lineEnding") && t[r - 1][1].type === "data") {
      let o = t[r - 1][1], a = n.sliceStream(o), i = a.length, l = -1, s = 0, f;
      while (i--) {
        let u = a[i];
        if (typeof u === "string") {
          l = u.length;
          while (u.charCodeAt(l - 1) === 32)
            s++, l--;
          if (l)
            break;
          l = -1;
        } else if (u === -2)
          f = true, s++;
        else if (u === -1)
          ;
        else {
          i++;
          break;
        }
      }
      if (n._contentTypeTextTrailing && r === t.length)
        s = 0;
      if (s) {
        let u = { type: r === t.length || f || s < 2 ? "lineSuffix" : "hardBreakTrailing", start: { _bufferIndex: i ? l : o.start._bufferIndex + l, _index: o.start._index + i, line: o.end.line, column: o.end.column - s, offset: o.end.offset - s }, end: { ...o.end } };
        if (o.end = { ...u.start }, o.start.offset === o.end.offset)
          Object.assign(o, u);
        else
          e.add(r, 0, [["enter", u, n], ["exit", u, n]]);
      }
      r++;
    }
  return e.consume(t), t;
}
var gi = { [42]: J, [43]: J, [45]: J, [48]: J, [49]: J, [50]: J, [51]: J, [52]: J, [53]: J, [54]: J, [55]: J, [56]: J, [57]: J, [62]: Zt };
var di = { [91]: he };
var ki = { [-2]: Ht, [-1]: Ht, [32]: Ht };
var xi = { [35]: de, [42]: Lt, [45]: [re, Lt], [60]: xe, [61]: re, [95]: Lt, [96]: Xt, [126]: Xt };
var bi = { [38]: Kt2, [92]: Jt2 };
var wi = { [-5]: Ut2, [-4]: Ut2, [-3]: Ut2, [33]: we, [38]: Kt2, [42]: vt2, [60]: [ce, be], [91]: ye2, [92]: [ge, Jt2], [93]: Et, [95]: vt2, [96]: pe };
var yi = { null: [vt2, mn] };
var Si = { null: [42, 95] };
var Ei = { null: [] };
function xn(t, n, e) {
  let r = { _bufferIndex: -1, _index: 0, line: e && e.line || 1, column: e && e.column || 1, offset: e && e.offset || 0 }, o = {}, a = [], i = [], l = [], s = true, f = { attempt: V(q), check: V(O), consume: M, enter: R, exit: b, interrupt: V(O, { interrupt: true }) }, u = { code: null, containerState: {}, defineSkip: w, events: [], now: z, parser: t, previous: null, sliceSerialize: x, sliceStream: A, write: p }, c = n.tokenize.call(u, f), g;
  if (n.resolveAll)
    a.push(n);
  return u;
  function p(L) {
    if (i = K(i, L), N(), i[i.length - 1] !== null)
      return [];
    return d(n, 0), u.events = kt(a, u.events, u), u.events;
  }
  function x(L, P) {
    return Ti(A(L), P);
  }
  function A(L) {
    return Li(i, L);
  }
  function z() {
    let { _bufferIndex: L, _index: P, line: F, column: U, offset: j } = r;
    return { _bufferIndex: L, _index: P, line: F, column: U, offset: j };
  }
  function w(L) {
    o[L.line] = L.column, _();
  }
  function N() {
    while (r._index < i.length) {
      let L = i[r._index];
      if (typeof L === "string") {
        let P = r._index;
        if (r._bufferIndex < 0)
          r._bufferIndex = 0;
        while (r._index === P && r._bufferIndex < L.length)
          E(L.charCodeAt(r._bufferIndex));
      } else
        E(L);
    }
  }
  function E(L) {
    s = undefined, g = L, c = c(L);
  }
  function M(L) {
    if (S(L))
      r.line++, r.column = 1, r.offset += L === -3 ? 2 : 1, _();
    else if (L !== -1)
      r.column++, r.offset++;
    if (r._bufferIndex < 0)
      r._index++;
    else if (r._bufferIndex++, r._bufferIndex === i[r._index].length)
      r._bufferIndex = -1, r._index++;
    u.previous = L, s = true;
  }
  function R(L, P) {
    let F = P || {};
    return F.type = L, F.start = z(), u.events.push(["enter", F, u]), l.push(F), F;
  }
  function b(L) {
    let P = l.pop();
    return P.end = z(), u.events.push(["exit", P, u]), P;
  }
  function q(L, P) {
    d(L, P.from);
  }
  function O(L, P) {
    P.restore();
  }
  function V(L, P) {
    return F;
    function F(U, j, nt) {
      let ot, m, at, pt;
      return Array.isArray(U) ? rt(U) : ("tokenize" in U) ? rt([U]) : h(U);
      function h(Y) {
        return Bt;
        function Bt(ft) {
          let At = ft !== null && Y[ft], bt = ft !== null && Y.null, ae = [...Array.isArray(At) ? At : At ? [At] : [], ...Array.isArray(bt) ? bt : bt ? [bt] : []];
          return rt(ae)(ft);
        }
      }
      function rt(Y) {
        if (ot = Y, m = 0, Y.length === 0)
          return nt;
        return Ct(Y[m]);
      }
      function Ct(Y) {
        return Bt;
        function Bt(ft) {
          if (pt = v(), at = Y, !Y.partial)
            u.currentConstruct = Y;
          if (Y.name && u.parser.constructs.disable.null.includes(Y.name))
            return Gt(ft);
          return Y.tokenize.call(P ? Object.assign(Object.create(u), P) : u, f, jt, Gt)(ft);
        }
      }
      function jt(Y) {
        return s = true, L(at, pt), j;
      }
      function Gt(Y) {
        if (s = true, pt.restore(), ++m < ot.length)
          return Ct(ot[m]);
        return nt;
      }
    }
  }
  function d(L, P) {
    if (L.resolveAll && !a.includes(L))
      a.push(L);
    if (L.resolve)
      Q(u.events, P, u.events.length - P, L.resolve(u.events.slice(P), u));
    if (L.resolveTo)
      u.events = L.resolveTo(u.events, u);
  }
  function v() {
    let L = z(), { previous: P, currentConstruct: F } = u, U = u.events.length, j = Array.from(l);
    return { from: U, restore: nt };
    function nt() {
      r = L, u.previous = P, u.currentConstruct = F, u.events.length = U, l = j, _();
    }
  }
  function _() {
    if (r.line in o && r.column < 2)
      r.column = o[r.line], r.offset += o[r.line] - 1;
  }
}
function Li(t, n) {
  let e = n.start._index, r = n.start._bufferIndex, o = n.end._index, a = n.end._bufferIndex, i;
  if (e === o)
    i = [t[e].slice(r, a)];
  else {
    if (i = t.slice(e, o), r > -1) {
      let l = i[0];
      if (typeof l === "string")
        i[0] = l.slice(r);
      else
        i.shift();
    }
    if (a > 0)
      i.push(t[o].slice(0, a));
  }
  return i;
}
function Ti(t, n) {
  let e = -1, r = [], o;
  while (++e < t.length) {
    let a = t[e], i;
    if (typeof a === "string")
      i = a;
    else
      switch (a) {
        case -5: {
          i = "\r";
          break;
        }
        case -4: {
          i = `
`;
          break;
        }
        case -3: {
          i = `\r
`;
          break;
        }
        case -2: {
          i = n ? " " : "\t";
          break;
        }
        case -1: {
          if (!n && o)
            continue;
          i = " ";
          break;
        }
        default:
          i = String.fromCharCode(a);
      }
    o = a === -2, r.push(i);
  }
  return r.join("");
}
function Ee2(t) {
  let r = { constructs: Qt([Se2, ...(t || {}).extensions || []]), content: o(an), defined: [], document: o(sn), flow: o(fn), lazy: {}, string: o(hn), text: o(gn) };
  return r;
  function o(a) {
    return i;
    function i(l) {
      return xn(r, a, l);
    }
  }
}
function Le(t) {
  while (!$t(t))
    ;
  return t;
}
var bn = /[\0\t\n\r]/g;
function Te2() {
  let t = 1, n = "", e = true, r;
  return o;
  function o(a, i, l) {
    a = n + (typeof a === "string" ? a.toString() : new TextDecoder(i || undefined).decode(a));
    let s = [], f = 0;
    if (n = "", e) {
      if (a.charCodeAt(0) === 65279)
        f++;
      e = undefined;
    }
    while (f < a.length) {
      bn.lastIndex = f;
      let u = bn.exec(a), c = u && u.index !== undefined ? u.index : a.length, g = a.charCodeAt(c);
      if (!u) {
        n = a.slice(f);
        break;
      }
      if (g === 10 && f === c && r)
        s.push(-3), r = undefined;
      else {
        if (r)
          s.push(-5), r = undefined;
        if (f < c)
          s.push(a.slice(f, c)), t += c - f;
        switch (g) {
          case 0: {
            s.push(65533), t++;
            break;
          }
          case 9: {
            let p = Math.ceil(t / 4) * 4;
            s.push(-2);
            while (t++ < p)
              s.push(-1);
            break;
          }
          case 10: {
            s.push(-4), t = 1;
            break;
          }
          default:
            r = true, t = 1;
        }
      }
      f = c + 1;
    }
    if (l) {
      if (r)
        s.push(-5);
      if (n)
        s.push(n);
      s.push(null);
    }
    return s;
  }
}
var Ci = /\\([!-/:-@[-`{-~])|&(#(?:\d{1,7}|x[\da-f]{1,6})|[\da-z]{1,31});/gi;
function wn(t) {
  return t.replace(Ci, Ai);
}
function Ai(t, n, e) {
  if (n)
    return n;
  if (e.charCodeAt(0) === 35) {
    let o = e.charCodeAt(1), a = o === 120 || o === 88;
    return Yt2(e.slice(a ? 2 : 1), a ? 16 : 10);
  }
  return qt2(e) || t;
}
function Ft2(t) {
  if (!t || typeof t !== "object")
    return "";
  if ("position" in t || "type" in t)
    return yn(t.position);
  if ("start" in t || "end" in t)
    return yn(t);
  if ("line" in t || "column" in t)
    return Ce(t);
  return "";
}
function Ce(t) {
  return Sn2(t && t.line) + ":" + Sn2(t && t.column);
}
function yn(t) {
  return Ce(t && t.start) + "-" + Ce(t && t.end);
}
function Sn2(t) {
  return t && typeof t === "number" ? t : 1;
}
var Ln = {}.hasOwnProperty;
function Tn(t, n, e) {
  if (n && typeof n === "object")
    e = n, n = undefined;
  return Ii(e)(Le(Ee2(e).document().write(Te2()(t, n, true))));
}
function Ii(t) {
  let n = { afterExit: [], beforeEnter: [], transforms: [], canContainEols: ["emphasis", "fragment", "heading", "paragraph", "strong"], enter: { autolink: i(Je), autolinkProtocol: d, autolinkEmail: d, atxHeading: i(Qe), blockQuote: i(At), characterEscape: d, characterReference: d, codeFenced: i(bt), codeFencedFenceInfo: l, codeFencedFenceMeta: l, codeIndented: i(bt, l), codeText: i(ae, l), codeTextData: d, data: d, codeFlowValue: d, definition: i(Wn), definitionDestinationString: l, definitionLabelString: l, definitionTitleString: l, emphasis: i(Qn), hardBreakEscape: i(Ye), hardBreakTrailing: i(Ye), htmlFlow: i(Ze, l), htmlFlowData: d, htmlText: i(Ze, l), htmlTextData: d, image: i(Yn), label: l, link: i(Je), listItem: i(Zn), listItemValue: p, listOrdered: i(Ke, g), listUnordered: i(Ke), paragraph: i(Jn), reference: rt, referenceString: l, resourceDestinationString: l, resourceTitleString: l, setextHeading: i(Qe), strong: i(Kn), thematicBreak: i($n) }, exit: { atxHeading: f(), atxHeadingSequence: b, autolink: f(), autolinkEmail: ft, autolinkProtocol: Bt, blockQuote: f(), characterEscapeValue: v, characterReferenceMarkerHexadecimal: jt, characterReferenceMarkerNumeric: jt, characterReferenceValue: Gt, characterReference: Y, codeFenced: f(w), codeFencedFence: z, codeFencedFenceInfo: x, codeFencedFenceMeta: A, codeFlowValue: v, codeIndented: f(N), codeText: f(U), codeTextData: v, data: v, definition: f(), definitionDestinationString: R, definitionLabelString: E, definitionTitleString: M, emphasis: f(), hardBreakEscape: f(L), hardBreakTrailing: f(L), htmlFlow: f(P), htmlFlowData: v, htmlText: f(F), htmlTextData: v, image: f(nt), label: m, labelText: ot, lineEnding: _, link: f(j), listItem: f(), listOrdered: f(), listUnordered: f(), paragraph: f(), referenceString: Ct, resourceDestinationString: at, resourceTitleString: pt, resource: h, setextHeading: f(V), setextHeadingLineSequence: O, setextHeadingText: q, strong: f(), thematicBreak: f() } };
  Cn(n, (t || {}).mdastExtensions || []);
  let e = {};
  return r;
  function r(k) {
    let y = { type: "root", children: [], position: undefined }, I = { stack: [y], tokenStack: [], config: n, enter: s, exit: u, buffer: l, resume: c, data: e }, D = [], X = [], H = -1;
    while (++H < k.length)
      if (X.push(k[H]), k[H][1].type === "listOrdered" || k[H][1].type === "listUnordered")
        if (k[H][0] === "enter")
          D.push(X.length - 1);
        else {
          let tt = D.pop();
          a(X, tt);
        }
    k = X, H = -1;
    while (++H < k.length) {
      let tt = n[k[H][0]];
      if (k[H][0] === "enter" && n.beforeEnter.length > 0)
        o(n.beforeEnter, { ...I, sliceSerialize: k[H][2].sliceSerialize }, k[H][1]);
      if (Ln.call(tt, k[H][1].type))
        tt[k[H][1].type].call({ ...I, sliceSerialize: k[H][2].sliceSerialize }, k[H][1]);
      if (k[H][0] === "exit" && n.afterExit.length > 0)
        o(n.afterExit, { ...I, sliceSerialize: k[H][2].sliceSerialize }, k[H][1]);
    }
    if (I.tokenStack.length > 0) {
      let tt = I.tokenStack[I.tokenStack.length - 1];
      (tt[1] || En).call(I, undefined, tt[0]);
    }
    y.position = { start: xt2(k.length > 0 ? k[0][1].start : { line: 1, column: 1, offset: 0 }), end: xt2(k.length > 0 ? k[k.length - 2][1].end : { line: 1, column: 1, offset: 0 }) }, H = -1;
    while (++H < n.transforms.length)
      y = n.transforms[H](y) || y;
    return y;
  }
  function o(k, y, I) {
    let D = -1;
    while (++D < k.length)
      k[D].call(y, I);
  }
  function a(k, y) {
    let I = k.length - 1, D = y - 1, X = -1, H = false, tt, lt, Pt, Mt, Nt = [];
    while (++D <= I) {
      let et = k[D];
      switch (et[1].type) {
        case "listUnordered":
        case "listOrdered":
        case "blockQuote": {
          if (et[0] === "enter")
            X++;
          else
            X--;
          Mt = undefined;
          break;
        }
        case "lineEndingBlank": {
          if (et[0] === "enter") {
            if (tt && !Mt && !X && !Pt)
              Pt = D;
            Mt = undefined;
          }
          break;
        }
        case "linePrefix":
        case "listItemValue":
        case "listItemMarker":
        case "listItemPrefix":
        case "listItemPrefixWhitespace":
          break;
        default:
          Mt = undefined;
      }
      if (!X && et[0] === "enter" && et[1].type === "listItemPrefix" || X === -1 && et[0] === "exit" && (et[1].type === "listUnordered" || et[1].type === "listOrdered")) {
        if (tt) {
          let It = D;
          lt = undefined;
          while (It--) {
            let mt = k[It];
            if (mt[1].type === "lineEnding" || mt[1].type === "lineEndingBlank") {
              if (mt[0] === "exit")
                continue;
              if (lt)
                k[lt][1].type = "lineEndingBlank", H = true;
              mt[1].type = "lineEnding", lt = It;
            } else if (mt[1].type === "linePrefix" || mt[1].type === "blockQuotePrefix" || mt[1].type === "blockQuotePrefixWhitespace" || mt[1].type === "blockQuoteMarker" || mt[1].type === "listItemIndent")
              ;
            else
              break;
          }
          if (Pt && (!lt || Pt < lt))
            tt._spread = true;
          tt.end = Object.assign({}, lt ? k[lt][1].start : et[1].end), Nt.push({ at: lt || D, event: ["exit", tt, et[2]] });
        }
        if (et[1].type === "listItemPrefix") {
          let It = { type: "listItem", _spread: false, start: Object.assign({}, et[1].start), end: undefined };
          tt = It, Nt.push({ at: D, event: ["enter", It, et[2]] }), Pt = undefined, Mt = true;
        }
      }
    }
    let Xe = k.splice(y), le = 0;
    D = -1;
    while (++D < Xe.length) {
      while (le < Nt.length && Nt[le].at === y + D)
        k.push(Nt[le++].event);
      k.push(Xe[D]);
    }
    k[y][1]._spread = H;
  }
  function i(k, y) {
    return I;
    function I(D) {
      if (s.call(this, k(D), D), y)
        y.call(this, D);
    }
  }
  function l() {
    this.stack.push({ type: "fragment", children: [] });
  }
  function s(k, y, I) {
    this.stack[this.stack.length - 1].children.push(k), this.stack.push(k), this.tokenStack.push([y, I || undefined]), k.position = { start: xt2(y.start), end: undefined };
  }
  function f(k) {
    return y;
    function y(I) {
      if (k)
        k.call(this, I);
      u.call(this, I);
    }
  }
  function u(k, y) {
    let I = this.stack.pop(), D = this.tokenStack.pop();
    if (!D)
      throw Error("Cannot close `" + k.type + "` (" + Ft2({ start: k.start, end: k.end }) + "): it’s not open");
    if (D[0].type !== k.type)
      if (y)
        y.call(this, k, D[0]);
      else
        (D[1] || En).call(this, k, D[0]);
    I.position.end = xt2(k.end);
  }
  function c() {
    return Wt(this.stack.pop());
  }
  function g() {
    this.data.expectingFirstListItemValue = true;
  }
  function p(k) {
    if (this.data.expectingFirstListItemValue) {
      let y = this.stack[this.stack.length - 2];
      y.start = Number.parseInt(this.sliceSerialize(k), 10), this.data.expectingFirstListItemValue = undefined;
    }
  }
  function x() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.lang = k;
  }
  function A() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.meta = k;
  }
  function z() {
    if (this.data.flowCodeInside)
      return;
    this.buffer(), this.data.flowCodeInside = true;
  }
  function w() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.value = k.replace(/^(\r?\n|\r)|(\r?\n|\r)$/g, ""), this.data.flowCodeInside = undefined;
  }
  function N() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.value = k.replace(/(\r?\n|\r)$/g, "");
  }
  function E(k) {
    let y = this.resume(), I = this.stack[this.stack.length - 1];
    I.label = y, I.identifier = Z(this.sliceSerialize(k)).toLowerCase();
  }
  function M() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.title = k;
  }
  function R() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.url = k;
  }
  function b(k) {
    let y = this.stack[this.stack.length - 1];
    if (!y.depth) {
      let I = this.sliceSerialize(k).length;
      y.depth = I;
    }
  }
  function q() {
    this.data.setextHeadingSlurpLineEnding = true;
  }
  function O(k) {
    let y = this.stack[this.stack.length - 1];
    y.depth = this.sliceSerialize(k).codePointAt(0) === 61 ? 1 : 2;
  }
  function V() {
    this.data.setextHeadingSlurpLineEnding = undefined;
  }
  function d(k) {
    let I = this.stack[this.stack.length - 1].children, D = I[I.length - 1];
    if (!D || D.type !== "text")
      D = Xn(), D.position = { start: xt2(k.start), end: undefined }, I.push(D);
    this.stack.push(D);
  }
  function v(k) {
    let y = this.stack.pop();
    y.value += this.sliceSerialize(k), y.position.end = xt2(k.end);
  }
  function _(k) {
    let y = this.stack[this.stack.length - 1];
    if (this.data.atHardBreak) {
      let I = y.children[y.children.length - 1];
      I.position.end = xt2(k.end), this.data.atHardBreak = undefined;
      return;
    }
    if (!this.data.setextHeadingSlurpLineEnding && n.canContainEols.includes(y.type))
      d.call(this, k), v.call(this, k);
  }
  function L() {
    this.data.atHardBreak = true;
  }
  function P() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.value = k;
  }
  function F() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.value = k;
  }
  function U() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.value = k;
  }
  function j() {
    let k = this.stack[this.stack.length - 1];
    if (this.data.inReference) {
      let y = this.data.referenceType || "shortcut";
      k.type += "Reference", k.referenceType = y, delete k.url, delete k.title;
    } else
      delete k.identifier, delete k.label;
    this.data.referenceType = undefined;
  }
  function nt() {
    let k = this.stack[this.stack.length - 1];
    if (this.data.inReference) {
      let y = this.data.referenceType || "shortcut";
      k.type += "Reference", k.referenceType = y, delete k.url, delete k.title;
    } else
      delete k.identifier, delete k.label;
    this.data.referenceType = undefined;
  }
  function ot(k) {
    let y = this.sliceSerialize(k), I = this.stack[this.stack.length - 2];
    I.label = wn(y), I.identifier = Z(y).toLowerCase();
  }
  function m() {
    let k = this.stack[this.stack.length - 1], y = this.resume(), I = this.stack[this.stack.length - 1];
    if (this.data.inReference = true, I.type === "link") {
      let D = k.children;
      I.children = D;
    } else
      I.alt = y;
  }
  function at() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.url = k;
  }
  function pt() {
    let k = this.resume(), y = this.stack[this.stack.length - 1];
    y.title = k;
  }
  function h() {
    this.data.inReference = undefined;
  }
  function rt() {
    this.data.referenceType = "collapsed";
  }
  function Ct(k) {
    let y = this.resume(), I = this.stack[this.stack.length - 1];
    I.label = y, I.identifier = Z(this.sliceSerialize(k)).toLowerCase(), this.data.referenceType = "full";
  }
  function jt(k) {
    this.data.characterReferenceType = k.type;
  }
  function Gt(k) {
    let y = this.sliceSerialize(k), I = this.data.characterReferenceType, D;
    if (I)
      D = Yt2(y, I === "characterReferenceMarkerNumeric" ? 10 : 16), this.data.characterReferenceType = undefined;
    else
      D = qt2(y);
    let X = this.stack[this.stack.length - 1];
    X.value += D;
  }
  function Y(k) {
    let y = this.stack.pop();
    y.position.end = xt2(k.end);
  }
  function Bt(k) {
    v.call(this, k);
    let y = this.stack[this.stack.length - 1];
    y.url = this.sliceSerialize(k);
  }
  function ft(k) {
    v.call(this, k);
    let y = this.stack[this.stack.length - 1];
    y.url = "mailto:" + this.sliceSerialize(k);
  }
  function At() {
    return { type: "blockquote", children: [], position: undefined };
  }
  function bt() {
    return { type: "code", lang: null, meta: null, value: "", position: undefined };
  }
  function ae() {
    return { type: "inlineCode", value: "", position: undefined };
  }
  function Wn() {
    return { type: "definition", identifier: "", label: null, title: null, url: "", position: undefined };
  }
  function Qn() {
    return { type: "emphasis", children: [], position: undefined };
  }
  function Qe() {
    return { type: "heading", depth: 0, children: [], position: undefined };
  }
  function Ye() {
    return { type: "break", position: undefined };
  }
  function Ze() {
    return { type: "html", value: "", position: undefined };
  }
  function Yn() {
    return { type: "image", title: null, url: "", alt: null, position: undefined };
  }
  function Je() {
    return { type: "link", title: null, url: "", children: [], position: undefined };
  }
  function Ke(k) {
    return { type: "list", ordered: k.type === "listOrdered", start: null, spread: k._spread, children: [], position: undefined };
  }
  function Zn(k) {
    return { type: "listItem", spread: k._spread, checked: null, children: [], position: undefined };
  }
  function Jn() {
    return { type: "paragraph", children: [], position: undefined };
  }
  function Kn() {
    return { type: "strong", children: [], position: undefined };
  }
  function Xn() {
    return { type: "text", value: "", position: undefined };
  }
  function $n() {
    return { type: "thematicBreak", position: undefined };
  }
}
function xt2(t) {
  return { line: t.line, column: t.column, offset: t.offset };
}
function Cn(t, n) {
  let e = -1;
  while (++e < n.length) {
    let r = n[e];
    if (Array.isArray(r))
      Cn(t, r);
    else
      qi(t, r);
  }
}
function qi(t, n) {
  let e;
  for (e in n)
    if (Ln.call(n, e))
      switch (e) {
        case "canContainEols": {
          let r = n[e];
          if (r)
            t[e].push(...r);
          break;
        }
        case "transforms": {
          let r = n[e];
          if (r)
            t[e].push(...r);
          break;
        }
        case "afterExit":
        case "beforeEnter": {
          let r = n[e];
          if (r)
            t[e].push(r);
          break;
        }
        case "enter":
        case "exit": {
          let r = n[e];
          if (r)
            Object.assign(t[e], r);
          break;
        }
      }
}
function En(t, n) {
  if (t)
    throw Error("Cannot close `" + t.type + "` (" + Ft2({ start: t.start, end: t.end }) + "): a different token (`" + n.type + "`, " + Ft2({ start: n.start, end: n.end }) + ") is open");
  throw Error("Cannot close document, a token (`" + n.type + "`, " + Ft2({ start: n.start, end: n.end }) + ") is still open");
}
function Ae(t, n) {
  let e = String(t);
  if (typeof n !== "string")
    throw TypeError("Expected character");
  let r = 0, o = e.indexOf(n);
  while (o !== -1)
    r++, o = e.indexOf(n, o + n.length);
  return r;
}
function it2() {}
function Ie(t) {
  if (typeof t !== "string")
    throw TypeError("Expected a string");
  return t.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&").replace(/-/g, "\\x2d");
}
var zt = function(t) {
  if (t === null || t === undefined)
    return Ri;
  if (typeof t === "function")
    return ie(t);
  if (typeof t === "object")
    return Array.isArray(t) ? Di(t) : Fi(t);
  if (typeof t === "string")
    return zi(t);
  throw Error("Expected function, string, or object as test");
};
function Di(t) {
  let n = [], e = -1;
  while (++e < t.length)
    n[e] = zt(t[e]);
  return ie(r);
  function r(...o) {
    let a = -1;
    while (++a < n.length)
      if (n[a].apply(this, o))
        return true;
    return false;
  }
}
function Fi(t) {
  let n = t;
  return ie(e);
  function e(r) {
    let o = r, a;
    for (a in t)
      if (o[a] !== n[a])
        return false;
    return true;
  }
}
function zi(t) {
  return ie(n);
  function n(e) {
    return e && e.type === t;
  }
}
function ie(t) {
  return n;
  function n(e, r, o) {
    return Boolean(Bi(e) && t.call(this, e, typeof r === "number" ? r : undefined, o || undefined));
  }
}
function Ri() {
  return true;
}
function Bi(t) {
  return t !== null && typeof t === "object" && "type" in t;
}
function An(t) {
  return t;
}
var In = [];
var qn = true;
var qe = false;
var Dn = "skip";
function De2(t, n, e, r) {
  let o;
  if (typeof n === "function" && typeof e !== "function")
    r = e, e = n;
  else
    o = n;
  let a = zt(o), i = r ? -1 : 1;
  l(t, undefined, [])();
  function l(s, f, u) {
    let c = s && typeof s === "object" ? s : {};
    if (typeof c.type === "string") {
      let p = typeof c.tagName === "string" ? c.tagName : typeof c.name === "string" ? c.name : undefined;
      Object.defineProperty(g, "name", { value: "node (" + An(s.type + (p ? "<" + p + ">" : "")) + ")" });
    }
    return g;
    function g() {
      let p = In, x, A, z;
      if (!n || a(s, f, u[u.length - 1] || undefined)) {
        if (p = Pi(e(s, u)), p[0] === qe)
          return p;
      }
      if ("children" in s && s.children) {
        let w = s;
        if (w.children && p[0] !== Dn) {
          A = (r ? w.children.length : -1) + i, z = u.concat(w);
          while (A > -1 && A < w.children.length) {
            let N = w.children[A];
            if (x = l(N, A, z)(), x[0] === qe)
              return x;
            A = typeof x[1] === "number" ? x[1] : A + i;
          }
        }
      }
      return p;
    }
  }
}
function Pi(t) {
  if (Array.isArray(t))
    return t;
  if (typeof t === "number")
    return [qn, t];
  return t === null || t === undefined ? In : [t];
}
function Fe(t, n, e) {
  let o = zt((e || {}).ignore || []), a = Mi(n), i = -1;
  while (++i < a.length)
    De2(t, "text", l);
  function l(f, u) {
    let c = -1, g;
    while (++c < u.length) {
      let p = u[c], x = g ? g.children : undefined;
      if (o(p, x ? x.indexOf(p) : undefined, g))
        return;
      g = p;
    }
    if (g)
      return s(f, u);
  }
  function s(f, u) {
    let c = u[u.length - 1], g = a[i][0], p = a[i][1], x = 0, z = c.children.indexOf(f), w = false, N = [];
    g.lastIndex = 0;
    let E = g.exec(f.value);
    while (E) {
      let R = E.index, b = { index: E.index, input: E.input, stack: [...u, f] }, q = p(...E, b);
      if (typeof q === "string")
        q = q.length > 0 ? { type: "text", value: q } : undefined;
      if (q === false)
        g.lastIndex = R + 1;
      else {
        if (x !== R)
          M({ type: "text", value: f.value.slice(x, R) });
        if (Array.isArray(q))
          for (let O of q)
            M(O);
        else if (q)
          M(q);
        x = R + E[0].length, w = true;
      }
      if (!g.global)
        break;
      E = g.exec(f.value);
    }
    if (w) {
      if (x < f.value.length)
        M({ type: "text", value: f.value.slice(x) });
      c.children.splice(z, 1, ...N);
    } else
      N = [f];
    return z + N.length;
    function M(R) {
      let b = N[N.length - 1];
      if (b && b.type === "text" && R.type === "text")
        b.value += R.value;
      else
        N.push(R);
    }
  }
}
function Mi(t) {
  if (!Array.isArray(t))
    throw TypeError("Expected find and replace tuple or list of tuples");
  let n = [], e = !t[0] || Array.isArray(t[0]) ? t : [t], r = -1;
  while (++r < e.length) {
    let o = e[r];
    n.push([Ni(o[0]), Oi(o[1])]);
  }
  return n;
}
function Ni(t) {
  return typeof t === "string" ? new RegExp(Ie(t), "g") : t;
}
function Oi(t) {
  return typeof t === "function" ? t : function() {
    return t;
  };
}
function Re() {
  return { transforms: [ji], enter: { literalAutolink: vi, literalAutolinkEmail: ze2, literalAutolinkHttp: ze2, literalAutolinkWww: ze2 }, exit: { literalAutolink: Ui, literalAutolinkEmail: Vi, literalAutolinkHttp: _i, literalAutolinkWww: Hi } };
}
function vi(t) {
  this.enter({ type: "link", title: null, url: "", children: [] }, t);
}
function ze2(t) {
  this.config.enter.autolinkProtocol.call(this, t);
}
function _i(t) {
  this.config.exit.autolinkProtocol.call(this, t);
}
function Hi(t) {
  this.config.exit.data.call(this, t);
  let n = this.stack[this.stack.length - 1];
  it2(n.type === "link"), n.url = "http://" + this.sliceSerialize(t);
}
function Vi(t) {
  this.config.exit.autolinkEmail.call(this, t);
}
function Ui(t) {
  this.exit(t);
}
function ji(t) {
  Fe(t, [[/(https?:\/\/|www(?=\.))([-.\w]+)([^ \t\r\n]*)/gi, Gi], [/(?<=^|\s|\p{P}|\p{S})([-.\w+]+)@([-\w]+(?:\.[-\w]+)+)/gu, Wi]], { ignore: ["link", "linkReference"] });
}
function Gi(t, n, e, r, o) {
  let a = "";
  if (!Fn(o))
    return false;
  if (/^w/i.test(n))
    e = n + e, n = "", a = "http://";
  if (!Qi(e))
    return false;
  let i = Yi(e + r);
  if (!i[0])
    return false;
  let l = { type: "link", title: null, url: a + n + i[0], children: [{ type: "text", value: n + i[0] }] };
  if (i[1])
    return [l, { type: "text", value: i[1] }];
  return l;
}
function Wi(t, n, e, r) {
  if (!Fn(r, true) || /[-\d_]$/.test(e))
    return false;
  return { type: "link", title: null, url: "mailto:" + n + "@" + e, children: [{ type: "text", value: n + "@" + e }] };
}
function Qi(t) {
  let n = t.split(".");
  if (n.length < 2 || n[n.length - 1] && (/_/.test(n[n.length - 1]) || !/[a-zA-Z\d]/.test(n[n.length - 1])) || n[n.length - 2] && (/_/.test(n[n.length - 2]) || !/[a-zA-Z\d]/.test(n[n.length - 2])))
    return false;
  return true;
}
function Yi(t) {
  let n = /[!"&'),.:;<>?\]}]+$/.exec(t);
  if (!n)
    return [t, undefined];
  t = t.slice(0, n.index);
  let e = n[0], r = e.indexOf(")"), o = Ae(t, "("), a = Ae(t, ")");
  while (r !== -1 && o > a)
    t += e.slice(0, r + 1), e = e.slice(r + 1), r = e.indexOf(")"), a++;
  return [t, e];
}
function Fn(t, n) {
  let e = t.input.charCodeAt(t.index - 1);
  return (t.index === 0 || ut2(e) || yt(e)) && (!n || e !== 47);
}
oo.peek = io;
function Ji() {
  this.buffer();
}
function Ki(t) {
  this.enter({ type: "footnoteReference", identifier: "", label: "" }, t);
}
function Xi() {
  this.buffer();
}
function $i(t) {
  this.enter({ type: "footnoteDefinition", identifier: "", label: "", children: [] }, t);
}
function to(t) {
  let n = this.resume(), e = this.stack[this.stack.length - 1];
  it2(e.type === "footnoteReference"), e.identifier = Z(this.sliceSerialize(t)).toLowerCase(), e.label = n;
}
function eo(t) {
  this.exit(t);
}
function no(t) {
  let n = this.resume(), e = this.stack[this.stack.length - 1];
  it2(e.type === "footnoteDefinition"), e.identifier = Z(this.sliceSerialize(t)).toLowerCase(), e.label = n;
}
function ro(t) {
  this.exit(t);
}
function io() {
  return "[";
}
function oo(t, n, e, r) {
  let o = e.createTracker(r), a = o.move("[^"), i = e.enter("footnoteReference"), l = e.enter("reference");
  return a += o.move(e.safe(e.associationId(t), { after: "]", before: a })), l(), i(), a += o.move("]"), a;
}
function Be() {
  return { enter: { gfmFootnoteCallString: Ji, gfmFootnoteCall: Ki, gfmFootnoteDefinitionLabelString: Xi, gfmFootnoteDefinition: $i }, exit: { gfmFootnoteCallString: to, gfmFootnoteCall: eo, gfmFootnoteDefinitionLabelString: no, gfmFootnoteDefinition: ro } };
}
zn.attention = so;
zn.peek = co;
function Pe() {
  return { canContainEols: ["delete"], enter: { strikethrough: lo }, exit: { strikethrough: uo } };
}
function lo(t) {
  this.enter({ type: "delete", children: [], position: undefined }, t);
}
function uo(t) {
  this.exit(t);
}
function zn(t, n, e, r) {
  let o = e.createTracker(r), a = e.stack.includes("strikethrough") ? "~" : "~~", i = e.enter("strikethrough"), l = o.move(a);
  return l += e.containerPhrasing(t, { ...o.current(), before: l, after: "~" }), l += o.move(a), i(), l;
}
function so() {
  return { construct: "strikethrough", markers: ["~"], sizes: [2, 1] };
}
function co() {
  return "~";
}
function Ne() {
  return { enter: { table: fo, tableData: Rn, tableHeader: Rn, tableRow: ho }, exit: { codeText: go, table: mo, tableData: Me2, tableHeader: Me2, tableRow: Me2 } };
}
function fo(t) {
  let n = t._align;
  it2(n, "expected `_align` on table"), this.enter({ type: "table", align: n.map(function(e) {
    return e === "none" ? null : e;
  }), children: [] }, t), this.data.inTable = true;
}
function mo(t) {
  this.exit(t), this.data.inTable = undefined;
}
function ho(t) {
  this.enter({ type: "tableRow", children: [] }, t);
}
function Me2(t) {
  this.exit(t);
}
function Rn(t) {
  this.enter({ type: "tableCell", children: [] }, t);
}
function go(t) {
  let n = this.resume();
  if (this.data.inTable)
    n = n.replace(/\\([\\|])/g, ko);
  let e = this.stack[this.stack.length - 1];
  it2(e.type === "inlineCode"), e.value = n, this.exit(t);
}
function ko(t, n) {
  return n === "|" ? n : t;
}
function Oe() {
  return { exit: { taskListCheckValueChecked: Bn, taskListCheckValueUnchecked: Bn, paragraph: bo } };
}
function Bn(t) {
  let n = this.stack[this.stack.length - 2];
  it2(n.type === "listItem"), n.checked = t.type === "taskListCheckValueChecked";
}
function bo(t) {
  let n = this.stack[this.stack.length - 2];
  if (n && n.type === "listItem" && typeof n.checked === "boolean") {
    let e = this.stack[this.stack.length - 1];
    it2(e.type === "paragraph");
    let r = e.children[0];
    if (r && r.type === "text") {
      let o = n.children, a = -1, i;
      while (++a < o.length) {
        let l = o[a];
        if (l.type === "paragraph") {
          i = l;
          break;
        }
      }
      if (i === e) {
        if (r.value = r.value.slice(1), r.value.length === 0)
          e.children.shift();
        else if (e.position && r.position && typeof r.position.start.offset === "number")
          r.position.start.column++, r.position.start.offset++, e.position.start = Object.assign({}, r.position.start);
      }
    }
  }
  this.exit(t);
}
function Pn() {
  return [Re(), Be(), Pe(), Ne(), Oe()];
}
var yo = { tokenize: Co, partial: true };
var Mn = { tokenize: Ao, partial: true };
var Nn = { tokenize: Io, partial: true };
var On = { tokenize: qo, partial: true };
var So = { tokenize: Do, partial: true };
var vn = { name: "wwwAutolink", tokenize: Lo, previous: Hn };
var _n = { name: "protocolAutolink", tokenize: To, previous: Vn };
var ht = { name: "emailAutolink", tokenize: Eo, previous: Un };
var ct = {};
function _e() {
  return { text: ct };
}
var Tt = 48;
while (Tt < 123)
  if (ct[Tt] = ht, Tt++, Tt === 58)
    Tt = 65;
  else if (Tt === 91)
    Tt = 97;
ct[43] = ht;
ct[45] = ht;
ct[46] = ht;
ct[95] = ht;
ct[72] = [ht, _n];
ct[104] = [ht, _n];
ct[87] = [ht, vn];
ct[119] = [ht, vn];
function Eo(t, n, e) {
  let r = this, o, a;
  return i;
  function i(c) {
    if (!ve2(c) || !Un.call(r, r.previous) || He(r.events))
      return e(c);
    return t.enter("literalAutolink"), t.enter("literalAutolinkEmail"), l(c);
  }
  function l(c) {
    if (ve2(c))
      return t.consume(c), l;
    if (c === 64)
      return t.consume(c), s;
    return e(c);
  }
  function s(c) {
    if (c === 46)
      return t.check(So, u, f)(c);
    if (c === 45 || c === 95 || W(c))
      return a = true, t.consume(c), s;
    return u(c);
  }
  function f(c) {
    return t.consume(c), o = true, s;
  }
  function u(c) {
    if (a && o && G(r.previous))
      return t.exit("literalAutolinkEmail"), t.exit("literalAutolink"), n(c);
    return e(c);
  }
}
function Lo(t, n, e) {
  let r = this;
  return o;
  function o(i) {
    if (i !== 87 && i !== 119 || !Hn.call(r, r.previous) || He(r.events))
      return e(i);
    return t.enter("literalAutolink"), t.enter("literalAutolinkWww"), t.check(yo, t.attempt(Mn, t.attempt(Nn, a), e), e)(i);
  }
  function a(i) {
    return t.exit("literalAutolinkWww"), t.exit("literalAutolink"), n(i);
  }
}
function To(t, n, e) {
  let r = this, o = "", a = false;
  return i;
  function i(c) {
    if ((c === 72 || c === 104) && Vn.call(r, r.previous) && !He(r.events))
      return t.enter("literalAutolink"), t.enter("literalAutolinkHttp"), o += String.fromCodePoint(c), t.consume(c), l;
    return e(c);
  }
  function l(c) {
    if (G(c) && o.length < 5)
      return o += String.fromCodePoint(c), t.consume(c), l;
    if (c === 58) {
      let g = o.toLowerCase();
      if (g === "http" || g === "https")
        return t.consume(c), s;
    }
    return e(c);
  }
  function s(c) {
    if (c === 47) {
      if (t.consume(c), a)
        return f;
      return a = true, s;
    }
    return e(c);
  }
  function f(c) {
    return c === null || wt2(c) || B(c) || ut2(c) || yt(c) ? e(c) : t.attempt(Mn, t.attempt(Nn, u), e)(c);
  }
  function u(c) {
    return t.exit("literalAutolinkHttp"), t.exit("literalAutolink"), n(c);
  }
}
function Co(t, n, e) {
  let r = 0;
  return o;
  function o(i) {
    if ((i === 87 || i === 119) && r < 3)
      return r++, t.consume(i), o;
    if (i === 46 && r === 3)
      return t.consume(i), a;
    return e(i);
  }
  function a(i) {
    return i === null ? e(i) : n(i);
  }
}
function Ao(t, n, e) {
  let r, o, a;
  return i;
  function i(f) {
    if (f === 46 || f === 95)
      return t.check(On, s, l)(f);
    if (f === null || B(f) || ut2(f) || f !== 45 && yt(f))
      return s(f);
    return a = true, t.consume(f), i;
  }
  function l(f) {
    if (f === 95)
      r = true;
    else
      o = r, r = undefined;
    return t.consume(f), i;
  }
  function s(f) {
    if (o || r || !a)
      return e(f);
    return n(f);
  }
}
function Io(t, n) {
  let e = 0, r = 0;
  return o;
  function o(i) {
    if (i === 40)
      return e++, t.consume(i), o;
    if (i === 41 && r < e)
      return a(i);
    if (i === 33 || i === 34 || i === 38 || i === 39 || i === 41 || i === 42 || i === 44 || i === 46 || i === 58 || i === 59 || i === 60 || i === 63 || i === 93 || i === 95 || i === 126)
      return t.check(On, n, a)(i);
    if (i === null || B(i) || ut2(i))
      return n(i);
    return t.consume(i), o;
  }
  function a(i) {
    if (i === 41)
      r++;
    return t.consume(i), o;
  }
}
function qo(t, n, e) {
  return r;
  function r(l) {
    if (l === 33 || l === 34 || l === 39 || l === 41 || l === 42 || l === 44 || l === 46 || l === 58 || l === 59 || l === 63 || l === 95 || l === 126)
      return t.consume(l), r;
    if (l === 38)
      return t.consume(l), a;
    if (l === 93)
      return t.consume(l), o;
    if (l === 60 || l === null || B(l) || ut2(l))
      return n(l);
    return e(l);
  }
  function o(l) {
    if (l === null || l === 40 || l === 91 || B(l) || ut2(l))
      return n(l);
    return r(l);
  }
  function a(l) {
    return G(l) ? i(l) : e(l);
  }
  function i(l) {
    if (l === 59)
      return t.consume(l), r;
    if (G(l))
      return t.consume(l), i;
    return e(l);
  }
}
function Do(t, n, e) {
  return r;
  function r(a) {
    return t.consume(a), o;
  }
  function o(a) {
    return W(a) ? e(a) : n(a);
  }
}
function Hn(t) {
  return t === null || t === 40 || t === 42 || t === 95 || t === 91 || t === 93 || t === 126 || B(t);
}
function Vn(t) {
  return !G(t);
}
function Un(t) {
  return !(t === 47 || ve2(t));
}
function ve2(t) {
  return t === 43 || t === 45 || t === 46 || t === 95 || W(t);
}
function He(t) {
  let n = t.length, e = false;
  while (n--) {
    let r = t[n][1];
    if ((r.type === "labelLink" || r.type === "labelImage") && !r._balanced) {
      e = true;
      break;
    }
    if (r._gfmAutolinkLiteralWalkedInto) {
      e = false;
      break;
    }
  }
  if (t.length > 0 && !e)
    t[t.length - 1][1]._gfmAutolinkLiteralWalkedInto = true;
  return e;
}
var Fo = { tokenize: Oo, partial: true };
function Ve2() {
  return { document: { [91]: { name: "gfmFootnoteDefinition", tokenize: Po, continuation: { tokenize: Mo }, exit: No } }, text: { [91]: { name: "gfmFootnoteCall", tokenize: Bo }, [93]: { name: "gfmPotentialFootnoteCall", add: "after", tokenize: zo, resolveTo: Ro } } };
}
function zo(t, n, e) {
  let r = this, o = r.events.length, a = r.parser.gfmFootnotes || (r.parser.gfmFootnotes = []), i;
  while (o--) {
    let s = r.events[o][1];
    if (s.type === "labelImage") {
      i = s;
      break;
    }
    if (s.type === "gfmFootnoteCall" || s.type === "labelLink" || s.type === "label" || s.type === "image" || s.type === "link")
      break;
  }
  return l;
  function l(s) {
    if (!i || !i._balanced)
      return e(s);
    let f = Z(r.sliceSerialize({ start: i.end, end: r.now() }));
    if (f.codePointAt(0) !== 94 || !a.includes(f.slice(1)))
      return e(s);
    return t.enter("gfmFootnoteCallLabelMarker"), t.consume(s), t.exit("gfmFootnoteCallLabelMarker"), n(s);
  }
}
function Ro(t, n) {
  let e = t.length, r;
  while (e--)
    if (t[e][1].type === "labelImage" && t[e][0] === "enter") {
      r = t[e][1];
      break;
    }
  t[e + 1][1].type = "data", t[e + 3][1].type = "gfmFootnoteCallLabelMarker";
  let o = { type: "gfmFootnoteCall", start: Object.assign({}, t[e + 3][1].start), end: Object.assign({}, t[t.length - 1][1].end) }, a = { type: "gfmFootnoteCallMarker", start: Object.assign({}, t[e + 3][1].end), end: Object.assign({}, t[e + 3][1].end) };
  a.end.column++, a.end.offset++, a.end._bufferIndex++;
  let i = { type: "gfmFootnoteCallString", start: Object.assign({}, a.end), end: Object.assign({}, t[t.length - 1][1].start) }, l = { type: "chunkString", contentType: "string", start: Object.assign({}, i.start), end: Object.assign({}, i.end) }, s = [t[e + 1], t[e + 2], ["enter", o, n], t[e + 3], t[e + 4], ["enter", a, n], ["exit", a, n], ["enter", i, n], ["enter", l, n], ["exit", l, n], ["exit", i, n], t[t.length - 2], t[t.length - 1], ["exit", o, n]];
  return t.splice(e, t.length - e + 1, ...s), t;
}
function Bo(t, n, e) {
  let r = this, o = r.parser.gfmFootnotes || (r.parser.gfmFootnotes = []), a = 0, i;
  return l;
  function l(c) {
    return t.enter("gfmFootnoteCall"), t.enter("gfmFootnoteCallLabelMarker"), t.consume(c), t.exit("gfmFootnoteCallLabelMarker"), s;
  }
  function s(c) {
    if (c !== 94)
      return e(c);
    return t.enter("gfmFootnoteCallMarker"), t.consume(c), t.exit("gfmFootnoteCallMarker"), t.enter("gfmFootnoteCallString"), t.enter("chunkString").contentType = "string", f;
  }
  function f(c) {
    if (a > 999 || c === 93 && !i || c === null || c === 91 || B(c))
      return e(c);
    if (c === 93) {
      t.exit("chunkString");
      let g = t.exit("gfmFootnoteCallString");
      if (!o.includes(Z(r.sliceSerialize(g))))
        return e(c);
      return t.enter("gfmFootnoteCallLabelMarker"), t.consume(c), t.exit("gfmFootnoteCallLabelMarker"), t.exit("gfmFootnoteCall"), n;
    }
    if (!B(c))
      i = true;
    return a++, t.consume(c), c === 92 ? u : f;
  }
  function u(c) {
    if (c === 91 || c === 92 || c === 93)
      return t.consume(c), a++, f;
    return f(c);
  }
}
function Po(t, n, e) {
  let r = this, o = r.parser.gfmFootnotes || (r.parser.gfmFootnotes = []), a, i = 0, l;
  return s;
  function s(x) {
    return t.enter("gfmFootnoteDefinition")._container = true, t.enter("gfmFootnoteDefinitionLabel"), t.enter("gfmFootnoteDefinitionLabelMarker"), t.consume(x), t.exit("gfmFootnoteDefinitionLabelMarker"), f;
  }
  function f(x) {
    if (x === 94)
      return t.enter("gfmFootnoteDefinitionMarker"), t.consume(x), t.exit("gfmFootnoteDefinitionMarker"), t.enter("gfmFootnoteDefinitionLabelString"), t.enter("chunkString").contentType = "string", u;
    return e(x);
  }
  function u(x) {
    if (i > 999 || x === 93 && !l || x === null || x === 91 || B(x))
      return e(x);
    if (x === 93) {
      t.exit("chunkString");
      let A = t.exit("gfmFootnoteDefinitionLabelString");
      return a = Z(r.sliceSerialize(A)), t.enter("gfmFootnoteDefinitionLabelMarker"), t.consume(x), t.exit("gfmFootnoteDefinitionLabelMarker"), t.exit("gfmFootnoteDefinitionLabel"), g;
    }
    if (!B(x))
      l = true;
    return i++, t.consume(x), x === 92 ? c : u;
  }
  function c(x) {
    if (x === 91 || x === 92 || x === 93)
      return t.consume(x), i++, u;
    return u(x);
  }
  function g(x) {
    if (x === 58) {
      if (t.enter("definitionMarker"), t.consume(x), t.exit("definitionMarker"), !o.includes(a))
        o.push(a);
      return C(t, p, "gfmFootnoteDefinitionWhitespace");
    }
    return e(x);
  }
  function p(x) {
    return n(x);
  }
}
function Mo(t, n, e) {
  return t.check(st2, n, t.attempt(Fo, n, e));
}
function No(t) {
  t.exit("gfmFootnoteDefinition");
}
function Oo(t, n, e) {
  let r = this;
  return C(t, o, "gfmFootnoteDefinitionIndent", 5);
  function o(a) {
    let i = r.events[r.events.length - 1];
    return i && i[1].type === "gfmFootnoteDefinitionIndent" && i[2].sliceSerialize(i[1], true).length === 4 ? n(a) : e(a);
  }
}
function Ue(t) {
  let e = (t || {}).singleTilde, r = { name: "strikethrough", tokenize: a, resolveAll: o };
  if (e === null || e === undefined)
    e = true;
  return { text: { [126]: r }, insideSpan: { null: [r] }, attentionMarkers: { null: [126] } };
  function o(i, l) {
    let s = -1;
    while (++s < i.length)
      if (i[s][0] === "enter" && i[s][1].type === "strikethroughSequenceTemporary" && i[s][1]._close) {
        let f = s;
        while (f--)
          if (i[f][0] === "exit" && i[f][1].type === "strikethroughSequenceTemporary" && i[f][1]._open && i[s][1].end.offset - i[s][1].start.offset === i[f][1].end.offset - i[f][1].start.offset) {
            i[s][1].type = "strikethroughSequence", i[f][1].type = "strikethroughSequence";
            let u = { type: "strikethrough", start: Object.assign({}, i[f][1].start), end: Object.assign({}, i[s][1].end) }, c = { type: "strikethroughText", start: Object.assign({}, i[f][1].end), end: Object.assign({}, i[s][1].start) }, g = [["enter", u, l], ["enter", i[f][1], l], ["exit", i[f][1], l], ["enter", c, l]], p = l.parser.constructs.insideSpan.null;
            if (p)
              Q(g, g.length, 0, kt(p, i.slice(f + 1, s), l));
            Q(g, g.length, 0, [["exit", c, l], ["enter", i[s][1], l], ["exit", i[s][1], l], ["exit", u, l]]), Q(i, f - 1, s - f + 3, g), s = f + g.length - 2;
            break;
          }
      }
    s = -1;
    while (++s < i.length)
      if (i[s][1].type === "strikethroughSequenceTemporary")
        i[s][1].type = "data";
    return i;
  }
  function a(i, l, s) {
    let f = this.previous, u = this.events, c = 0;
    return g;
    function g(x) {
      if (f === 126 && u[u.length - 1][1].type !== "characterEscape")
        return s(x);
      return i.enter("strikethroughSequenceTemporary"), p(x);
    }
    function p(x) {
      let A = Dt2(f);
      if (x === 126) {
        if (c > 1)
          return s(x);
        return i.consume(x), c++, p;
      }
      if (c < 2 && !e)
        return s(x);
      let z = i.exit("strikethroughSequenceTemporary"), w = Dt2(x);
      return z._open = !w || w === 2 && Boolean(A), z._close = !A || A === 2 && Boolean(w), l(x);
    }
  }
}

class je {
  constructor() {
    this.map = [], this.index = new Map;
  }
  add(t, n, e) {
    vo(this, t, n, e);
  }
  consume(t) {
    if (this.map.sort(function(o, a) {
      return o[0] - a[0];
    }), this.map.length === 0)
      return;
    let n = this.map.length, e = [];
    while (n > 0)
      n -= 1, e.push(t.slice(this.map[n][0] + this.map[n][1]), this.map[n][2]), t.length = this.map[n][0];
    e.push(t.slice()), t.length = 0;
    let r = e.pop();
    while (r) {
      for (let o of r)
        t.push(o);
      r = e.pop();
    }
    this.map.length = 0, this.index.clear();
  }
}
function vo(t, n, e, r) {
  if (e === 0 && r.length === 0)
    return;
  let o = t.index.get(n);
  if (o) {
    o[1] += e, o[2].push(...r);
    return;
  }
  let a = [n, e, r];
  t.map.push(a), t.index.set(n, a);
}
function jn(t, n) {
  let e = false, r = [];
  while (n < t.length) {
    let o = t[n];
    if (e) {
      if (o[0] === "enter") {
        if (o[1].type === "tableContent")
          r.push(t[n + 1][1].type === "tableDelimiterMarker" ? "left" : "none");
      } else if (o[1].type === "tableContent") {
        if (t[n - 1][1].type === "tableDelimiterMarker") {
          let a = r.length - 1;
          r[a] = r[a] === "left" ? "center" : "right";
        }
      } else if (o[1].type === "tableDelimiterRow")
        break;
    } else if (o[0] === "enter" && o[1].type === "tableDelimiterRow")
      e = true;
    n += 1;
  }
  return r;
}
function Ge() {
  return { flow: { null: { name: "table", tokenize: _o, resolveAll: Ho } } };
}
function _o(t, n, e) {
  let r = this, o = 0, a = 0, i;
  return l;
  function l(d) {
    let v = r.events.length - 1;
    while (v > -1) {
      let { type: P } = r.events[v][1];
      if (P === "lineEnding" || P === "linePrefix")
        v--;
      else
        break;
    }
    let _ = v > -1 ? r.events[v][1].type : null, L = _ === "tableHead" || _ === "tableRow" ? b : s;
    if (L === b && r.parser.lazy[r.now().line])
      return e(d);
    return L(d);
  }
  function s(d) {
    return t.enter("tableHead"), t.enter("tableRow"), f(d);
  }
  function f(d) {
    if (d === 124)
      return u(d);
    return i = true, a += 1, u(d);
  }
  function u(d) {
    if (d === null)
      return e(d);
    if (S(d)) {
      if (a > 1)
        return a = 0, r.interrupt = true, t.exit("tableRow"), t.enter("lineEnding"), t.consume(d), t.exit("lineEnding"), p;
      return e(d);
    }
    if (T(d))
      return C(t, u, "whitespace")(d);
    if (a += 1, i)
      i = false, o += 1;
    if (d === 124)
      return t.enter("tableCellDivider"), t.consume(d), t.exit("tableCellDivider"), i = true, u;
    return t.enter("data"), c(d);
  }
  function c(d) {
    if (d === null || d === 124 || B(d))
      return t.exit("data"), u(d);
    return t.consume(d), d === 92 ? g : c;
  }
  function g(d) {
    if (d === 92 || d === 124)
      return t.consume(d), c;
    return c(d);
  }
  function p(d) {
    if (r.interrupt = false, r.parser.lazy[r.now().line])
      return e(d);
    if (t.enter("tableDelimiterRow"), i = false, T(d))
      return C(t, x, "linePrefix", r.parser.constructs.disable.null.includes("codeIndented") ? undefined : 4)(d);
    return x(d);
  }
  function x(d) {
    if (d === 45 || d === 58)
      return z(d);
    if (d === 124)
      return i = true, t.enter("tableCellDivider"), t.consume(d), t.exit("tableCellDivider"), A;
    return R(d);
  }
  function A(d) {
    if (T(d))
      return C(t, z, "whitespace")(d);
    return z(d);
  }
  function z(d) {
    if (d === 58)
      return a += 1, i = true, t.enter("tableDelimiterMarker"), t.consume(d), t.exit("tableDelimiterMarker"), w;
    if (d === 45)
      return a += 1, w(d);
    if (d === null || S(d))
      return M(d);
    return R(d);
  }
  function w(d) {
    if (d === 45)
      return t.enter("tableDelimiterFiller"), N(d);
    return R(d);
  }
  function N(d) {
    if (d === 45)
      return t.consume(d), N;
    if (d === 58)
      return i = true, t.exit("tableDelimiterFiller"), t.enter("tableDelimiterMarker"), t.consume(d), t.exit("tableDelimiterMarker"), E;
    return t.exit("tableDelimiterFiller"), E(d);
  }
  function E(d) {
    if (T(d))
      return C(t, M, "whitespace")(d);
    return M(d);
  }
  function M(d) {
    if (d === 124)
      return x(d);
    if (d === null || S(d)) {
      if (!i || o !== a)
        return R(d);
      return t.exit("tableDelimiterRow"), t.exit("tableHead"), n(d);
    }
    return R(d);
  }
  function R(d) {
    return e(d);
  }
  function b(d) {
    return t.enter("tableRow"), q(d);
  }
  function q(d) {
    if (d === 124)
      return t.enter("tableCellDivider"), t.consume(d), t.exit("tableCellDivider"), q;
    if (d === null || S(d))
      return t.exit("tableRow"), n(d);
    if (T(d))
      return C(t, q, "whitespace")(d);
    return t.enter("data"), O(d);
  }
  function O(d) {
    if (d === null || d === 124 || B(d))
      return t.exit("data"), q(d);
    return t.consume(d), d === 92 ? V : O;
  }
  function V(d) {
    if (d === 92 || d === 124)
      return t.consume(d), O;
    return O(d);
  }
}
function Ho(t, n) {
  let e = -1, r = true, o = 0, a = [0, 0, 0, 0], i = [0, 0, 0, 0], l = false, s = 0, f, u, c, g = new je;
  while (++e < t.length) {
    let p = t[e], x = p[1];
    if (p[0] === "enter") {
      if (x.type === "tableHead") {
        if (l = false, s !== 0)
          Gn(g, n, s, f, u), u = undefined, s = 0;
        f = { type: "table", start: Object.assign({}, x.start), end: Object.assign({}, x.end) }, g.add(e, 0, [["enter", f, n]]);
      } else if (x.type === "tableRow" || x.type === "tableDelimiterRow") {
        if (r = true, c = undefined, a = [0, 0, 0, 0], i = [0, e + 1, 0, 0], l)
          l = false, u = { type: "tableBody", start: Object.assign({}, x.start), end: Object.assign({}, x.end) }, g.add(e, 0, [["enter", u, n]]);
        o = x.type === "tableDelimiterRow" ? 2 : u ? 3 : 1;
      } else if (o && (x.type === "data" || x.type === "tableDelimiterMarker" || x.type === "tableDelimiterFiller")) {
        if (r = false, i[2] === 0) {
          if (a[1] !== 0)
            i[0] = i[1], c = oe(g, n, a, o, undefined, c), a = [0, 0, 0, 0];
          i[2] = e;
        }
      } else if (x.type === "tableCellDivider")
        if (r)
          r = false;
        else {
          if (a[1] !== 0)
            i[0] = i[1], c = oe(g, n, a, o, undefined, c);
          a = i, i = [a[1], e, 0, 0];
        }
    } else if (x.type === "tableHead")
      l = true, s = e;
    else if (x.type === "tableRow" || x.type === "tableDelimiterRow") {
      if (s = e, a[1] !== 0)
        i[0] = i[1], c = oe(g, n, a, o, e, c);
      else if (i[1] !== 0)
        c = oe(g, n, i, o, e, c);
      o = 0;
    } else if (o && (x.type === "data" || x.type === "tableDelimiterMarker" || x.type === "tableDelimiterFiller"))
      i[3] = e;
  }
  if (s !== 0)
    Gn(g, n, s, f, u);
  g.consume(n.events), e = -1;
  while (++e < n.events.length) {
    let p = n.events[e];
    if (p[0] === "enter" && p[1].type === "table")
      p[1]._align = jn(n.events, e);
  }
  return t;
}
function oe(t, n, e, r, o, a) {
  let i = r === 1 ? "tableHeader" : r === 2 ? "tableDelimiter" : "tableData", l = "tableContent";
  if (e[0] !== 0)
    a.end = Object.assign({}, Rt(n.events, e[0])), t.add(e[0], 0, [["exit", a, n]]);
  let s = Rt(n.events, e[1]);
  if (a = { type: i, start: Object.assign({}, s), end: Object.assign({}, s) }, t.add(e[1], 0, [["enter", a, n]]), e[2] !== 0) {
    let f = Rt(n.events, e[2]), u = Rt(n.events, e[3]), c = { type: "tableContent", start: Object.assign({}, f), end: Object.assign({}, u) };
    if (t.add(e[2], 0, [["enter", c, n]]), r !== 2) {
      let g = n.events[e[2]], p = n.events[e[3]];
      if (g[1].end = Object.assign({}, p[1].end), g[1].type = "chunkText", g[1].contentType = "text", e[3] > e[2] + 1) {
        let x = e[2] + 1, A = e[3] - e[2] - 1;
        t.add(x, A, []);
      }
    }
    t.add(e[3] + 1, 0, [["exit", c, n]]);
  }
  if (o !== undefined)
    a.end = Object.assign({}, Rt(n.events, o)), t.add(o, 0, [["exit", a, n]]), a = undefined;
  return a;
}
function Gn(t, n, e, r, o) {
  let a = [], i = Rt(n.events, e);
  if (o)
    o.end = Object.assign({}, i), a.push(["exit", o, n]);
  r.end = Object.assign({}, i), a.push(["exit", r, n]), t.add(e + 1, 0, a);
}
function Rt(t, n) {
  let e = t[n], r = e[0] === "enter" ? "start" : "end";
  return e[1][r];
}
var Vo = { name: "tasklistCheck", tokenize: Uo };
function We() {
  return { text: { [91]: Vo } };
}
function Uo(t, n, e) {
  let r = this;
  return o;
  function o(s) {
    if (r.previous !== null || !r._gfmTasklistFirstContentOfListItem)
      return e(s);
    return t.enter("taskListCheck"), t.enter("taskListCheckMarker"), t.consume(s), t.exit("taskListCheckMarker"), a;
  }
  function a(s) {
    if (B(s))
      return t.enter("taskListCheckValueUnchecked"), t.consume(s), t.exit("taskListCheckValueUnchecked"), i;
    if (s === 88 || s === 120)
      return t.enter("taskListCheckValueChecked"), t.consume(s), t.exit("taskListCheckValueChecked"), i;
    return e(s);
  }
  function i(s) {
    if (s === 93)
      return t.enter("taskListCheckMarker"), t.consume(s), t.exit("taskListCheckMarker"), t.exit("taskListCheck"), l;
    return e(s);
  }
  function l(s) {
    if (S(s))
      return n(s);
    if (T(s))
      return t.check({ tokenize: jo }, n, e)(s);
    return e(s);
  }
}
function jo(t, n, e) {
  return C(t, r, "whitespace");
  function r(o) {
    return o === null ? e(o) : n(o);
  }
}
function Go(t) {
  return Qt([_e(), Ve2(), Ue(t), Ge(), We()]);
}

// node_modules/@cmodjs/core/ui/markdown.js
function blockKind(name, markdown) {
  return { name, markdown, createReader };
}
var Heading = blockKind("Heading", "heading");
var Paragraph = blockKind("Paragraph", "paragraph");
var CodeBlock = blockKind("CodeBlock", "code");
var BlockQuote = blockKind("BlockQuote", "blockquote");
var List2 = blockKind("List", "list");
var Table = blockKind("Table", "table");
var ThematicBreak = blockKind("ThematicBreak", "thematicBreak");
var HtmlBlock = blockKind("HtmlBlock", "html");
var Details = blockKind("Details", "details");
var keptReplies = 64;
var extensions = [Go()];
var mdastExtensions = [Pn()];
var lineByLine = new Set(["list", "listItem", "blockquote", "table", "tableRow"]);
var definitions = new Set(["definition", "footnoteDefinition"]);
var blankLine = /\n[^\S\n]*\n/;
var fence = /^ {0,3}(`{3}|~{3})/;
var detailsOpen = /^<details\b([^>]*)>/i;
var detailsTags = /<(\/?)details\b/gi;
var detailsSummary = /^\s*<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i;
var detailsEnd = /<\/details\s*>\s*$/i;
function createReader() {
  const replies = [];
  const remember = (reply) => {
    replies.push(reply);
    if (replies.length > keptReplies)
      replies.shift();
  };
  const blocksOf = (text, replyId) => {
    if (replyId === undefined)
      return { blocks: parsed(text, 0), isGrowing: false };
    const earlier = replies.filter((reply) => reply.id === replyId && text.startsWith(reply.text)).sort((a, b) => b.text.length - a.text.length)[0];
    if (earlier !== undefined)
      replies.splice(replies.indexOf(earlier), 1);
    if (earlier?.text === text) {
      replies.push(earlier);
      return { blocks: earlier.blocks, isGrowing: false };
    }
    const blocks = earlier === undefined ? parsed(text, 0) : grown(earlier, text);
    remember({ id: replyId, text, blocks });
    return { blocks, isGrowing: earlier !== undefined };
  };
  return (text, renderOf, replyId) => {
    const { blocks, isGrowing } = blocksOf(text, replyId);
    const extendable = isGrowing ? firstExtendable(blocks, text) : blocks.length;
    const pieces = [];
    let run;
    const endRun = () => {
      if (run !== undefined)
        pieces.push({ text: text.slice(run.start, run.end) });
      run = undefined;
    };
    blocks.forEach((block, index) => {
      const render = renderOf(block.type);
      if (render !== undefined && index < extendable) {
        endRun();
        pieces.push({ render, props: block.props });
        return;
      }
      run = { start: run?.start ?? block.start, end: block.end };
    });
    endRun();
    return pieces;
  };
}
function grown(earlier, text) {
  if (earlier.blocks.some((block) => block.hasDefinition))
    return parsed(text, 0);
  const extendable = firstExtendable(earlier.blocks, earlier.text);
  const from = text.lastIndexOf(`
`, (earlier.blocks[extendable]?.start ?? 0) - 1) + 1;
  const blocks = [...earlier.blocks.slice(0, extendable), ...parsed(text.slice(from), from)];
  return blocks.some((block) => block.hasDefinition) ? parsed(text, 0) : blocks;
}
function firstExtendable(blocks, text) {
  return blocks.findLastIndex((block, index) => isFinished(block, blocks[index + 1], text)) + 1;
}
function isFinished(block, below, text) {
  if (below === undefined)
    return false;
  if (block.isClosed)
    return true;
  if (!blankLine.test(text.slice(block.end, below.start)))
    return false;
  return !block.canSpanBlankLines || text.includes(`
`, below.start);
}
function parsed(text, offset) {
  const nodes = Tn(text, { extensions, mdastExtensions }).children;
  const blocks = [];
  for (let index = 0;index < nodes.length; index++) {
    const node = nodes[index];
    const closing = detailsClosing(nodes, index);
    const last = nodes[closing ?? nodes.length - 1];
    const isDetails = closing !== undefined || isDetailsOpening(node);
    const start = node.position?.start.offset ?? 0;
    const end = isDetails ? last.position?.end.offset ?? text.length : node.position?.end.offset ?? text.length;
    const source = text.slice(start, end);
    if (isDetails) {
      blocks.push({ type: "details", start: offset + start, end: offset + end, isClosed: closing !== undefined, canSpanBlankLines: false, hasDefinition: nodes.slice(index, (closing ?? nodes.length - 1) + 1).some(containsDefinition), props: detailsProps(source) });
      index = closing ?? nodes.length;
      continue;
    }
    const isFenced = node.type === "code" && fence.test(source);
    blocks.push({
      type: node.type,
      start: offset + start,
      end: offset + end,
      isClosed: node.type === "heading" || node.type === "thematicBreak" || isFenced,
      canSpanBlankLines: node.type === "list" || node.type === "code" && !isFenced,
      hasDefinition: containsDefinition(node),
      props: propsOf(node, source)
    });
  }
  return blocks;
}
function isDetailsOpening(node) {
  return node.type === "html" && detailsOpen.test(node.value);
}
function detailsClosing(nodes, from) {
  if (!isDetailsOpening(nodes[from]))
    return;
  let depth = 0;
  for (let index = from;index < nodes.length; index++) {
    const node = nodes[index];
    if (node.type !== "html")
      continue;
    for (const tag of node.value.matchAll(detailsTags))
      depth += tag[1] === "/" ? -1 : 1;
    if (depth <= 0)
      return index;
  }
  return;
}
function detailsProps(source) {
  const [open = "", attributes = ""] = detailsOpen.exec(source) ?? [];
  const rest = source.slice(open.length);
  const summary = detailsSummary.exec(rest);
  const body = rest.slice(summary?.[0].length ?? 0).replace(detailsEnd, "").trim();
  return { text: body, source, summary: summary?.[1]?.trim() ?? "", body, isOpen: /\bopen\b/i.test(attributes) };
}
function containsDefinition(node) {
  return definitions.has(node.type) || "children" in node && node.children.some(containsDefinition);
}
function propsOf(node, source) {
  const block = { text: plainText(node), source };
  if (node.type === "heading")
    return { ...block, depth: node.depth };
  if (node.type === "code")
    return { ...block, lang: node.lang ?? undefined, meta: node.meta ?? undefined, value: node.value };
  if (node.type === "list")
    return { ...block, ordered: node.ordered === true, start: node.start ?? undefined, spread: node.spread === true };
  if (node.type === "table")
    return { ...block, align: node.align ?? [] };
  if (node.type === "html")
    return { ...block, value: node.value };
  return block;
}
function plainText(node) {
  if (!("children" in node) || !lineByLine.has(node.type))
    return Wt(node);
  return node.children.map(plainText).join(node.type === "tableRow" ? "\t" : `
`);
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/emphasis.ts
var tagged = /<(mark|kbd|ins|del|small|progress)\b[^>]*>/i;
var progressTag = /^<progress\b([^>]*?)\/?>$/i;
var progressClose = /^<\/progress\s*>$/i;
var progressCells = 24;
var progressTones = { success: "success", warning: "warning", danger: "critical", info: "info" };
var openTag = /^<(mark|kbd|ins|del|small)\b([^>]*)>$/i;
var closeTag = /^<\/(mark|kbd|ins|del|small)\s*>$/i;
var toneColors = { success: "success", warning: "warning", danger: "error", info: "suggestion" };
var toneWords = {
  danger: ["failed", "failing", "fail", "error", "blocked", "broken", "unsafe", "rejected", "down", "costs money", "destructive", "irreversible"],
  warning: ["needs you", "decision", "unverified", "partial", "skipped", "in progress", "pending", "waiting", "at risk", "review", "todo", "stale", "draft"],
  success: ["done", "passed", "pass", "fixed", "verified", "observed", "shipped", "live", "ready", "merged", "approved", "safe", "healthy", "complete", "completed", "ok"],
  info: []
};
var nbsp = " ";
var codeChip = { color: "permission", backgroundColor: "userMessageBackground" };
function toneOf(label, attributes = "") {
  const named = /\bclass\s*=\s*["']?(success|warning|danger|info)\b/i.exec(attributes)?.[1]?.toLowerCase();
  if (named !== undefined)
    return named;
  const word = label.replace(/\s+/g, " ").trim().toLowerCase();
  for (const tone of ["danger", "warning", "success"])
    if (toneWords[tone].some((known) => word === known || word.startsWith(known) && /[ :]/.test(word.charAt(known.length))))
      return tone;
  return "info";
}
function looksOf(tag, label, attributes) {
  if (tag === "mark")
    return { bold: true, color: "inverseText", backgroundColor: toneColors[toneOf(label, attributes)] };
  if (tag === "kbd")
    return { bold: true, backgroundColor: "subtle" };
  if (tag === "ins")
    return { color: "success" };
  if (tag === "del")
    return { color: "error", strikethrough: true };
  return { dimColor: true };
}
function plainOf(node) {
  if (node.type === "html")
    return "";
  if (node.value !== undefined)
    return node.value;
  return (node.children ?? []).map(plainOf).join("");
}
function numberOf(attributes, name) {
  const found = new RegExp(`\\b${name}\\s*=\\s*["']?([\\d.]+)`, "i").exec(attributes)?.[1];
  return found === undefined ? undefined : Number(found);
}
function progressOf2(attributes) {
  const value = numberOf(attributes, "value") ?? 0;
  const max = numberOf(attributes, "max") ?? 1;
  const named = /\bclass\s*=\s*["']?(success|warning|danger|info)\b/i.exec(attributes)?.[1]?.toLowerCase();
  const percent = max > 0 ? Math.min(Math.max(value / max * 100, 0), 100) : 0;
  return Progress({ value: percent, width: progressCells, ...named === undefined ? {} : { tone: progressTones[named] } });
}
var chip = (text) => `${nbsp}${text.trim().replaceAll(" ", nbsp)}${nbsp}`;
function segmentsOf(nodes, look = {}) {
  const segments = [];
  for (let at = 0;at < nodes.length; at += 1) {
    const node = nodes[at];
    const progress = node.type === "html" ? progressTag.exec(node.value ?? "") : null;
    if (progress !== null) {
      segments.push({ text: " ".repeat(progressCells), look, element: progressOf2(progress[1] ?? "") });
      const close = nodes.findIndex((each, index) => index > at && each.type === "html" && progressClose.test(each.value ?? ""));
      if (close !== -1 && nodes.slice(at + 1, close).every((each) => plainOf(each).trim() === ""))
        at = close;
      continue;
    }
    const open = node.type === "html" ? openTag.exec(node.value ?? "") : null;
    if (open !== null) {
      const tag = (open[1] ?? "").toLowerCase();
      const end = nodes.findIndex((each, index) => index > at && each.type === "html" && closeTag.exec(each.value ?? "")?.[1]?.toLowerCase() === tag);
      if (end !== -1) {
        const inside = nodes.slice(at + 1, end);
        const tagLook = { ...look, ...looksOf(tag, inside.map(plainOf).join(""), open[2] ?? "") };
        if (tag === "mark" || tag === "kbd")
          segments.push({ text: chip(inside.map(plainOf).join("")), look: tagLook });
        else
          segments.push(...segmentsOf(inside, tagLook));
        at = end;
        continue;
      }
    }
    if (node.type === "text" || node.type === "html")
      segments.push({ text: node.value ?? "", look });
    else if (node.type === "break")
      segments.push({ text: `
`, look });
    else if (node.type === "inlineCode")
      segments.push({ text: chip(node.value ?? ""), look: { ...look, ...codeChip } });
    else if (node.type === "strong")
      segments.push(...segmentsOf(node.children ?? [], { ...look, bold: true }));
    else if (node.type === "emphasis")
      segments.push(...segmentsOf(node.children ?? [], { ...look, italic: true }));
    else if (node.type === "delete")
      segments.push(...segmentsOf(node.children ?? [], { ...look, strikethrough: true }));
    else if (node.type === "link")
      segments.push({ text: (node.children ?? []).map(plainOf).join(""), look, element: Link({ href: node.url ?? "", children: runsOf2(segmentsOf(node.children ?? [], { ...look, color: "suggestion" })) }) });
    else
      segments.push(...segmentsOf(node.children ?? [], look));
  }
  return segments;
}
function runsOf2(segments) {
  return segments.map(({ text, look, element }) => element ?? Text({ ...look, children: text }));
}
function parsed2(source) {
  return Tn(source, { extensions: [Go()], mdastExtensions: [Pn()] }).children ?? [];
}
function hasTag(source) {
  return source.split(/(`+[^`]*?`+)/).some((part, index) => index % 2 === 0 && tagged.test(part));
}
function asMarkdown(source) {
  const spans = [];
  return source.replace(/`+[^`]*?`+/g, (span) => `${spans.push(span) - 1}`).replace(/<mark\b[^>]*>([\s\S]*?)<\/mark\s*>/gi, "**$1**").replace(/<kbd\b[^>]*>([\s\S]*?)<\/kbd\s*>/gi, "`$1`").replace(/<del\b[^>]*>([\s\S]*?)<\/del\s*>/gi, "~~$1~~").replace(/<(ins|small)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, "$2").replace(/<progress\b([^>]*?)\/?>(?:\s*<\/progress\s*>)?/gi, (_tag, attributes) => `${numberOf(attributes, "value") ?? 0}/${numberOf(attributes, "max") ?? 1}`).replace(/\uE000(\d+)\uE000/g, (_placeholder, index) => spans[Number(index)] ?? "");
}
function paragraphOf(node, look = {}) {
  return Text({ wrap: "wrap", children: runsOf2(segmentsOf(node.children ?? [], look)) });
}
var holds2 = (node, type) => node.type === type || (node.children ?? []).some((child) => holds2(child, type));
function emphasis(mod) {
  mod.styles.add({
    kind: Paragraph,
    render: (_current, { source, Default }) => {
      const [paragraph] = parsed2(source);
      if (paragraph === undefined)
        return Default({});
      return hasTag(source) || holds2(paragraph, "inlineCode") ? paragraphOf(paragraph) : Default({});
    }
  });
  mod.styles.add({ kind: Table, render: (_current, { source, Default }) => Default(hasTag(source) ? { source: asMarkdown(source) } : {}) });
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/blocks.ts
var blocksSession = { openedDetails: {} };
var header = /^\s*<header\b([^>]*)>([\s\S]*?)<\/header\s*>\s*$/i;
var bannerColors = { saddlebrown: "#8b4513", maroon: "#800000", darkolivegreen: "#556b2f", darkslategray: "#2f4f4f", midnightblue: "#191970", indigo: "#4b0082", dimgray: "#696969" };
var bannerBackground = /\bbackground(?:-color)?\s*:\s*([a-z]+)/i;
var calloutTypes = {
  note: { icon: "ℹ", color: "suggestion", title: "Note" },
  tip: { icon: "✓", color: "success", title: "Tip" },
  important: { icon: "◆", color: "merged", title: "Important" },
  warning: { icon: "⚠", color: "warning", title: "Warning" },
  caution: { icon: "✕", color: "error", title: "Caution" }
};
var citeOpen = /^<cite\b[^>]*>$/i;
var citeClose = /^<\/cite\s*>$/i;
var barRows = 999;
var calloutHead = /^\[!([A-Za-z][\w-]*)\][+-]?(?:[ \t]+(.*))?$/;
function cellsOf(text) {
  return [...text].length;
}
function rule(character, columns, color) {
  return Box({ flexGrow: 1, height: 1, overflow: "hidden", children: Text({ color, children: character.repeat(Math.max(columns, 1)) }) });
}
function headingOf(source, depth, columns) {
  const [node] = parsed2(source);
  const children = node?.children ?? [];
  const title = Text({ wrap: "wrap", children: runsOf2(segmentsOf(children, { bold: true })) });
  if (depth === 1)
    return Box({ flexDirection: "column", children: [rule("━", columns, "claude"), title, rule("━", columns, "claude")] });
  if (depth === 2)
    return Box({ flexDirection: "column", children: [title, rule("━", columns, "claude")] });
  if (depth === 3)
    return Box({ columnGap: 1, children: [Box({ flexShrink: 0, children: title }), rule("─", columns, "claude")] });
  return Text({ wrap: "wrap", children: runsOf2(segmentsOf(children, { bold: true, italic: true, underline: true })) });
}
function markerOf(list, item, index) {
  if (list.ordered === true)
    return { text: `${(list.start ?? 1) + index}. `, look: {} };
  const hasNerdFont = drawnIn().hasNerdFont;
  if (item.checked === true)
    return { text: hasNerdFont ? "\uDB80\uDD33  " : "☑ ", look: { color: "success" } };
  if (item.checked === false)
    return { text: hasNerdFont ? "\uDB80\uDD30  " : "☐ ", look: {} };
  return { text: hasNerdFont ? "\uDB80\uDF74  " : "– ", look: {} };
}
function sourceOf(text, node) {
  const { start, end } = node.position ?? { start: { column: 1 }, end: {} };
  const [first = "", ...rest] = text.slice(start.offset, end.offset).split(`
`);
  const indent = new RegExp(`^ {0,${start.column - 1}}`);
  return [first, ...rest.map((line) => line.replace(indent, ""))].join(`
`);
}
function blockOf(text, node, look) {
  return node.type === "paragraph" ? paragraphOf(node, look) : Markdown({ text: sourceOf(text, node) });
}
function itemsOf(text, list, depth) {
  return (list.children ?? []).flatMap((item, index) => {
    const marker = markerOf(list, item, index);
    const look = item.checked === true ? { color: "inactive", strikethrough: true } : {};
    const indent = depth * 2 + cellsOf(marker.text);
    const [first, ...rest] = item.children ?? [];
    const head = Box({ paddingLeft: depth * 2, children: [Box({ flexShrink: 0, children: Text({ ...marker.look, children: marker.text }) }), first === undefined ? Text({ children: "" }) : Box({ flexGrow: 1, flexDirection: "column", children: blockOf(text, first, look) })] });
    return [head, ...rest.flatMap((child) => child.type === "list" ? itemsOf(text, child, depth + 1) : [Box({ paddingLeft: indent, flexDirection: "column", children: blockOf(text, child, look) })])];
  });
}
function calloutOf(source) {
  const [first = "", ...rest] = source.split(`
`).map((line) => line.replace(/^ {0,3}> ?/, ""));
  const head = calloutHead.exec(first.trim());
  if (head === null)
    return;
  const name = (head[1] ?? "").toLowerCase();
  const type = calloutTypes[name] ?? { ...calloutTypes["note"], title: `${name.charAt(0).toUpperCase()}${name.slice(1)}` };
  const { color } = type;
  const body = rest.join(`
`).trim();
  const title = head[2]?.trim() ?? "";
  return Box({
    borderStyle: "round",
    borderColor: color,
    paddingX: 1,
    flexDirection: "column",
    children: [Text({ color, bold: true, children: `${type.icon} ${title === "" ? type.title : title}` }), ...body === "" ? [] : [Markdown({ text: body })]]
  });
}
function citeOf(node) {
  const nodes = node?.type === "paragraph" ? node.children ?? [] : [];
  const open = nodes.findLastIndex((each) => each.type === "html" && citeOpen.test(each.value ?? ""));
  const close = nodes.findIndex((each, index) => index > open && each.type === "html" && citeClose.test(each.value ?? ""));
  if (open === -1 || close === -1 || nodes.slice(close + 1).some((each) => plainOf(each).trim() !== ""))
    return;
  const said = nodes.slice(0, open).map((each, index) => index === open - 1 && each.value !== undefined ? { ...each, value: each.value.trimEnd() } : each);
  return { said: said.some((each) => plainOf(each).trim() !== "") ? { type: "paragraph", children: said } : undefined, cite: nodes.slice(open + 1, close).map(plainOf).join("").trim() };
}
function quoteOf(source) {
  const inner = source.split(`
`).map((line) => line.replace(/^ {0,3}> ?/, "")).join(`
`);
  const nodes = parsed2(inner);
  const cited = citeOf(nodes.at(-1));
  const said = cited === undefined ? nodes : [...nodes.slice(0, -1), ...cited.said === undefined ? [] : [cited.said]];
  const drawn = said.map((node, index) => Box({ flexDirection: "column", ...index === 0 ? {} : { marginTop: 1 }, children: blockOf(inner, node, { italic: true }) }));
  const bar = Box({ position: "absolute", top: 0, bottom: 0, left: 0, width: 1, overflow: "hidden", children: Text({ color: "claude", children: Array.from({ length: barRows }, () => "▌").join(`
`) }) });
  return Box({ paddingLeft: 2, flexDirection: "column", children: [bar, ...drawn, ...cited === undefined ? [] : [Text({ color: "inactive", wrap: "wrap", children: cited.cite })]] });
}
function blocks(mod) {
  mod.styles.add({ kind: Heading, render: (_current, { source, depth, columns }) => headingOf(source, depth, columns) });
  mod.styles.add({ kind: ThematicBreak, render: (_current, { columns }) => rule("─", columns, "inactive") });
  mod.styles.add({
    kind: HtmlBlock,
    render: (_current, { value, Default }) => {
      const banner = header.exec(value);
      if (banner === null)
        return Default({});
      const [line] = parsed2(banner[2] ?? "");
      const named = bannerBackground.exec(banner[1] ?? "")?.[1]?.toLowerCase() ?? "";
      return Box({ backgroundColor: bannerColors[named] ?? bannerColors["saddlebrown"], paddingX: 2, paddingY: 1, children: Text({ wrap: "wrap", children: runsOf2(segmentsOf(line?.children ?? [], { bold: true })) }) });
    }
  });
  mod.styles.add({
    kind: List2,
    render: (_current, { source }) => {
      const [list] = parsed2(source);
      return Box({ flexDirection: "column", children: list === undefined ? [] : itemsOf(source, list, 0) });
    }
  });
  mod.styles.add({
    kind: BlockQuote,
    render: (_current, { source }) => calloutOf(source) ?? quoteOf(source)
  });
  mod.styles.add({
    kind: Details,
    render: (current, { id, source, summary, body, isOpen }) => {
      const key = `${id ?? ""}\x00${source}`;
      const isShown = current.state.session.openedDetails[key] ?? isOpen;
      const toggle = Button({ plain: true, key: "details", label: `${isShown ? "▾" : "▸"} ${summary}`, onPress: () => void (current.state.session.openedDetails = { ...current.state.session.openedDetails, [key]: !isShown }) });
      return isShown ? Box({ flexDirection: "column", children: [toggle, Box({ paddingLeft: 2, children: Markdown({ text: body }) })] }) : toggle;
    }
  });
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/code.ts
var header2 = "subtle";
var body = "userMessageBackground";
var rowColors = { "+": "diffAdded", "-": "diffRemoved" };
var rowLook = (sign, otherwise) => sign === " " ? otherwise === undefined ? {} : { backgroundColor: otherwise } : { backgroundColor: rowColors[sign] };
var treeGlyph = /[├└]──/;
var noted2 = /^(.*?\S)\s{2,}<-\s+(.*)$/;
function metaOf(meta, key) {
  const found = new RegExp(`\\b${key}=(?:"([^"]*)"|'([^']*)'|(\\S+))`).exec(meta ?? "");
  return found === null ? undefined : found[1] ?? found[2] ?? found[3];
}
function lineOf(raw, isDiff) {
  const first = raw.charAt(0);
  const sign = isDiff && (first === "+" || first === "-") ? first : " ";
  const rest = isDiff && (first === "+" || first === "-" || first === " ") ? raw.slice(1).replace(/^ /, "") : raw;
  const note = noted2.exec(rest);
  return note === null ? { sign, text: rest, note: undefined } : { sign, text: note[1] ?? "", note: note[2] };
}
function pathOf(root, path) {
  if (root === undefined && !path.startsWith("/"))
    return;
  return path.startsWith("/") ? path : `${root}/${path.replace(/^\.\//, "")}`;
}
function treeRows(lines, root) {
  const parsedRows = lines.map((line) => {
    const glyphs = /^[\s│├└─]*/.exec(line.text)?.[0] ?? "";
    return { ...line, glyphs, name: line.text.slice(glyphs.length), depth: Math.round(cellsOf(glyphs) / 4) };
  });
  const folders = [];
  return parsedRows.map((row, index) => {
    folders.length = Math.min(folders.length, row.depth);
    const parentsAreFolders = folders.length === row.depth;
    const isFolder = row.name.endsWith("/");
    const isPathName = parentsAreFolders && /^[^\s():,<>]+$/.test(row.name);
    const relative = `${folders.join("")}${row.name.replace(/\*$/, "")}`;
    if (isFolder && parentsAreFolders)
      folders.push(row.name);
    const below = parsedRows.slice(index + 1);
    const end = below.findIndex((each) => each.depth <= row.depth);
    const holdsChange = row.sign === " " && (end === -1 ? below : below.slice(0, end)).some((each) => each.sign !== " ");
    return { ...row, path: isPathName && row.sign !== "-" ? pathOf(root, relative) : undefined, holdsChange };
  });
}
function noteColumnOf(widths) {
  return Math.max(0, ...widths) + 2;
}
function noteOf(note, used, column) {
  if (note === undefined)
    return [];
  return [Box({ flexShrink: 0, children: Text({ children: [" ".repeat(Math.max(column - used, 2)), Text({ color: "inactive", children: "<- " }), Text({ italic: true, children: note })] }) })];
}
function treeOf(rows) {
  const column = noteColumnOf(rows.filter((row) => row.note !== undefined).map((row) => 2 + cellsOf(row.glyphs) + cellsOf(row.name)));
  return Box({
    flexDirection: "column",
    children: rows.map((row) => {
      const color = row.sign === " " && !row.holdsChange ? "inactive" : "text";
      const name = Text({ color, children: row.name });
      return Box({
        ...rowLook(row.sign),
        children: [
          Text({ color, bold: true, children: `${row.sign === " " ? " " : row.sign} ` }),
          Text({ color: "inactive", children: row.glyphs }),
          row.path === undefined ? name : Text({ children: Link({ href: `file://${row.path}`, children: name }) }),
          ...noteOf(row.note, 2 + cellsOf(row.glyphs) + cellsOf(row.name), column)
        ]
      });
    })
  });
}
function headerOf(title, language, root) {
  if (title === undefined && language === undefined)
    return [];
  const path = title === undefined ? undefined : pathOf(root, title);
  const named = Text({ bold: true, children: title ?? "" });
  return [
    Box({
      backgroundColor: header2,
      paddingX: 1,
      children: [path === undefined ? named : Text({ children: Link({ href: `file://${path}`, children: named }) }), Box({ flexGrow: 1, minWidth: 1 }), Text({ color: "inactive", children: language ?? "" })]
    })
  ];
}
function linesOf(lines, language) {
  const column = noteColumnOf(lines.filter((line) => line.note !== undefined).map((line) => 3 + cellsOf(line.text)));
  return lines.map((line) => {
    const highlighted = language === undefined ? Text({ children: line.text }) : Code({ source: line.text === "" ? " " : line.text, language, wrap: "truncate-end" });
    const code = line.note === undefined ? highlighted : Box({ width: cellsOf(line.text), flexShrink: 1, children: highlighted });
    return Box({
      ...rowLook(line.sign, body),
      children: [Box({ flexShrink: 0, children: Text({ bold: true, children: ` ${line.sign} ` }) }), code, ...noteOf(line.note, 3 + cellsOf(line.text), column)]
    });
  });
}
function code(mod) {
  let root;
  engineOf(mod).claude.session.root().then((found) => root = found).catch((error) => mod.log(`cmod links no file in a code block, because it found no session folder: ${String(error)}`));
  mod.styles.add({
    kind: CodeBlock,
    render: (_current, { lang, meta, value }) => {
      const isDiff = lang === "diff";
      const raw = value.split(`
`);
      const lines = raw.map((line) => lineOf(line, isDiff));
      if (isDiff && raw.some((line) => treeGlyph.test(line)))
        return treeOf(treeRows(lines, root));
      const language = isDiff ? metaOf(meta, "lang") : lang;
      const title = metaOf(meta, "title");
      const pad = Box({ backgroundColor: body, children: Text({ children: " " }) });
      const isWhole = !isDiff && lines.every((line) => line.note === undefined);
      const content = isWhole ? [Box({ backgroundColor: body, paddingX: 1, children: language === undefined ? Text({ children: value }) : Code({ source: value, language }) })] : linesOf(lines, language);
      return Box({ flexDirection: "column", children: [...headerOf(title, language, root), pad, ...content, pad] });
    }
  });
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/messages.ts
var messagesMemory = { senders: {} };
var agentColors = new Set(["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"]);
var uncolored = "inactive";
var builtInAgent = "general-purpose";
var peerKinds = new Set(["peer", "peer-send-message"]);
var frontmatter2 = /^---\r?\n([\s\S]*?)\r?\n---/;
function scalarOf(head, key) {
  return new RegExp(`^${key}:[ \\t]*["']?([^"'\\r\\n#]*?)["']?[ \\t]*(?:#.*)?$`, "m").exec(head)?.[1];
}
async function markdownFiles(folder) {
  const entries = await fs.list(folder).catch(ifMissing([]));
  const nested = await Promise.all(entries.map((entry) => entry.isFolder ? markdownFiles(`${folder}/${entry.name}`) : Promise.resolve(entry.name.endsWith(".md") ? [`${folder}/${entry.name}`] : [])));
  return nested.flat();
}
async function definedColor(folders, name) {
  for (const folder of folders) {
    for (const path of await markdownFiles(folder)) {
      const head = frontmatter2.exec(await fs.read(path))?.[1] ?? "";
      if ((scalarOf(head, "name") ?? path.slice(path.lastIndexOf("/") + 1, -".md".length)) === name)
        return scalarOf(head, "color");
    }
  }
  return;
}
async function agentFolders(configRoot, agent, project) {
  const colon = agent.indexOf(":");
  if (colon === -1)
    return { folders: [`${project}/.claude/agents`, ...configRoot === undefined ? [] : [`${configRoot}/agents`]], name: agent };
  const plugin = agent.slice(0, colon);
  const installed = configRoot === undefined ? undefined : await readJson2(`${configRoot}/plugins/installed_plugins.json`);
  const copy = Object.entries(installed?.plugins ?? {}).find(([id]) => id.replace(/@[^@]*$/, "") === plugin)?.[1][0];
  return { folders: copy === undefined ? [] : [`${copy.installPath}/agents`], name: agent.slice(colon + 1) };
}
async function senderColor(configRoot, session) {
  const { agentType } = session;
  if (agentType === undefined || agentType === builtInAgent)
    return uncolored;
  const { folders, name } = await agentFolders(configRoot, agentType, session.project);
  const color = session.color ?? await definedColor(folders, name);
  return color !== undefined && agentColors.has(color) ? `${color}_FOR_SUBAGENTS_ONLY` : uncolored;
}
function snippetOf(body) {
  const line = body.split(`
`).find((each) => each.trim() !== "") ?? "";
  return line.replace(/^\s*(#+|[-*+]|\d+\.)\s+/, "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
}
function messageRows(mod) {
  let reading;
  const readSenders = (missing) => {
    reading ??= sessions.list({ running: true, everyProject: true }).then(async (listed) => {
      const configRoot = await configRootOf(mod);
      const senders = { ...mod.state.memory.senders, [missing]: null };
      for (const session of listed)
        if (session.title !== "")
          senders[session.title] = session.agentType === undefined ? null : { agent: session.agentType, color: await senderColor(configRoot, session) };
      mod.state.memory.senders = senders;
    }).catch((error) => mod.log(`cmod read no sender of a message, so its row has no badge: ${String(error)}`)).finally(() => reading = undefined);
  };
  const senderOf = (title) => {
    const known = mod.state.memory.senders[title];
    if (known === undefined)
      readSenders(title);
    return known ?? null;
  };
  mod.styles.add({
    kind: Prompt,
    render: (_current, { text, origin, from, isExpanded, Default }) => {
      if (from === undefined || !peerKinds.has(origin.kind) || isExpanded)
        return Default({});
      const sender = senderOf(from.name);
      const badge = sender === null ? [] : [Text({ backgroundColor: sender.color, color: "inverseText", bold: true, children: ` ${sender.agent} ` }), Text({ children: " " })];
      return Text({ wrap: "truncate-end", children: [...badge, Text({ bold: true, children: from.name }), Text({ dimColor: true, children: ` · ${snippetOf(text)}` })] });
    }
  });
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/history.ts
var pageRows = 50;
var historySession = { historyView: { find: "", opened: [], shown: pageRows } };
var historyMemory = { history: null, historyError: null, historyOf: null };
var reloadQuietMs = 1000;
var agentTools2 = new Set(["Agent", "Task"]);
var summaryKeys = ["command", "file_path", "path", "pattern", "url", "description", "query", "skill", "prompt"];
var firstLine2 = (text) => text.trim().split(`
`, 1)[0] ?? "";
function summaryOf(input) {
  if (typeof input !== "object" || input === null)
    return "";
  const fields = input;
  const found = summaryKeys.map((key) => fields[key]).find((value) => typeof value === "string" && value.trim() !== "");
  return found === undefined ? "" : firstLine2(found);
}
function timeOf2(at) {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? "" : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function matchesFind(entry, find) {
  return `${entry.name} ${entry.text}`.toLowerCase().includes(find);
}
var holdsMatch = (entry, find) => matchesFind(entry, find) || entry.children.some((child) => holdsMatch(child, find));
function history(mod, isShown) {
  const { claude, report } = engineOf(mod);
  const messages = new Map;
  const closedTasks = new Map;
  let read;
  let loading;
  let isStale = false;
  const entryOf = (message, results, children) => {
    const base = { key: message.id, message: message.id, at: message.at, isRunning: false, children };
    if (message.type === Reply)
      return { ...base, kind: "reply", name: "Claude", text: firstLine2(message.text), isError: false };
    if (message.type === Skill)
      return { ...base, kind: "skill", name: "Skill", text: message.name, isError: false };
    if (message.type === AttachedFile || message.type === InstructionFile)
      return { ...base, kind: "file", name: "File", text: message.path, isError: false };
    if (message.type === Note && message.from.type === "mod")
      return { ...base, kind: "note", name: "Note", text: `${message.from.name ?? "a mod"}: ${firstLine2(message.text)}`, isError: false };
    if (message.type !== ToolCall)
      return;
    const result = results.get(message.callId);
    return { ...base, kind: "tool", name: message.name, text: summaryOf(message.input), isError: result?.type === ToolResult && result.isError === true };
  };
  const entriesOf = async (list, tasks) => {
    const results = new Map(list.flatMap((message) => message.type === ToolResult ? [[message.callId, message]] : []));
    const entries = [];
    for (const message of list) {
      messages.set(message.id, message);
      const started = message.type === ToolCall && agentTools2.has(message.name) ? tasks.filter((task) => task.openedBy === message.callId) : [];
      const entry = entryOf(message, results, await Promise.all(started.map(taskEntryOf)));
      if (entry !== undefined)
        entries.push(entry);
    }
    return entries;
  };
  const taskEntryOf = async (task) => {
    const [own, handedOn] = await Promise.all([messagesOfTask(task), task.subagents()]);
    const opened = new Set(own.flatMap((message) => message.type === ToolCall ? [message.callId] : []));
    const children = await entriesOf(own.filter((message) => message.type !== Prompt), handedOn);
    const loose = await Promise.all(handedOn.filter((each) => !opened.has(each.openedBy)).map(taskEntryOf));
    return { key: `task:${task.id}`, message: null, kind: "task", name: task.owner.agentType ?? "Task", text: task.title, at: task.openedAt, isError: false, isRunning: task.closedAt === undefined, children: [...children, ...loose] };
  };
  const promptEntryOf = async (turn, own, tasks) => {
    messages.set(turn.prompt.id, turn.prompt);
    const children = await entriesOf(own.filter((message) => message.turn === turn.prompt.id && message.id !== turn.prompt.id), tasks);
    return { key: turn.prompt.id, message: turn.prompt.id, kind: "prompt", name: timeOf2(turn.openedAt), text: firstLine2(turn.prompt.text), at: turn.openedAt, isError: false, isRunning: turn.closedAt === undefined, children };
  };
  const messagesOfTask = async (task) => {
    const kept = closedTasks.get(task.id);
    if (kept !== undefined)
      return kept;
    const list = await task.messages();
    if (task.closedAt !== undefined)
      closedTasks.set(task.id, list);
    return list;
  };
  const messagesOf = async (current) => {
    if (read?.session !== current.id) {
      read = { session: current.id, list: [] };
      closedTasks.clear();
    }
    const known = read;
    const last = known.list.at(-1)?.id;
    known.list.push(...await current.messages(last === undefined ? {} : { after: last }));
    return known.list;
  };
  const load = async () => {
    const current = sessions.current;
    mod.state.memory.historyOf = current.id;
    const [turns, all, tasks] = await Promise.all([current.turns(), messagesOf(current), current.subagents()]);
    const own = all.filter((message) => message.task === undefined);
    messages.clear();
    const prompts = await Promise.all(turns.map((turn) => promptEntryOf(turn, own, tasks)));
    const opened = new Set(own.flatMap((message) => message.type === ToolCall ? [message.callId] : []));
    const loose = await Promise.all(tasks.filter((task) => !opened.has(task.openedBy)).map(taskEntryOf));
    mod.state.memory.history = [...prompts, ...loose];
    mod.state.memory.historyError = null;
  };
  const refresh = () => {
    if (loading !== undefined) {
      isStale = true;
      return;
    }
    loading = load().catch((error) => void (mod.state.memory.historyError = `The conversation did not load: ${messageOf(error)}`)).finally(() => {
      if (!isStale) {
        loading = undefined;
        return;
      }
      isStale = false;
      claude.clock.after(reloadQuietMs, () => {
        loading = undefined;
        refresh();
      });
    });
  };
  const whileShown = () => {
    if (isShown())
      refresh();
  };
  sessions.current.onMessage(whileShown);
  sessions.current.onTurnEnd(whileShown);
  sessions.current.onSubagentStart(whileShown);
  sessions.current.onSubagentEnd(whileShown);
  const scrollTo = (id) => {
    const message = id === null ? undefined : messages.get(id);
    if (message === undefined)
      return;
    sessions.current.scrollTo(message, { block: "start" }).catch((error) => report({ id: "history:scroll", message: "Could not scroll the conversation to that message", error }));
  };
  const change = (next) => void (mod.state.session.historyView = { ...mod.state.session.historyView, ...next });
  const toggle = (key) => {
    const { opened } = mod.state.session.historyView;
    change({ opened: opened.includes(key) ? opened.filter((each) => each !== key) : [...opened, key] });
  };
  const visible = (entries) => {
    const { find, opened, shown: page } = mod.state.session.historyView;
    const lowered = find.trim().toLowerCase();
    const isFinding = lowered !== "";
    const newestFirst = entries.toReversed().filter((entry) => !isFinding || holdsMatch(entry, lowered));
    const rows = [];
    const walk = (list, depth) => {
      for (const entry of list) {
        if (isFinding && depth > 0 && !holdsMatch(entry, lowered))
          continue;
        const isOpen = entry.children.length > 0 && (isFinding ? entry.children.some((child) => holdsMatch(child, lowered)) : opened.includes(entry.key));
        rows.push({ entry, depth, isOpen });
        if (isOpen)
          walk(entry.children, depth + 1);
      }
    };
    walk(newestFirst.slice(0, page), 0);
    return { rows, earlier: Math.max(newestFirst.length - page, 0) };
  };
  const row = ({ entry, depth, isOpen }) => ListItem({
    key: `history:${entry.key}`,
    label: entry.text,
    depth,
    ...depth === 0 ? { description: timeOf2(entry.at) } : { leading: entry.name },
    ...entry.isError ? { tone: "critical" } : {},
    ...entry.isRunning ? { trailing: Badge({ tone: "info", children: "Working" }) } : {},
    ...entry.children.length > 0 ? { isOpen, onOpenChange: () => toggle(entry.key) } : {},
    onPress: () => scrollTo(entry.message ?? entry.children[0]?.message ?? null)
  });
  const draw = () => {
    const { history: entries, historyError } = mod.state.memory;
    const { find, shown } = mod.state.session.historyView;
    if (mod.state.memory.historyOf !== sessions.current.id && loading === undefined)
      refresh();
    const finder = Input({ key: "history:find", value: find, placeholder: "Find a prompt", submitLabel: "find", onInput: (text) => change({ find: text }), onSubmit: (text) => change({ find: text }) });
    const body = () => {
      if (historyError !== null)
        return Banner({ tone: "critical", children: historyError, actions: [Button({ key: "history:retry", label: "Try again", onPress: refresh })] });
      if (entries === null)
        return Text({ dimColor: true, children: "Reading the conversation…" });
      if (entries.length === 0)
        return Text({ dimColor: true, wrap: "wrap", children: "Each prompt you send shows here, with what Claude did for it." });
      const { rows, earlier } = visible(entries);
      if (rows.length === 0)
        return Text({ dimColor: true, children: "No prompt matches." });
      const more = earlier === 0 ? [] : [Button({ plain: true, dimColor: true, key: "history:earlier", label: `Show ${Math.min(earlier, pageRows)} earlier`, onPress: () => change({ shown: shown + pageRows }) })];
      return Box({ flexDirection: "column", children: [List({ label: "History", children: rows.map(row) }), ...more] });
    };
    return Box({ flexDirection: "column", gap: 1, children: [finder, body()] });
  };
  return { title: "History", draw, refresh };
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/sidebar.ts
var dashboardTab = "dashboard";
var settingsTab = "settings";
var tabHotkeys = 8;
var barColor = "userMessageBackground";
var shownColor = "claude";
var focusedKeys = [
  ["↑↓", "scroll"],
  ["tab", "move"],
  ["esc", "hide"]
];
var unfocusedKeys = [["click", "focus"]];
var panelColumns2 = 4;
var bodyPadding = 2;
var tabText = ({ label, hotkey }) => hotkey === undefined ? label : `${hotkey}: ${label}`;
var closeGlyph = " × ";
var tabColumns = (each) => [...tabText(each)].length + 2 + (each.onClose === undefined ? 0 : 1 + [...closeGlyph].length);
var sidebarSession = { tabs: [], shown: dashboardTab };
var keyOf = ({ mod, id }) => `${mod}/${id}`;
function sidebar(mod, settings, history, openInBrowser) {
  const { parts, widgets } = engineOf(mod);
  if (parts === undefined || widgets === undefined)
    throw new Error("cmod draws no Sidebar, because the cmod plugin started without its views, pages, and widgets.");
  const told = new Set;
  const historyTab = { mod: mod.name, id: "history", params: null };
  const historyKey = keyOf(historyTab);
  const isHistory = (open) => keyOf(open) === historyKey;
  const historyView = history(() => mod.state.session.tabs.some(isHistory) && pane.isShown && mod.state.session.shown === historyKey || historyPart.isShown);
  const declaredOf = (name) => parts.declared().find((each) => each.mod === name);
  const isPage = ({ mod: name, id }) => declaredOf(name)?.pages.some((page) => page.id === id) === true;
  const titleOf = (open) => {
    if (isHistory(open))
      return historyView.title;
    if (open.id === installView)
      return `Install ${open.mod}`;
    const declared = declaredOf(open.mod);
    return [...declared?.views ?? [], ...declared?.pages ?? []].find((each) => each.id === open.id)?.title ?? open.id;
  };
  const tell = () => {
    const shown = mod.state.session.shown;
    const open = mod.state.session.tabs.filter((each) => !isHistory(each));
    const isShown = pane.isShown;
    const inSettings = isShown && shown === settingsTab ? view.shownView() : undefined;
    const mods = new Set([...told, ...open.map((each) => each.mod), ...inSettings === undefined ? [] : [inSettings.mod]]);
    for (const name of mods) {
      const own = open.filter((each) => each.mod === name);
      const inPane = inSettings?.mod === name ? inSettings.id : isShown ? own.find((each) => keyOf(each) === shown)?.id : undefined;
      const shownId = inPane ?? null;
      parts.tell(name, { open: own.map(({ id, params }) => ({ id, params })), shown: shownId, isFocused: inPane !== undefined && pane.isFocused });
      if (own.length === 0 && shownId === null)
        told.delete(name);
      else
        told.add(name);
    }
  };
  const show = (tab) => {
    mod.state.session.shown = tab;
    tell();
  };
  const closeTab = async (key) => {
    const { tabs: open, shown } = mod.state.session;
    const index = open.findIndex((each) => keyOf(each) === key);
    if (index === -1)
      return;
    const left = open.filter((each) => keyOf(each) !== key);
    mod.state.session.tabs = left;
    if (shown !== key)
      return tell();
    const next = left[Math.min(index, left.length - 1)];
    if (next === undefined) {
      mod.state.session.shown = dashboardTab;
      await pane.close();
      return tell();
    }
    show(keyOf(next));
  };
  const tab = ({ key, label, hotkey, isShown, onClose }) => {
    const closes = onClose === undefined ? [] : [Button({ plain: true, key: `close:${key}`, onPress: onClose, children: Text({ ...isShown ? { color: shownColor, backgroundColor: "inverseText" } : { color: barColor, backgroundColor: "inactive" }, children: closeGlyph }) })];
    return Box({
      flexShrink: 0,
      paddingX: 1,
      columnGap: 1,
      ...isShown ? { backgroundColor: shownColor } : {},
      children: [isShown ? Text({ color: "inverseText", bold: true, children: tabText({ label, hotkey }) }) : Button({ plain: true, dimColor: true, key: `tab:${key}`, ...hotkey === undefined ? {} : { hotkey }, label, onPress: () => show(key) }), ...closes]
    });
  };
  const edge = (glyph, left, right, columns) => {
    const widths = left.map(tabColumns);
    const rightColumns = tabColumns(right);
    const leftColumns = widths.reduce((sum, width) => sum + width, 0);
    if (leftColumns + rightColumns > columns)
      return Text({ color: barColor, children: glyph.repeat(columns) });
    const shown = left.findIndex((each) => each.isShown);
    const start = shown === -1 ? columns - rightColumns : widths.slice(0, shown).reduce((sum, width) => sum + width, 0);
    const width = shown === -1 ? rightColumns : widths[shown] ?? 0;
    return Text({ children: [Text({ color: barColor, children: glyph.repeat(start) }), Text({ color: shownColor, children: glyph.repeat(width) }), Text({ color: barColor, children: glyph.repeat(columns - start - width) })] });
  };
  const arrangeWidgets = async () => {
    show(settingsTab);
    await view.show(mod.name, "widgets");
    tell();
  };
  const emptyDashboard = () => Box({
    flexDirection: "column",
    gap: 1,
    children: [
      Box({ flexDirection: "column", children: [Text({ children: "Nothing is on the Dashboard yet." }), Text({ dimColor: true, wrap: "wrap", children: "Place the widgets your mods add here, in Settings." })] }),
      filledButton({ key: "arrange-widgets", variant: "primary", label: "Arrange widgets", onPress: () => void arrangeWidgets() })
    ]
  });
  const openTabOf = (tab) => mod.state.session.tabs.find((each) => keyOf(each) === tab);
  const drawDashboard = (columns, surface) => {
    const rows = widgets.rows(Dashboard, { columns: columns - panelColumns2, surface });
    return Panel({ title: "Widgets", children: rows.length === 0 ? emptyDashboard() : Box({ flexDirection: "column", children: rows }) });
  };
  const drawHistory = () => Panel({ title: historyView.title, children: historyView.draw() });
  const bodyOf = (tab, columns, isFocused, surface) => {
    if (tab === settingsTab)
      return view.draw(columns, isFocused, surface);
    const open = openTabOf(tab);
    if (open === undefined)
      return drawDashboard(columns, surface);
    if (isHistory(open))
      return drawHistory();
    const drawing = `Drawing ${titleOf(open)}…`;
    if (isPage(open))
      return parts.element(open.mod, open.id, open.params, columns, isFocused, surface) ?? Text({ dimColor: true, children: drawing });
    return Panel({ title: open.mod, children: parts.element(open.mod, open.id, open.params, columns - panelColumns2, isFocused, surface) ?? Text({ dimColor: true, children: drawing }) });
  };
  const tabViews = (shownTab) => ({
    left: [
      { key: dashboardTab, label: "Dashboard", hotkey: "0", isShown: shownTab === dashboardTab, onClose: undefined },
      ...mod.state.session.tabs.map((each, index) => {
        const key = keyOf(each);
        return { key, label: titleOf(each), hotkey: index < tabHotkeys ? `${index + 1}` : undefined, isShown: key === shownTab, onClose: () => void closeTab(key) };
      })
    ],
    right: { key: settingsTab, label: "Settings", hotkey: "9", isShown: shownTab === settingsTab, onClose: undefined }
  });
  const pane = mod.panes.add({
    id: "sidebar",
    title: "Sidebar",
    closeOnEscape: true,
    render(current, { bodyColumns, isFocused, placement, scroll, surface }) {
      const { tabs: open, shown } = current.state.session;
      const isTabShown = open.some((each) => keyOf(each) === shown);
      const shownTab = shown === settingsTab || isTabShown ? shown : dashboardTab;
      const { left, right } = tabViews(shownTab);
      const shownOpen = openTabOf(shownTab);
      const fillsWidth = shownOpen !== undefined && isPage(shownOpen);
      const tabBar = Box({
        flexDirection: "column",
        children: [
          edge("▄", left, right, bodyColumns),
          Box({ backgroundColor: barColor, justifyContent: "space-between", children: [Box({ flexWrap: "wrap", flexShrink: 1, minWidth: 0, children: left.map(tab) }), tab(right)] }),
          edge("▀", left, right, bodyColumns)
        ]
      });
      const keyBar = Box({
        backgroundColor: barColor,
        paddingX: 1,
        columnGap: 2,
        flexWrap: "wrap",
        children: [...(isFocused ? focusedKeys : unfocusedKeys).map(([keys, does]) => Text({ wrap: "truncate-end", children: [keys, Text({ dimColor: true, children: ` ${does}` })] })), Button({ plain: true, key: "open-in-browser", label: "open in browser", onPress: () => void openInBrowser() })]
      });
      return Box({
        flexDirection: "column",
        gap: 1,
        ...placement === "dock" ? { minHeight: scroll.bodyRows } : {},
        children: [tabBar, Box({ flexDirection: "column", flexGrow: 1, ...fillsWidth ? {} : { paddingX: 1 }, children: bodyOf(shownTab, fillsWidth ? bodyColumns : bodyColumns - bodyPadding, isFocused, surface) }), keyBar]
      });
    },
    onClose: () => tell()
  });
  const view = settings(pane, () => tell(), () => pane.isShown && mod.state.session.shown === settingsTab || settingsPart.isShown);
  let dashboardView;
  const hasDashboard = () => {
    const layout = widgets.layout();
    const running = new Set(widgets.widgets().map((widget) => widget.key));
    return layout.areas[Dashboard].some((row) => [...row.left, ...row.right].some((key) => running.has(key) && !layout.hidden.includes(key)));
  };
  const placeDashboard = () => {
    if (hasDashboard() === (dashboardView !== undefined))
      return;
    if (dashboardView === undefined)
      dashboardView = mod.views.add({ id: dashboardTab, title: "Dashboard", render: (_current, { columns, surface }) => drawDashboard(columns, surface) });
    else {
      dashboardView.remove();
      dashboardView = undefined;
    }
  };
  placeDashboard();
  widgets.onChange(placeDashboard);
  const historyPart = mod.views.add({ id: historyTab.id, title: historyView.title, render: () => drawHistory() });
  const settingsPart = mod.views.add({ id: settingsTab, title: "Settings", render: (_current, { columns, isFocused, surface }) => view.draw(columns, isFocused, surface) });
  const isFixedTab = (name, id) => name === mod.name && (id === dashboardTab || id === settingsTab);
  const placeOf = (name, id) => declaredOf(name)?.views.find((each) => each.id === id)?.place;
  const addTab = (opened) => {
    const open = mod.state.session.tabs;
    mod.state.session.tabs = open.some((each) => keyOf(each) === keyOf(opened)) ? open.map((each) => keyOf(each) === keyOf(opened) ? opened : each) : [...open, opened];
  };
  const apply = async (name, requests) => {
    for (const request of requests) {
      if ("open" in request && placeOf(name, request.open) === "settings") {
        show(settingsTab);
        if (!parts.isHosted())
          await pane.open({ focus: true });
        await view.show(name, `view:${request.open}`, request.params);
      } else if ("open" in request) {
        const opened = { mod: name, id: request.open, params: request.params };
        addTab(opened);
        show(keyOf(opened));
        if (!parts.isHosted())
          await pane.open(request.focus === true ? { focus: true } : {});
      } else if ("close" in request) {
        if (!view.closeView(name, request.close))
          await closeTab(keyOf({ mod: name, id: request.close }));
      } else if ("scroll" in request) {
        const to = typeof request.to === "string" ? request.to : { key: `${name}/${request.scroll}:${request.to.key}` };
        await pane.scrollTo(to, request.block === undefined ? {} : { block: request.block });
      } else if ("focus" in request) {
        await pane.focus(`${name}/${request.focus}:${request.key}`);
      } else if ("settings" in request) {
        show(settingsTab);
        if (!parts.isHosted())
          await pane.open({ focus: true });
        await view.show(name, request.tab);
      } else {
        engineOf(mod).claude.ui.warn(`page-request:${name}`, `cmod: ${name} sent a request this cmod does not know, so it skips it: ${JSON.stringify(request)}`);
      }
    }
    tell();
  };
  parts.apply(apply);
  parts.onOpen(async (name, id, isOpen) => {
    if (isFixedTab(name, id))
      return;
    if (isOpen)
      addTab({ mod: name, id, params: openTabOf(keyOf({ mod: name, id }))?.params ?? null });
    else
      await closeTab(keyOf({ mod: name, id }));
    tell();
  });
  const reveal = async (id) => {
    if (!parts.revealed(mod.name, id))
      await pane.open({ focus: true });
  };
  const openHistory = async () => {
    addTab(historyTab);
    show(historyKey);
    historyView.refresh();
    await reveal(historyTab.id);
    tell();
  };
  return {
    pane,
    refreshSettings: () => view.refresh(),
    async toggle() {
      await pane.toggle({ focus: true });
      tell();
    },
    async toggleSettings() {
      if (pane.isShown && mod.state.session.shown === settingsTab) {
        await pane.close();
        return tell();
      }
      show(settingsTab);
      await reveal(settingsTab);
      tell();
    },
    async openSettings(name) {
      show(settingsTab);
      await reveal(settingsTab);
      if (name !== undefined)
        await view.show(name);
      tell();
    },
    openHistory,
    async toggleHistory() {
      if (pane.isShown && mod.state.session.shown === historyKey)
        return closeTab(historyKey);
      await openHistory();
    }
  };
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/web.ts
function webUi(mod, server) {
  const { claude, report } = engineOf(mod);
  const openInBrowser = async () => {
    try {
      await refreshPreferences(mod);
      if (!mod.state.memory.preferences.servesWebUi) {
        await writePreference(mod, "servesWebUi", true);
        await refreshPreferences(mod);
      }
      await server.ready();
      const { exitCode, stdout, stderr } = await claude.process.run(["cmod", "web"]);
      const home = stdout.trim().split(`
`)[0] ?? "";
      const address = Button({ plain: true, key: "web:address", href: home, label: home });
      if (exitCode === 0)
        mod.toast.success("The browser app is open", { description: address });
      else if (home !== "")
        mod.toast.info("Open this address in your browser", { description: address, duration: Number.POSITIVE_INFINITY });
      else
        report({ id: "web:open", message: "Could not open the browser app", description: `cmod web ${formatExit(exitCode, cmodError(stderr, "web"))}`, isCritical: true });
    } catch (error) {
      report({ id: "web:open", message: "Could not open the browser app", error, isCritical: true });
    }
  };
  return {
    openInBrowser: () => new Promise((resolve) => void claude.clock.after(0, () => void openInBrowser().then(resolve)))
  };
}

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/src/mod.ts
var cmodGlobal = { installedPlugins: null, boundHotkeys: [], pluginsCheckedAt: null };
var cmodSession = { tip: null, ...sidebarSession, ...settingsSession, ...historySession, ...blocksSession };
var nameOf3 = (id) => id.replace(/@[^@]*$/, "");
function versionsByName(versions) {
  const named = new Map;
  for (const [id, version] of Object.entries(versions))
    if (!named.has(nameOf3(id)))
      named.set(nameOf3(id), version);
  return named;
}
var loaded = {};
var unloaded = new Set;
var toldParts;
var loading = Promise.resolve();
var isLoaded = async (name) => {
  await loading;
  return Object.keys(loaded).some((id) => nameOf3(id) === name) || !unloaded.has(name) && toldParts?.declared().some((told) => told.mod === name) === true;
};
var newestMessages = 8;
var reloadDelayMs = 500;
var linkedWaitMs = 35000;
var linkedAfterTurnMs = 5000;
var watchCheckMs = 1e4;
var watchStaleMs = 15000;
var reloadEcho = "<command-name>/reload-plugins</command-name>";
var reloadNote = "<local-command-caveat>cmod reloaded the plugins.</local-command-caveat>";
var reloadToast = "reload";
var oldReloadKey = /^cmod:(hiding-reload|versions-before-reload):/;
var shownChanges = 3;
async function tipOf(mod) {
  const messages = await engineOf(mod).claude.session.messages({ last: newestMessages });
  if (!Array.isArray(messages))
    throw new Error(`Claude Code did not give the newest messages: ${messages.deny}`);
  if (messages.length === 0)
    return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(messages)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
var cmodPlugin = defineMod({
  name: "cmod",
  state: { global: cmodGlobal, session: cmodSession, memory: { ...settingsMemory, ...historyMemory, ...messagesMemory } },
  options: {
    releaseIdleAfter: option.text({
      title: "Release idle sessions after",
      description: "How long a session cmod started waits with no turn before cmod ends its Claude Code process, such as 30s, 2m, or 1h. It starts again the moment someone opens or messages the session. never keeps every process running.",
      default: "2m"
    }),
    releaseHoldWhileShown: option.text({
      title: "Keep a shown session running for",
      description: "How long after an app last shows a session cmod keeps its process running, such as 90s. off keeps nothing for a shown session.",
      default: "90s"
    }),
    releaseMaxBackgroundHold: option.text({
      title: "Keep background work running for",
      description: "The longest cmod keeps an idle session's process running for a background task it still runs, such as 4h or 24h.",
      default: "4h"
    })
  },
  hotkeys: {
    sidebar: { title: "Show or hide the Sidebar", default: "meta+0" },
    settings: { title: "Show or hide Settings", default: "meta+m" },
    history: { title: "Show or hide History", default: "meta+h" }
  },
  async setup(mod) {
    const triedRemovals = new Set;
    const { claude, router, report, widgets, parts } = engineOf(mod);
    if (widgets === undefined)
      throw new Error("cmod draws no widgets, because the cmod plugin started without them.");
    toldParts = parts;
    let finishRead = () => {};
    loading = new Promise((resolve) => finishRead = resolve);
    loaded = {};
    unloaded.clear();
    const server = mod.use(program({ command: ["cmod", "serve"], isService: true, processType: "Interactive" }));
    engineOf(mod).onServeUnreached(() => void server.ready().catch((error) => report({ id: "serve", message: "cmod serve did not start, so this session reaches no other session", error })));
    const web = webUi(mod, server);
    const shown = sidebar(mod, settings2(mod), (isShown) => history(mod, isShown), web.openInBrowser);
    mod.hotkeys.sidebar.onPress(() => shown.toggle());
    mod.hotkeys.settings.onPress(() => shown.toggleSettings());
    mod.hotkeys.history.onPress(() => shown.toggleHistory());
    routeAgents(mod);
    messageRows(mod);
    emphasis(mod);
    blocks(mod);
    code(mod);
    mod.use(slashCommand({
      name: "mods",
      description: "Open Settings, where you turn your mods off or remove them, and change their options, hotkeys, pages, and widgets",
      argumentHint: "[mod]",
      immediate: true,
      reply: ({ positionals }) => shown.openSettings(positionals[0])
    }));
    mod.use(slashCommand({
      name: "history",
      description: "Show this session as a map: each prompt with what Claude did for it, and press a row to scroll the conversation there",
      immediate: true,
      reply: () => shown.openHistory()
    }));
    const bindHotkeys = async (unbound) => {
      for (const [name, hotkey] of unbound) {
        if (mod.hotkeys[name].combo === undefined) {
          const { exitCode, stderr } = await process.run(["cmod", "hotkeys", "set", claude.plugin.root, name, hotkey.default]);
          if (exitCode !== 0) {
            report({ id: `hotkey:${name}`, message: `Could not bind ${hotkey.default} to ${hotkey.title}`, description: `cmod hotkeys set ${formatExit(exitCode, cmodError(stderr, "hotkeys"))}` });
            continue;
          }
        }
        mod.state.global.boundHotkeys = [...mod.state.global.boundHotkeys, name];
      }
    };
    const unbound = Object.entries(cmodPlugin.hotkeys ?? {}).filter(([name]) => !mod.state.global.boundHotkeys.includes(name));
    if (unbound.length > 0)
      bindHotkeys(unbound).catch((error) => report({ id: "hotkeys", message: "Could not bind the hotkeys", error }));
    const store = await storeOf(mod);
    const changed = pluginsChangedPath(store);
    const configRoot = await configRootOf(mod);
    const pluginsFile = configRoot === undefined ? undefined : `${configRoot}/plugins/installed_plugins.json`;
    const pluginsState = async () => {
      const marked = parsePluginsChanged(await fs.read(changed).catch(ifMissing("")));
      const plugins = JSON.stringify([marked.command, pluginsFile === undefined ? "" : await fs.read(pluginsFile).catch(ifMissing("")), (await settings.user.read())["enabledPlugins"] ?? null]);
      return { plugins, linked: marked.linked };
    };
    const hidingReloadKey = async () => sessionKeyOf(mod.name, "hidingReload", await claude.session.id());
    const forgetOldReloadKeys = async () => {
      for (const key of await claude.store.keys())
        if (oldReloadKey.test(key))
          await claude.store.delete(key);
    };
    forgetOldReloadKeys().catch((error) => claude.ui.warn("reload:old-keys", `cmod: kept the reload keys of ended sessions: ${messageOf(error)}`));
    const loadedVersions = async () => {
      if (pluginsFile === undefined)
        return {};
      const installed = JSON.parse(await fs.read(pluginsFile).catch(ifMissing("{}")));
      const enabled = (await claude.settings.read())["enabledPlugins"];
      const root = await claude.session.root();
      const versions = await Promise.all(Object.entries(installed.plugins ?? {}).map(async ([id, copies]) => {
        const loaded = copies.find((copy) => copy.projectPath === root) ?? copies.find((copy) => copy.projectPath === undefined);
        if (enabled?.[id] !== true || loaded === undefined)
          return [];
        const manifest = JSON.parse(await fs.read(`${loaded.installPath}/.claude-plugin/plugin.json`).catch(ifMissing("{}")));
        return [[id, typeof manifest.version === "string" ? manifest.version : loaded.version]];
      }));
      return Object.fromEntries(versions.flat());
    };
    const readLoaded = async () => {
      const previous = loaded;
      loaded = await loadedVersions();
      for (const id of Object.keys(previous))
        if (!Object.hasOwn(loaded, id))
          unloaded.add(nameOf3(id));
      for (const id of Object.keys(loaded))
        unloaded.delete(nameOf3(id));
    };
    const keepLoaded = () => readLoaded().catch((error) => report({ id: "loaded", message: "Could not read which plugins this session loaded", error }));
    keepLoaded().finally(finishRead);
    let loadedState = await pluginsState();
    const startedAt = new Map;
    const changedLinked = ({ linked }) => [...linked].filter(([name, at]) => loadedState.linked.get(name) !== at && at > (startedAt.get(name) ?? -Infinity));
    let isLinkedCheckDue = false;
    let linkedWait;
    let isReloadDue = false;
    let reloadWait;
    const reloadAfter = (ms, readsRecord = false) => {
      reloadWait?.stop();
      reloadWait = mod.after(ms, () => reloadWhenIdle(readsRecord));
    };
    let reloading = Promise.resolve();
    let isWorking = false;
    let isBuildCheckDue = false;
    const isBusyByRecord = async () => {
      const session = await claude.cmod.call({ to: mod.name, method: conversationMethods.session, input: { session: await claude.session.id() } });
      return session.process?.status === "running" || session.process?.status === "waiting";
    };
    const reloadWhenIdle = (readsRecord) => {
      reloading = reloading.then(async () => {
        if (!isReloadDue || isWorking)
          return;
        if (readsRecord && await isBusyByRecord().catch((error) => (claude.ui.warn("reload:status", `cmod: read no status of this session, so Reload runs now: ${messageOf(error)}`), false))) {
          isWorking = true;
          offer("Reloads when this turn ends.", false);
          return;
        }
        isReloadDue = false;
        await reload();
      }).catch((error) => report({ id: reloadToast, message: "Could not reload the plugins", error, retry: reload, isCritical: true }));
    };
    let offered;
    const offer = (description, hasButton) => {
      if (offered === description)
        return;
      offered = description;
      mod.toast.info("Plugins changed", { id: reloadToast, description, ...hasButton ? { action: { label: "Reload", onClick: pressReload } } : {}, duration: Infinity });
    };
    const withdrawOffer = () => {
      offered = undefined;
      mod.toast.dismiss(reloadToast);
    };
    const changesOf = async (linked) => {
      const [before, now] = [versionsByName(loaded), versionsByName(await loadedVersions())];
      const updated = [...now].filter(([name, version]) => before.has(name) && before.get(name) !== version);
      return [
        ...updated.map(([name, version]) => `${name} updated to ${version}`),
        ...linked.filter((name) => !updated.some(([each]) => each === name)).map((name) => `${name} changed`),
        ...[...now.keys()].filter((name) => !before.has(name)).map((name) => `${name} turned on`),
        ...[...before.keys()].filter((name) => !now.has(name)).map((name) => `${name} turned off`)
      ];
    };
    const offerReload = async (linked) => {
      const changes = await changesOf(linked);
      if (changes.length === 0)
        return offer("Reload to use the changes in this session.", true);
      offer(`${changes.length > shownChanges ? `${changes.length} plugins changed` : changes.join(", ")}. Reload to use them in this session.`, true);
    };
    const pressReload = () => {
      isReloadDue = true;
      if (isWorking)
        offer("Reloads when this turn ends.", false);
      reloadAfter(1, true);
    };
    const checkChanges = async () => {
      const state = await pluginsState();
      if ((await claude.session.surfaces()).length === 0)
        return;
      const linked = changedLinked(state);
      if (state.plugins === loadedState.plugins) {
        if (linked.length === 0)
          return withdrawOffer();
        if (isWorking)
          return void (isLinkedCheckDue = true);
        const waitMs = Math.max(...linked.map(([, at]) => at)) + linkedWaitMs - await claude.clock.now();
        if (waitMs > 0) {
          linkedWait?.stop();
          linkedWait = mod.after(waitMs, checkChanges);
          return;
        }
      }
      if (!isReloadDue)
        await offerReload(linked.map(([name]) => name));
    };
    parts?.onStart((name) => {
      claude.clock.now().then((at) => {
        startedAt.set(name, at);
        return checkChanges();
      }).catch((error) => report({ id: reloadToast, message: "Could not read which plugins this session loaded", error }));
    });
    parts?.onDeclare(() => void shown.refreshSettings());
    const reloaded = (state) => {
      loadedState = state;
      loading = keepLoaded();
    };
    const reloadNow = async () => {
      withdrawOffer();
      try {
        const state = await pluginsState();
        await claude.store.set(await hidingReloadKey(), true);
        await claude.command.run({ command: "reload-plugins" });
        reloaded(state);
        await widgets.recheck();
      } catch (error) {
        await claude.store.delete(await hidingReloadKey());
        if (!messageOf(error).includes(heldInput))
          throw error;
        isReloadDue = true;
        return;
      }
      await checkChanges();
    };
    const reload = () => reloadNow().catch((error) => report({ id: reloadToast, message: "Could not reload the plugins", error, retry: reload, isCritical: true }));
    engineOf(mod).onReloadPlugins(reloadNow);
    const stopWorking = () => {
      isWorking = false;
      if (isReloadDue && reloadWait?.isRunning !== true)
        reloadAfter(reloadDelayMs);
      if (isLinkedCheckDue)
        mod.after(linkedAfterTurnMs, checkChanges);
      isLinkedCheckDue = false;
      if (isBuildCheckDue)
        followBuildFailures();
    };
    sessions.current.onTurnEnd(stopWorking);
    router.add("turn.start", async (e, next) => {
      if (e.agentId === undefined)
        isWorking = true;
      return next(e);
    });
    router.add("turn.complete", async (e, next) => {
      const completed = await next(e);
      if (e.agentId === undefined)
        stopWorking();
      return completed;
    });
    router.add("session.append", async (e, next) => {
      if (e.door !== "command" || e.message.isMeta === true)
        return next(e);
      const isReloadEcho = JSON.stringify(e.message.content).includes(reloadEcho);
      const isOwnReload = isReloadEcho && e.origin.kind === "plugin" && "name" in e.origin && e.origin.name === mod.name;
      if (isReloadEcho && !isOwnReload) {
        pluginsState().then((state) => {
          reloaded(state);
          withdrawOffer();
        }).catch((error) => report({ id: reloadToast, message: "Could not read which plugins this session loaded", error }));
      }
      const hidingReload = await hidingReloadKey();
      if (await claude.store.get(hidingReload) !== true)
        return next(e);
      if (!isOwnReload) {
        await claude.store.delete(hidingReload).catch((error) => claude.ui.warn("reload:hide", `cmod: kept hiding /reload-plugins rows, because Claude Code's store refused the change: ${messageOf(error)}`));
        if (e.message.type !== "system")
          return next(e);
      }
      return next({ ...e, message: { ...e.message, content: [{ type: "text", text: reloadNote }] } });
    });
    const sessionAddressed = async (to) => {
      if (typeof to !== "string")
        return;
      const own = await claude.session.id();
      const pid = /^uds:.*\/(\d+)\.sock$/.exec(to)?.[1];
      if (pid !== undefined) {
        const configRoot = await claude.env.configHome() ?? `${await claude.env.home()}/.claude`;
        const record = await claude.fs.read(`${configRoot}/sessions/${pid}.json`).then((text) => JSON.parse(text), ifMissing(undefined));
        return typeof record?.sessionId === "string" && record.sessionId !== own ? SessionId.parse(record.sessionId) : undefined;
      }
      const found = (await sessions.list({ everyProject: true, running: true })).find((each) => each.title === to && each.id !== own);
      return found?.id;
    };
    router.add("tool.call", async (e, next) => {
      if (e.tool !== "SendMessage")
        return next(e);
      const { to, message, notify_when_idle: notifies } = e;
      const target = await sessionAddressed(to);
      if (target === undefined)
        return next(e);
      if (notifies === true)
        await runCmod(claude, ["sessions", "wait", target, "--condition", "ready,ended", "--notify"], await claude.session.id());
      if (typeof message !== "string" || message.trim() === "")
        return { result: notifies === true ? `Session ${target} will mail this session once it is ready or ends.` : "SendMessage needs a message." };
      const receipt = await (await sessions.get(target)).send({ type: Prompt, text: message });
      return { result: `Sent mail ${receipt.id ?? ""} to session ${target} through cmod. ${notifies === true ? "It will mail this session once it is ready or ends." : ""}`.trim() };
    });
    const isCmod = (id) => nameOf3(id) === mod.name;
    const updatedFor = "cmod:cmod-updated-for";
    let isCheckingPlugins = false;
    const modifiedAt = async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.mtimeMs ?? null;
    const pluginsChangedAt = async (file) => [await modifiedAt(file), await modifiedAt(changed)];
    const keepPluginsCurrent = async ({ isForced }) => {
      if (pluginsFile === undefined || isCheckingPlugins)
        return;
      isCheckingPlugins = true;
      let checked;
      try {
        checked = await pluginsChangedAt(pluginsFile);
        if (checked[0] === null || !isForced && JSON.stringify(checked) === JSON.stringify(mod.state.global.pluginsCheckedAt))
          return;
        const session = await claude.session.id();
        const listed = async () => JSON.parse(await runCmod(claude, ["list", "--json"], session));
        const needing = (rows) => rows.filter((row) => row.unsatisfied.some(isCmod));
        const before = await listed();
        const versionsOf = (name) => [...new Set(before.filter((row) => nameOf3(row.name) === name).map((row) => row.version))].toSorted();
        const hasDifferingCopies = (name) => versionsOf(name).length > 1;
        let off = needing(before);
        const others = [...new Set(before.map((row) => nameOf3(row.name)))].filter((name) => name !== mod.name && hasDifferingCopies(name)).toSorted();
        const outdated = [...off.length > 0 || hasDifferingCopies(mod.name) ? [mod.name] : [], ...others];
        const reason = outdated.length > 0 ? JSON.stringify([off.map((row) => row.name).toSorted(), outdated.map((name) => [name, versionsOf(name)])]) : "";
        if (reason !== "" && reason !== await claude.store.get(updatedFor)) {
          await claude.store.set(updatedFor, reason);
          for (const name of outdated)
            await runCmod(claude, ["update", name], session);
          checked = await pluginsChangedAt(pluginsFile);
          off = needing(await listed());
        }
        if (reason === "")
          await claude.store.delete(updatedFor);
        if (off.length > 0)
          report({ id: "needs-cmod", message: `${off.map((row) => row.name).join(", ")} ${off.length === 1 ? "is" : "are"} off`, description: off.map((row) => row.state).join(`
`), retry: updateAgain });
        else
          mod.toast.dismiss("needs-cmod");
        mod.state.global.pluginsCheckedAt = checked;
      } finally {
        isCheckingPlugins = false;
      }
      if (JSON.stringify(await pluginsChangedAt(pluginsFile)) !== JSON.stringify(checked))
        await keepPluginsCurrent({ isForced: false });
    };
    const checkPlugins = (asked) => void keepPluginsCurrent(asked).catch((error) => report({ id: "needs-cmod", message: "Could not update cmod for the mods that need a newer one", error, retry: updateAgain }));
    const updateAgain = async () => {
      await claude.store.delete(updatedFor);
      checkPlugins({ isForced: true });
    };
    checkPlugins({ isForced: (await claude.session.surfaces()).length > 0 });
    const linksFile = linksPath(store);
    const knownMarketplaces = configRoot === undefined ? undefined : `${configRoot}/plugins/known_marketplaces.json`;
    const checkoutOf = async (name) => {
      if (knownMarketplaces === undefined)
        return;
      const checkouts = await linkedCheckoutsOf((path) => fs.read(path).catch(ifMissing(undefined)), await readJson2(knownMarketplaces), parseLinks(await readJson2(linksFile), linksFile));
      return checkouts.find((checkout) => checkout.name === name)?.folder;
    };
    const failuresFile = buildFailuresPath(store);
    let shownFailures = [];
    const showBuildFailures = async () => {
      const failures = JSON.parse(await fs.read(failuresFile).catch(ifMissing("{}")));
      for (const name of shownFailures)
        if (!Object.hasOwn(failures, name))
          mod.toast.dismiss(`build:${name}`);
      shownFailures = shownFailures.filter((name) => Object.hasOwn(failures, name));
      isBuildCheckDue = isWorking;
      if (isWorking)
        return;
      for (const [name, error] of Object.entries(failures)) {
        const root = await checkoutOf(name);
        report({ id: `build:${name}`, message: `${name} does not build`, description: error, ...root === undefined ? {} : { root } });
      }
      shownFailures = Object.keys(failures);
    };
    const followBuildFailures = () => showBuildFailures().catch((error) => report({ id: "build-failures", message: "Could not read which linked mods fail to build", error }));
    followBuildFailures();
    const watchLock = `${store}/watch.lock`;
    let isWatchRunning = false;
    const keepWatching = async () => {
      if (isWatchRunning || await isHeld(claude, watchLock, watchStaleMs))
        return;
      isWatchRunning = true;
      runCmod(claude, ["watch"], await claude.session.id()).catch((error) => report({ id: "watch", message: "Stopped reloading the linked mods", error })).finally(() => void (isWatchRunning = false));
    };
    let isWatching = false;
    const watchIfLinked = async () => {
      if (isWatching || knownMarketplaces === undefined || (await claude.session.surfaces()).length === 0)
        return;
      if (!hasLinkedMods(await readJson2(knownMarketplaces), parseLinks(await readJson2(linksFile), linksFile)))
        return;
      isWatching = true;
      const watchAgain = () => void keepWatching().catch((error) => report({ id: "watch", message: "Could not check that a cmod watch runs", error }));
      watchAgain();
      claude.clock.every(watchCheckMs, watchAgain);
    };
    const startWatching = () => void watchIfLinked().catch((error) => report({ id: "watch", message: "Could not read which mods are linked", error }));
    startWatching();
    engineOf(mod).onStoreChange((part) => {
      const isAll = part === undefined;
      if (isAll || part === "plugins" || part === "links") {
        startWatching();
        checkPlugins({ isForced: false });
      }
      if (isAll || part === "buildFailures")
        followBuildFailures();
      const reads = [isAll || part === "widgets" ? widgets.reload() : undefined, isAll || part === "plugins" || part === "links" ? checkChanges() : undefined, isAll || part === "preferences" ? refreshPreferences(mod) : undefined, isAll || part === "preferences" ? shown.refreshSettings() : undefined];
      Promise.all(reads).catch((error) => report({ id: "store", message: "Could not read the cmod store again", error }));
    });
    settings.onChange({ source: "user" }, () => checkChanges());
    sessions.current.onPrompt(() => checkChanges());
    setUpMods(mod).then(async (mods) => mods.length > 0 ? runCmod(claude, ["sessions", "index"], await claude.session.id()) : undefined).catch((error) => claude.ui.warn("history:index", `cmod: the conversation index did not catch up: ${messageOf(error)}`));
    const tearDown = async (name) => {
      const { exitCode, stdout, stderr } = await process.run(["cmod", "teardown", name, "--events"], { timeoutMs: longestMs });
      const outcome = parseEvent(stdout.trim().split(`
`).at(-1) ?? "");
      const isAnswered = outcome.type === "done" || outcome.type === "missing" || outcome.type === "failed";
      if (isAnswered)
        mod.state.global.installedPlugins = (mod.state.global.installedPlugins ?? []).filter((installed) => installed !== name);
      if (outcome.type === "done")
        mod.toast.success(`${name} is uninstalled`);
      else if (outcome.type === "failed")
        report({ id: `teardown:${name}`, message: `Could not uninstall ${name}`, description: outcome.message });
      else if (exitCode !== 0)
        report({ id: `teardown:${name}`, message: `Could not uninstall ${name}`, description: `cmod teardown ${formatExit(exitCode, cmodError(stderr, "teardown"))}` });
    };
    const watchRemovals = async () => {
      const enabledPlugins = (await settings.user.read())["enabledPlugins"];
      const current = [...new Set(Object.keys(enabledPlugins ?? {}).map(nameOf3))];
      const previous = mod.state.global.installedPlugins;
      const removed = (previous ?? []).filter((name) => !current.includes(name));
      const installed = [...current, ...removed];
      if (previous === null || previous.length !== installed.length || !installed.every((name) => previous.includes(name)))
        mod.state.global.installedPlugins = installed;
      for (const name of removed) {
        if (triedRemovals.has(name))
          continue;
        triedRemovals.add(name);
        tearDown(name).catch((error) => report({ id: `teardown:${name}`, message: `Could not uninstall ${name}`, error }));
      }
    };
    sessions.current.onSessionStart(watchRemovals);
    sessions.current.onPrompt(watchRemovals);
    let applied;
    let following = Promise.resolve();
    let synced;
    const changedAt = async (paths) => Promise.all(paths.map(async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.mtimeMs ?? 0));
    const followRules = async () => {
      const project = await claude.session.root();
      if (synced?.project === project && (await changedAt(synced.watched)).join(",") === synced.stamp)
        return [];
      const startedAt = await claude.clock.now();
      const result = JSON.parse(await runCmod(claude, ["rules", "sync", "--project", project, "--plugin", claude.plugin.root, "--json"], await claude.session.id()));
      const times = await changedAt(result.watched);
      synced = { project, watched: result.watched, stamp: times.some((at) => at >= startedAt - 1000) ? "" : times.join(",") };
      return rulesNotes(result);
    };
    const rulesNotes = (result) => {
      const now = new Map(result.linked.map(({ mod: name, rules }) => [name, new Map(rules.filter((rule) => rule.isGlobal).map((rule) => [rule.name, rule.text]))]));
      const notes = [...now].flatMap(([name, globals]) => {
        const before = applied === undefined ? result.placed.includes(name) ? undefined : globals : applied.get(name);
        const changed = [...globals].filter(([rule, text]) => before?.get(rule) !== text).map(([, text]) => text);
        const withdrawn = [...before ?? []].filter(([rule]) => !globals.has(rule)).map(([, text]) => text);
        return [
          ...changed.length === 0 ? [] : [[before === undefined ? `The ${name} mod adds these rules from now on:` : `The ${name} mod changed these rules, which apply from now on:`, ...changed].join(`

`)],
          ...withdrawn.length === 0 ? [] : [[`These rules of the ${name} mod no longer apply:`, ...withdrawn].join(`

`)]
        ];
      });
      const gone = applied === undefined ? result.removed : [...applied.keys()].filter((name) => !now.has(name));
      applied = now;
      return [...notes, ...gone.map((name) => `The ${name} mod's rules no longer apply.`)];
    };
    const keepRules = async () => {
      let notes = [];
      following = following.then(async () => void (notes = await followRules())).catch((error) => report({ id: "rules", message: "Could not link the mods' rules", error }));
      await following;
      return notes;
    };
    const rulesNote = async () => {
      const notes = await keepRules();
      return notes.length === 0 ? undefined : { note: notes.join(`

`) };
    };
    sessions.current.beforeSessionStart(async () => {
      try {
        return { note: deviceNote(await device.read(), new Date(await claude.clock.now()).toISOString()) };
      } catch (error) {
        if (!(error instanceof MissingMachineId))
          throw error;
        mod.log(`this start's note names no device, because ${error.message}`);
        return;
      }
    });
    sessions.current.beforeSessionStart(async () => {
      const asked = (await claude.settings.read())["env"]?.["CMOD_TASK"];
      const { session } = typeof asked === "string" ? JSON.parse(asked) : {};
      if (typeof session !== "string" || session === "")
        return;
      return { note: `Session ${session} started this session as a task, and your last reply each turn goes to it as the task's answer, so end each turn with what it needs. Start no background sessions or tasks unless your task says to.` };
    });
    sessions.current.beforeSessionStart(rulesNote);
    sessions.current.beforePrompt(rulesNote, { timeoutMs: 60000 });
    sessions.current.onTurnEnd(async () => {
      mod.state.session.tip = await tipOf(mod);
    });
    return {
      async forkParent() {
        const tip = await tipOf(mod);
        if (tip === null)
          return null;
        const current = await claude.session.id();
        return (await sessionsWith(claude, mod.name, "tip", tip)).find((session) => session !== current) ?? null;
      },
      async updateSettings(input) {
        await runCmod(claude, ["settings", "update", input.mod, input.source, JSON.stringify(input.values), "--project", input.project], await claude.session.id());
        return null;
      },
      [failedMethod]: failureLog(mod),
      async[loadedMethod](input) {
        if (typeof input.name !== "string")
          throw new Error(`${loadedMethod} takes the name of a mod, as { name: 'my-mod' }.`);
        return isLoaded(input.name);
      }
    };
  }
});

// ../../../../../tmp/cmod-publish-cmod-acS3zr/release/hooks/register.ts
function register(addHook, options) {
  addHook("engine.create", async (_$, eventInput, passOn) => {
    const built = await passOn(eventInput);
    const cmod = {
      async call(input) {
        throw new Error(await isLoaded(input.to) ? didNotAnswer(input.to) : notInstalled(input.to));
      }
    };
    return { ...built, cmod };
  });
  registerCmodPlugin(addHook, cmodPlugin, options);
}
export {
  register
};

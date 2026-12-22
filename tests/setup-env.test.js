const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

function tempDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "setup-env-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("setup writes the plugin-path registry and leaves the session env file alone", (t) => {
  const directory = tempDirectory(t);
  const data = path.join(directory, "plugin data'$HOME");
  fs.mkdirSync(data);
  fs.copyFileSync(path.join(__dirname, "../scripts/native-deps.json"), path.join(data, "package.json"));
  const registryPath = path.join(directory, ".copilot-studio-cli/plugin-paths.json");
  const envFile = path.join(directory, "session.env");
  fs.writeFileSync(envFile, "export OTHER_PLUGIN=value\n");
  const missingEnvFile = path.join(directory, "missing.env");
  const cases = [
    { CLAUDE_PLUGIN_DATA: data, COPILOT_PLUGIN_DATA: "", CLAUDE_ENV_FILE: envFile },
    { CLAUDE_PLUGIN_DATA: data, COPILOT_PLUGIN_DATA: "", CLAUDE_ENV_FILE: missingEnvFile },
    { CLAUDE_PLUGIN_DATA: "", COPILOT_PLUGIN_DATA: data, CLAUDE_ENV_FILE: envFile },
    { CLAUDE_PLUGIN_DATA: "", COPILOT_PLUGIN_DATA: data },
  ];
  for (const hostEnv of cases) {
    fs.rmSync(registryPath, { force: true });
    const env = { ...process.env, HOME: directory, USERPROFILE: directory, ...hostEnv };
    if (!("CLAUDE_ENV_FILE" in hostEnv)) delete env.CLAUDE_ENV_FILE;
    const result = spawnSync(process.execPath, [path.join(__dirname, "../hooks/setup.js")], { env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
    assert.equal(registry.pluginData, data);
    assert.equal(registry.pluginRoot, path.resolve(__dirname, ".."));
  }
  assert.equal(fs.readFileSync(envFile, "utf8"), "export OTHER_PLUGIN=value\n");
  assert.equal(fs.existsSync(missingEnvFile), false);
});

test("bundled scripts resolve native deps from the registry without CLAUDE_PLUGIN_DATA", (t) => {
  const directory = tempDirectory(t);
  const data = path.join(directory, "data");
  fs.mkdirSync(path.join(data, "node_modules", "registry-probe"), { recursive: true });
  fs.writeFileSync(path.join(data, "node_modules", "registry-probe", "index.js"), "module.exports = 'from-registry';\n");
  fs.mkdirSync(path.join(directory, ".copilot-studio-cli"));
  fs.writeFileSync(path.join(directory, ".copilot-studio-cli", "plugin-paths.json"), JSON.stringify({ pluginData: data }));
  for (const bundle of ["chat-with-agent", "manage-agent", "eval-api"]) {
    const source = fs.readFileSync(path.join(__dirname, `../scripts/${bundle}.bundle.js`), "utf8");
    const banner = source.slice(0, source.indexOf("\n"));
    const env = { ...process.env, HOME: directory, USERPROFILE: directory };
    delete env.CLAUDE_PLUGIN_DATA;
    delete env.NODE_PATH;
    const result = spawnSync(process.execPath, ["-e", banner + "\nprocess.stdout.write(require('registry-probe'))"], { env, encoding: "utf8" });
    assert.equal(result.status, 0, `${bundle}: ${result.stderr}`);
    assert.equal(result.stdout, "from-registry", bundle);
  }
});

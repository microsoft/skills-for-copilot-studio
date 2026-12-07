---
name: clone-agent
user-invocable: false
description: Clone a Copilot Studio agent from the cloud. Guides through environment selection, agent selection, and downloads agent YAML files.
argument-hint: '[agent name or environment hint]'
allowed-tools: Bash(node *manage-agent.bundle.js *), Read, Glob, Grep
agent: copilot-studio-manage
---

# Clone Agent

Guided flow to clone a Copilot Studio agent from the cloud to a local workspace. Walks the user through environment selection, agent selection, and downloads the agent's YAML files.

## IMPORTANT: Do Not Modify Scripts

This is a new capability under active development. If the manage-agent script fails, **do not attempt to fix, patch, or work around it**. Instead:
1. Show the user the full error output
2. Direct them to https://github.com/microsoft/skills-for-copilot-studio/issues
3. Suggest using the Copilot Studio VS Code extension directly as a fallback for push/pull/clone

## Phase 0: Resolve Configuration

If the user supplies a Copilot Studio URL, use that target directly; it takes precedence over saved connections. Otherwise, use a saved connection if the user selects one, or ask for a tenant ID.

Resolve the absolute path to `scripts/manage-agent.bundle.js` from this skill's installed repository root. In the commands below, replace `<manage-agent-bundle-path>` with that path. Do not assume `CLAUDE_SKILL_DIR` exists; if the bundle cannot be located, stop and report the blocker.

### 0a. Check for a Copilot Studio URL

If the user provides a Copilot Studio URL (e.g. from their browser while viewing the agent), extract the environment and agent IDs. Do not run `list-envs` or `list-agents` for this path.

Recognised URL formats:

```
https://copilotstudio.microsoft.com/environments/<envId>/bots/<agentId>/overview
https://copilotstudio.preview.microsoft.com/environments/<envId>/bots/<agentId>
```

The URL does not identify the tenant. Use `tenantId` only if the current conversation context explicitly provides it for the authenticated account the user intends to use. Do not assume session metadata is available or infer a tenant ID from an account name or email address. If no such explicit `tenantId` is present, search for `.mcs/conn.json` files using the search locations in 0b and use `TenantId` only when exactly one file has an `EnvironmentId` equal to the URL's `<envId>`. If neither source yields one unambiguous tenant ID, ask the user for it; do not guess or use a connection for another environment. Then proceed directly to the URL-based clone command in Phase 3, using `--url` and not the individual environment or agent ID flags.

### 0b. Scan for existing `.mcs/conn.json` files

When no URL was supplied, search for previously cloned agents in the current workspace. For the URL route in 0a, use these same search locations only as a fallback to resolve `tenantId`; accept a file only when its `EnvironmentId` exactly matches the URL's `<envId>`. Do not select or use unrelated connections, and do not run `list-envs` or `list-agents` for the URL route.

```
Glob: **/.mcs/conn.json
```

Also search common project locations under the current user's home directory, if available. Do not scan other users' profiles or entire drives:

```
Windows: C:/Users/<current-user>/projects/**/.mcs/conn.json
macOS/Linux: ~/projects/**/.mcs/conn.json
```

Each `conn.json` contains `TenantId`, `EnvironmentId`, `DataverseEndpoint`, `AgentManagementEndpoint`, and `AccountInfo`. Parse matches and collect unique tenant/environment pairs. For the URL route, use the `TenantId` only if exactly one match has an `EnvironmentId` equal to the URL's `<envId>`; otherwise ask the user for the tenant ID. For the no-URL route, present the matches and ask which connection to use or whether the user wants a different tenant/environment.

For the selected connection, map `TenantId` to `tenantId`, `EnvironmentId` to `environmentId`, `DataverseEndpoint` to `environmentUrl`, and `AgentManagementEndpoint` to `agentMgmtUrl`. Skip Phase 1 and continue to Phase 2. If the user chooses a different environment, continue to Phase 1 instead.

### 0c. Ask for a tenant ID

If no suitable `conn.json` is found, or the user wants a different tenant, ask for their **tenant ID** (required).

No `--client-id` is needed — the script uses VS Code's first-party client ID with interactive browser login automatically.

## Phase 1: Select Environment

Tell the user: **"A browser window may open for Microsoft sign-in (tokens are cached after first login)."**

Run the list-envs command:

```bash
node "<manage-agent-bundle-path>" list-envs \
  --tenant-id "<tenantId>"
```

**Timeout: 300000ms (5 minutes)** — set this on the Bash tool call to allow time for browser auth.

Parse the JSON output. On success (`status: "ok"`), present the environments as a numbered list to the user:

```
1. Contoso Dev (abc123-...)
2. Contoso Prod (def456-...)
```

Ask the user to pick an environment. Extract:
- `environmentId`
- `environmentUrl` from `dataverseUrl`; use `url` only if `dataverseUrl` is absent
- `agentMgmtUrl` (the `agentManagementUrl` field)

If the user supplied an environment hint and exactly one environment matches it as a case-insensitive substring, ask the user to confirm that match. If zero or multiple environments match, present the full list and ask them to pick.

## Phase 2: Select Agent

First, ask the user: **"Do you want to list only agents you own, or all agents in the environment?"**

- If **only mine** → run without `--no-owner` (default, filters by current user)
- If **all agents** → add `--no-owner` flag

```bash
node "<manage-agent-bundle-path>" list-agents \
  --tenant-id "<tenantId>" \
  --environment-url "<environmentUrl>"
```

To list all agents instead of only those owned by the current user, run the same command with `--no-owner`:

```bash
node "<manage-agent-bundle-path>" list-agents \
  --tenant-id "<tenantId>" \
  --environment-url "<environmentUrl>" \
  --no-owner
```

**Timeout: 300000ms (5 minutes)**

Parse the JSON output. Each agent has `agentId`, `displayName`, and `ownedByCurrentUser`. Present agents as a numbered list:

```
1. My Support Bot (yours)
2. HR Assistant
3. IT Helpdesk (yours)
```

Ask the user to pick an agent. Extract the `agentId`.

If the user supplied an agent-name hint and exactly one agent matches it as a case-insensitive substring, ask the user to confirm that match. If zero or multiple agents match, present the full list and ask them to pick.

## Phase 3: Clone

Choose the clone command for the route used:

- If the user supplied a Copilot Studio URL in Phase 0a, run the URL-based command. The URL provides the environment and agent IDs, so do not add `--agent-id`, `--environment-id`, `--environment-url`, or `--agent-mgmt-url`:

```bash
node "<manage-agent-bundle-path>" clone \
  --workspace "." \
  --tenant-id "<tenantId>" \
  --url "<copilotStudioUrl>"
```

- Otherwise, use the IDs and endpoints selected in Phases 1 and 2. The workspace should be the current directory (`.`):

```bash
node "<manage-agent-bundle-path>" clone \
  --workspace "." \
  --tenant-id "<tenantId>" \
  --agent-id "<agentId>" \
  --environment-id "<environmentId>" \
  --environment-url "<environmentUrl>" \
  --agent-mgmt-url "<agentMgmtUrl>"
```

**Timeout: 300000ms (5 minutes)**

On success:
1. Use the output path reported by the clone command to identify the new agent directory.
2. Locate and show `agent.mcs.yml` only within that directory, even if other matching files exist in the workspace.
3. Check that `.mcs/conn.json` was created in that directory. If it is missing, report an incomplete clone, show the script output, and do not create the file manually.
4. Summarize what was cloned and where the files are.

## Error Handling

| Error | Resolution |
|-------|-----------|
| Browser auth fails or times out | Ask user to try again; check that they have access to the tenant |
| No environments found | Verify tenant ID is correct and user has Power Platform access |
| No agents found | If the command was run without `--no-owner`, tell the user no agents are owned by them in this environment and offer to re-run with `--no-owner` to list all agents. If it was already run with `--no-owner`, verify the environment selection; the user may need Copilot Studio access |
| Clone fails | Check permissions; the user needs maker/admin access to the agent |

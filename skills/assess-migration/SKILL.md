---
user-invocable: false
description: >
  Assess a standard harness agent's readiness to migrate to the Microsoft Copilot harness.
  Inventories topics, actions, variables, knowledge sources, and child agents, maps each
  to its Copilot harness equivalent, flags blockers, and outputs a migration readiness report.
  Use when the user asks about migrating, upgrading, or moving their agent to the new harness.
allowed-tools: Read, Glob, Grep
context: fork
agent: copilot-studio-advisor
---

# Assess Migration Readiness

Analyze a standard harness agent and produce a migration readiness report for the Microsoft Copilot harness. This skill is advisory only — it reads YAML and generates a report. It never modifies files.

## Phase 1: Discover and Inventory the Agent

1. **Find the agent**:
   ```
   Glob: **/agent.mcs.yml
   ```
   If multiple agents are found, ask the user which one to assess. NEVER hardcode an agent name or path.

2. **Read the core files**:
   - `agent.mcs.yml` — check `kind` (should be `GptComponentMetadata`), read `instructions`, note `aISettings.model.modelNameHint`
   - `settings.mcs.yml` — check `configuration.settings.GenerativeActionsEnabled` (true = generative orchestration, false = classic), read `authenticationMode`, note `language`

3. **Inventory all components** by scanning each directory:

   | Directory | What to look for |
   |-----------|-----------------|
   | `topics/` | All `AdaptiveDialog` files — classify by `beginDialog.kind`: `OnRecognizedIntent` (custom), `OnConversationStart` (Greeting), `OnUnknownIntent` (Fallback), `OnError`, `OnActivity`, `OnRedirect` |
   | `actions/` | Connector actions — check `source.kind` for `ConnectorActionSource` or `McpToolSource` |
   | `knowledge/` | Knowledge sources (`kind: KnowledgeSourceConfiguration`) — check `source.kind` for `SharePointSearchSource`, `PublicSiteSearchSource`, or `DataverseSearchSource` |
   | `agents/` | Child agents (`kind: AgentDialog`) with `beginDialog.kind: OnToolSelected` |
   | `variables/` or inline | Global variables (`.variable.mcs.yml` files) and Power Fx expressions (any value starting with `=`) |

4. **For each topic**, read it and record:
   - Its purpose (from `modelDescription` and trigger phrases in `beginDialog.triggerQueries`)
   - Whether it uses Power Fx (values starting with `=`, e.g. `=Text(Now(), DateTimeFormat.UTC)` or `=System.FallbackCount < 3`)
   - Whether it uses Adaptive Cards (`AdaptiveCardPrompt`, `SendAdaptiveCard`, or JSON with `"type": "AdaptiveCard"`)
   - Whether it has deterministic flow logic (`ConditionGroup`, `Switch`, `SetVariable` chains in `beginDialog.actions`)
   - Whether it calls child agents (`BeginDialog` referencing an `AgentDialog`) or connected agents (`InvokeConnectedAgentTaskAction`)

## Phase 2: Map Components to Copilot Harness Equivalents

The Copilot harness is fundamentally different: the maker defines the **outcome** and the orchestrator decides how to reach it. Don't map components one-for-one — map each component's **purpose** to the right Copilot harness target.

### Authoring and conversation logic

| Standard harness component | Copilot harness target | How to choose |
|---------------------------|----------------------|---------------|
| **Topic** (`OnRecognizedIntent`) | **Skill** or **Tool** | Use a **skill** when the topic is a reusable procedure or context used in a specific scenario. Use a **tool** when the topic mainly performs one action, lookup, or deterministic function |
| **Topic** (deterministic `ConditionGroup`/`Switch` flow) | **Workflow** | Workflows keep deterministic blocks and gain AI-native actions. Move prompts into inline agents for tool orchestration on top of reasoning |
| **System topic** (`OnConversationStart`, `Escalate`, `Goodbye`) | **Instructions** | Define greeting, escalation, and goodbye behavior in agent-level `instructions` |
| **System topic** (`OnUnknownIntent` / Fallback) | **Instructions + knowledge + evaluations** | Define fallback behavior and grounding strategy in instructions; run evaluations for unresolved intents |
| **System topic** (`OnError`) | **Instructions** | The Copilot harness reads errors, reasons about alternatives, and continues. Instruct the agent how to handle specific error types |
| **Power Fx** (values starting with `=`) | **Tool, skill helper, or agent sandbox** | Move deterministic data-manipulation formulas into explicit code. Python/bash in the agent sandbox, or reference from a skill support file |
| **Prompts** (ungrounded LLM calls for classification, sentiment, summarization) | **Instructions** | Copilot harness agents perform these tasks from instructions without dedicated prompts |

### Variables and state

| Standard harness component | Copilot harness target | How to choose |
|---------------------------|----------------------|---------------|
| **Global variables** (short-lived conversation context) | **Conversation history** | The orchestrator tracks short-lived context in the reasoning loop automatically |
| **Global variables** (user preferences, department, role) | **Memory** | Memory persists user context across conversations — the agent learns preferences over time |
| **Global variables** (durable task state) | **Dataverse** | Task context that outlives a single conversation |
| **System variables** (`System.User`, `System.Activity.ChannelId`) | **Tool that fetches context** | No system variables in the Copilot harness. Instruct the agent to call a tool that retrieves user/channel context before responding |

### Integrations and agents

| Standard harness component | Copilot harness target | How to choose |
|---------------------------|----------------------|---------------|
| **Connector actions** | **Tools** (connectors, MCP servers, REST APIs) | Reconnect as tools in the Copilot harness |
| **Child agents** (`kind: AgentDialog`) | **Connected agents** | Child agents don't migrate. Rebuild as connected agents or task agents |
| **Knowledge sources** (`KnowledgeSourceConfiguration`) | **Knowledge sources** | Must be reconnected manually — knowledge sources don't carry over in the upgrade. Azure AI Search requires Foundry IQ or a connector tool instead |

### Capabilities with no current replacement

| Standard harness capability | Status in Copilot harness |
|----------------------------|--------------------------|
| **Adaptive Cards** (structured UI, input forms) | No equivalent yet. Keep on standard harness or redesign without cards |
| **Message interception** (`OnMessageReceived`, `OnAIResponseGenerated`) | No replacement. Cannot intercept/transform messages before or after the agent responds |
| **Grounded-only toggle** (force answers from knowledge only) | Not offered by design. Copilot harness agents have autonomy to decide when to generate content |

Record each mapping with the source file path and the recommended target.

## Phase 3: Flag Blockers and Risks

Check for conditions that block or complicate migration:

### Blockers (migration not possible without workaround)

| Blocker | How to detect | Guidance |
|---------|--------------|----------|
| **Adaptive Cards in core interactions** | `Grep: AdaptiveCardPrompt\|SendAdaptiveCard` in `topics/` | No equivalent in the Copilot harness. Keep on standard harness or redesign the interaction without cards |
| **Message interception topics** | `Grep: OnMessageReceived\|OnAIResponseGenerated` in `topics/` | No replacement exists. If the agent depends on intercepting/transforming messages, it cannot migrate this behavior |
| **Heavy Power Fx in critical paths** | `Grep: "=.*\("` across `topics/` — count files with formula expressions | Power Fx doesn't migrate. Each formula needs a replacement (tool, skill helper code, agent sandbox, or workflow). If most topics use Power Fx, the rework cost is high |

### Risks (migration possible but needs attention)

| Risk | How to detect | Guidance |
|------|--------------|----------|
| **Channel limitations** | Read `settings.mcs.yml` for channel references | Copilot harness currently supports Microsoft Copilot, Teams, demo website, and web app embedding. Check if the agent publishes to WhatsApp, Facebook, SMS, Slack, or other unsupported channels |
| **Authentication mode** | Check `authenticationMode` in `settings.mcs.yml` | `None` and `Entra ID` (integrated) carry over. Manual authentication (`authenticationMode` with custom token endpoint) needs reconfiguration |
| **Deterministic agent pattern** | Count topics with deep `ConditionGroup`/`Switch` nesting and `BeginDialog` chains | Agents with many rule-based flows may work better on the standard harness. The Copilot harness is designed for reasoning-based orchestration, not scripted paths. Consider staying if consistency matters more than autonomous planning |
| **Knowledge sources** | Count `.mcs.yml` files in `knowledge/` | Knowledge sources must be reconnected manually after migration. Azure AI Search sources need Foundry IQ or the Azure AI Search connector as a tool instead |
| **Child agents** | Check `agents/` for `kind: AgentDialog` files | Child agents don't migrate. Each must be rebuilt as a connected agent, task agent, or skill |
| **Billing model change** | Note `GenerativeActionsEnabled` in `settings.mcs.yml` | Standard harness uses per-session licensing. Copilot harness uses usage-based billing through Copilot Credits across the full lifecycle (building, testing, evaluating, running). Evaluate expected credit consumption |

## Phase 4: Generate the Migration Readiness Report

Present a structured report to the user:

```
Migration Readiness Report: <agent-name>

Harness: Standard → Microsoft Copilot
Orchestration mode: <generative|classic>
Model: <current model>

--- Component Inventory ---

Topics: X total (Y custom, Z system)
Actions: X
Knowledge sources: X
Child agents: X
Global variables: X (Y with Power Fx)

--- Migration Map ---

| Component | Source file | Target | Notes |
|-----------|-----------|--------|-------|
| <topic name> | topics/<file> | Skill | <brief note> |
| ... | ... | ... | ... |

--- Blockers ---

[BLOCKER] <description> — <file(s)> affected
  → Workaround: <guidance>

--- Risks ---

[RISK] <description> — <file(s)> affected
  → Mitigation: <guidance>

--- Recommendation ---

Migration complexity: <Simple | Moderate | Complex>
Recommendation: <Migrate | Migrate with caveats | Stay on standard harness>

<1-2 sentence rationale based on the findings>
```

### Complexity guidelines

| Complexity | Criteria |
|-----------|---------|
| **Simple** | No blockers, fewer than 5 custom topics, no Power Fx, no child agents, no Adaptive Cards |
| **Moderate** | No blockers but has Power Fx in a few topics, or has child agents, or has 5-15 custom topics |
| **Complex** | Has blockers, heavy Power Fx usage, Adaptive Cards in core flows, many child agents, or 15+ custom topics |

### Recommendation guidelines

- **Migrate**: Simple complexity, clear benefit from reasoning-based orchestration or new capabilities (memory, skills, Work IQ)
- **Migrate with caveats**: Moderate complexity — worth migrating but plan for rework on specific components
- **Stay on standard harness**: Complex with blockers, or the agent is rule-based and working well — no clear benefit from migration

### When not to migrate

Flag these conditions and recommend staying on the standard harness:
- Tasks are short, clearly scoped, and structured, and consistency matters more than autonomous planning
- The agent requires a predefined conversation sequence with deterministic handoff (e.g., HR intake and routing)
- The agent relies on Adaptive Cards for core interactions (structured input forms, approval cards)
- The agent serves high-volume interactions where fast responses matter more than deeper reasoning

After presenting the report, remind the user:
- The in-product upgrade (preview) can create an initial copy but doesn't migrate knowledge sources, Power Fx, or child agents
- Migration should be treated as re-architecture — start from the agent's tasks and outcomes, not from recreating every component
- Run evaluations on the current agent first with `/copilot-studio:create-eval-set` to establish a benchmark before rebuilding
- Plan for Copilot Credit consumption across the full lifecycle (building, testing, evaluating, running)

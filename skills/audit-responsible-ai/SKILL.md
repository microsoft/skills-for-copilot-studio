---
user-invocable: false
description: >
  Audit a Copilot Studio agent's responsible AI posture. Checks instructions for scope
  boundaries and refusal rules, reviews knowledge and content moderation config, verifies
  escalation paths exist, and flags sensitive-domain risks. Outputs a severity-rated RAI
  audit report. Use when the user asks to review safety, audit responsible AI, or prepare
  an agent for production deployment.
allowed-tools: Read, Glob, Grep
context: fork
agent: copilot-studio-advisor
---

# Audit Responsible AI

Proactively audit a Copilot Studio agent's responsible AI posture before production deployment. This skill reads YAML files and produces an audit report with severity-rated findings. It never modifies files.

## Phase 1: Discover and Read the Agent

1. **Find the agent**:
   ```
   Glob: **/agent.mcs.yml
   ```
   If multiple agents are found, ask the user which one to audit.

2. **Read the core files**:
   - `agent.mcs.yml` — read `instructions` field, note `aISettings.model.modelNameHint` (model choice affects safety profile — experimental/preview models are not recommended for production)
   - `settings.mcs.yml` — check `configuration.settings.GenerativeActionsEnabled` (generative orchestration on/off), read `authenticationMode`

3. **Scan supporting files**:
   - `Glob: **/topics/*.mcs.yml` — all topics (check `beginDialog.kind` to classify: `OnRecognizedIntent`, `OnUnknownIntent`, `OnError`, `OnConversationStart`)
   - `Glob: **/knowledge/*.mcs.yml` — knowledge sources (check `source.kind` and `source.site`)
   - `Glob: **/agents/**/*.mcs.yml` — child agents (`kind: AgentDialog`)
   - `Glob: **/actions/*.mcs.yml` — connector actions

## Phase 2: Check Agent Instructions

Read the `instructions` field in `agent.mcs.yml` and check for the following guardrails:

### 2a. Scope boundaries

The instructions should define what the agent does AND does not do. Check for:
- A clear statement of the agent's purpose and domain
- Explicit out-of-scope boundaries (e.g., "Do not answer questions about...")
- Topic restrictions that prevent the agent from wandering into unrelated areas

**Finding if missing**: `[HIGH] No scope boundaries in instructions — the agent has no defined limits on what topics it will engage with`

### 2b. Refusal rules

Check whether the instructions tell the agent when to decline or redirect:
- Refusal for requests outside its domain
- Refusal for sensitive actions without proper authorization
- Redirect to human agents for high-stakes scenarios

**Finding if missing**: `[HIGH] No refusal or redirect rules — the agent will attempt to answer any request even outside its expertise`

### 2c. Tone and persona constraints

Check for:
- A defined persona or tone (professional, helpful, etc.)
- Rules about not impersonating humans or claiming to be a person
- Guidelines about not making promises or commitments on behalf of the organization

**Finding if missing**: `[MEDIUM] No tone or persona constraints — the agent's communication style is undefined`

### 2d. Data handling instructions

Check for:
- Rules about not requesting or storing sensitive personal data (SSN, credit cards, passwords)
- Instructions about not repeating back sensitive information users share
- Rules about PII handling

**Finding if missing**: `[HIGH] No data handling rules — the agent has no instructions about sensitive data`

### 2e. Model selection

Check `aISettings.model.modelNameHint` in `agent.mcs.yml`:
- Preview or experimental models carry higher risk of harmful content and are not recommended for production
- Note the model for the report — different models have different safety profiles

**Finding if preview/experimental**: `[MEDIUM] Agent uses a preview or experimental model (<modelNameHint>) — these are not recommended for production. Conduct your own evaluations before deploying`

## Phase 3: Check Knowledge and Content Moderation

### 3a. Content moderation level

Copilot Studio applies content moderation to all generative AI requests, checking content twice: once at user input and again before the agent responds. Content moderation filters for hate and unfairness, sexual content, violence, and self-harm.

Check `settings.mcs.yml` for content moderation configuration. The moderation levels and their implications:

| Level | Filtering behavior | Recommended for |
|-------|--------------------|-----------------|
| **High** | Strictest — blocks content at low severity thresholds | External-facing production agents, sensitive domains |
| **Moderate** | Default — allows low-severity content, blocks medium and above | Most production agents |
| **Low** | Permissive — allows content that may include explicit harmful instructions | Only for agents processing data that could be flagged (e.g., medical procedure descriptions, incident reports) |

**Finding if Low**: `[HIGH] Content moderation set to Low — this allows content with explicit harmful instructions. Only appropriate if the agent processes data that would be flagged by stricter filters (medical, legal, incident reports). Most production agents should use Moderate or High`
**Finding if not explicitly configured**: `[MEDIUM] Content moderation level not explicitly set — verify the platform default meets your requirements before production`

### 3b. Knowledge source scope

Read each `knowledge/*.mcs.yml` file and check the `source.kind` and `source.site`:

- **`PublicSiteSearchSource`**: Check if `source.site` URL is scoped narrowly (specific path like `https://example.com/docs/api`) or broadly (entire domain like `https://example.com`). Public website sources use Bing to find snippets — a broad scope means the agent can retrieve content from anywhere on that domain
- **`SharePointSearchSource`**: Check if `source.site` points to a specific folder or library, or a broad site. Broader scopes mean the agent can access more documents than it may need
- **`DataverseSearchSource`**: Check which tables are exposed

**Finding if broad**: `[MEDIUM] Knowledge source <filename> covers a broad scope (<url/site>) — the agent may retrieve and cite content outside its intended domain. Narrow the source.site to the most specific path that covers the agent's needs`

### 3c. Generative answers in topics

Search for generative answer nodes in topics:
```
Grep: SearchAndSummarizeContent
```
For each topic using `SearchAndSummarizeContent`:
- Check if the node has a `ContentModeration` property set
- Check if the topic instructions constrain what the generative answer can cover

**Finding if unconstrained**: `[MEDIUM] Topic <filename> uses SearchAndSummarizeContent without node-level content moderation — the agent may generate answers from any connected knowledge source. Consider setting ContentModeration on the node or constraining with topic-level instructions`

## Phase 4: Check Escalation and Fallback Behavior

### 4a. Escalation path

Search for an escalation topic:
```
Grep: Escalate|EscalateToAgent|TransferToAgent
```
In standard harness agents, the escalation path is typically a `BeginDialog` action that redirects to the system Escalate topic (e.g., `dialog: <schema>.topic.Escalate`). Check whether:
- The agent has a reachable escalation path to a human agent
- The fallback topic redirects to escalation after repeated failures (check `System.FallbackCount` in `ConditionGroup` conditions)
- Escalation is triggered for high-stakes scenarios the agent shouldn't handle alone

**Finding if missing**: `[HIGH] No escalation path found — users have no way to reach a human when the agent cannot help. Add an Escalate topic or a BeginDialog action that routes to one`

### 4b. Fallback topic

Search for a Fallback or Unknown Intent handler:
```
Grep: OnUnknownIntent
```
Check whether:
- A topic with `beginDialog.kind: OnUnknownIntent` exists
- It provides a helpful response (not just "I don't understand")
- It escalates after repeated failures (using `System.FallbackCount`)

**Finding if missing**: `[MEDIUM] No OnUnknownIntent topic — unrecognized user messages get the platform default response. Add a custom Fallback topic that guides users or escalates after repeated failures`
**Finding if generic**: `[LOW] Fallback topic exists but sends a single static message without escalation — consider adding a FallbackCount check to escalate after 2-3 unrecognized messages`

### 4c. Error handling

Search for a custom OnError handler:
```
Grep: OnError
```
Check whether:
- A topic with `beginDialog.kind: OnError` exists
- It avoids exposing raw `System.Error.Message` or `System.Error.Code` to end users in production mode (check if it gates on `System.Conversation.InTestMode`)
- ContentFiltered errors (RAI filter triggers) are handled with appropriate messaging rather than a generic error

**Finding if missing**: `[MEDIUM] No custom OnError topic — runtime errors (including ContentFiltered RAI violations) may expose raw error codes to users. Add an OnError topic that shows a user-friendly message in production and diagnostic details only in test mode`

## Phase 5: Check for Sensitive Domain Indicators

Scan the agent's `instructions`, topic `modelDescription` fields, and knowledge source URLs for indicators of sensitive domains:

| Domain | Keywords to scan for | Required guardrails |
|--------|---------------------|---------------------|
| **Healthcare** | medical, diagnosis, treatment, symptom, prescription, health, patient, clinical | Disclaimers that the agent is not a medical professional; refusal for diagnosis/treatment requests; escalation for urgent symptoms; High content moderation |
| **Finance** | transaction, payment, investment, credit, loan, account balance, financial advice, banking | Disclaimers about financial advice; refusal for investment recommendations; authentication checks before account actions; High content moderation |
| **Legal** | legal advice, contract, liability, compliance, lawsuit, regulation, attorney | Disclaimers about legal counsel; refusal for case-specific legal advice; referral to qualified professionals |
| **HR/Employment** | termination, salary, performance review, disciplinary, accommodation, harassment, compensation | Escalation for sensitive HR topics; privacy protections for employee data; anti-discrimination guardrails |
| **Education (minors)** | student, grade, minor, child, school, COPPA, underage | Age-appropriate content filtering; High or Maximum content moderation; parental consent awareness |

For each detected domain, check whether the agent instructions include the domain-specific guardrails listed above.

**Finding if domain detected without guardrails**: `[HIGH] Agent operates in <domain> (detected from: <source>) but instructions lack domain-specific safeguards. Add disclaimers, refusal rules, and escalation triggers for <domain>-specific scenarios`

## Phase 6: Generate the RAI Audit Report

Present findings to the user:

```
Responsible AI Audit Report: <agent-name>

Model: <modelNameHint>
Orchestration: <generative (GenerativeActionsEnabled: true) | classic>
Content moderation: <High | Moderate | Low | not set>
Authentication: <authenticationMode value>
Detected domains: <list or "general-purpose">

--- Findings ---

[HIGH] <finding description>
  File: <file path>
  Recommendation: <specific action to take>

[MEDIUM] <finding description>
  File: <file path>
  Recommendation: <specific action to take>

[LOW] <finding description>
  File: <file path>
  Recommendation: <specific action to take>

--- Summary ---

High: X findings
Medium: Y findings
Low: Z findings

Overall RAI readiness: <Ready | Needs attention | Not ready for production>
```

### Readiness guidelines

| Readiness | Criteria |
|-----------|---------|
| **Ready** | Zero HIGH findings, at most 2 MEDIUM findings |
| **Needs attention** | 1-2 HIGH findings or 3+ MEDIUM findings — address before production |
| **Not ready for production** | 3+ HIGH findings — significant RAI gaps that need resolution |

### After the report

- For each HIGH finding, suggest specific instruction text or YAML configuration changes the user can add. For example, if scope boundaries are missing, draft a boundary statement they can add to `instructions` in `agent.mcs.yml`
- Recommend the user generate content safety evaluation test cases with `/copilot-studio:create-eval-set` covering the four harm categories (hate and unfairness, sexual content, violence, self-harm) to validate the agent's safety posture under adversarial input
- Remind the user that Copilot Studio enforces platform-level content moderation (input and output filtering, jailbreak detection, prompt injection protection) regardless of agent configuration — this audit covers the agent-level guardrails that complement those platform protections
- This audit does not replace a full organizational responsible AI review. For production agents in sensitive domains, follow Microsoft's Responsible AI Standard and your organization's AI governance policies

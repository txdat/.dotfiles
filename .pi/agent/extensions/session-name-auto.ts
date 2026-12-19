/**
 * Auto session name.
 *
 * Names a session once, on the first idle after its first turn, from the user's
 * own request plus what the agent read and ran during that turn.
 *
 * Skill bodies are excluded: Pi stores `/skill:name ...` expanded to
 * `<skill name="..." location="...">body</skill>` in the user message, so only
 * the skill's name and its trailing user text are used (parseSkillBlock).
 * Tool results are excluded too, since a read skill file would leak the body.
 *
 * Issue numbers found in the request or in the agent's commands prefix the name.
 *
 * Disable with PI_AUTO_SESSION_NAME=off.
 * Override the naming model with PI_AUTO_SESSION_NAME_MODEL=provider/modelId.
 */

import {
  parseSkillBlock,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const MAX_PROMPT_CHARS = 1200;
const MAX_NOTE_CHARS = 700;
const MAX_ACTIVITY_ITEMS = 20;
const MAX_ARG_CHARS = 120;
const MAX_NAME_CHARS = 60;
const MAX_ATTEMPTS = 2;
const TIMEOUT_MS = 20_000;
// Preferred models have no off thinking level (thinkingLevelMap.off is null), so they may
// still reason by default; leave room for that plus a short name.
const MAX_TOKENS = 2048;

const PREFERRED_MODELS: Array<[string, string]> = [
  ["opencode-go", "deepseek-v4.1-flash"],
  ["opencode-go", "glm-5.3-flash"],
];

const ISSUE_PATTERNS = [
  /(?<![A-Za-z0-9_])#(\d{1,6})\b/,
  /\bissues?\/(\d{1,6})\b/i,
  /\bgh\s+issue\s+(?:view|close|comment|edit)\s+(\d{1,6})\b/i,
];

const ARG_KEYS = [
  "command",
  "path",
  "file_path",
  "pattern",
  "query",
  "url",
  "description",
  "prompt",
  "glob",
];

type Block = {
  type?: string;
  text?: unknown;
  name?: unknown;
  arguments?: unknown;
};

type SessionMessage = { role?: unknown; content?: unknown };

type SessionEntry = { type?: string; message?: SessionMessage };

type Digest = {
  userText: string;
  skillName?: string;
  issue?: string;
  activity: string[];
  notes: string[];
};

function blocksOf(content: unknown): Block[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content.filter((part): part is Block => !!part && typeof part === "object");
}

function textOf(content: unknown): string {
  return blocksOf(content)
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("\n")
    .trim();
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function describeCall(block: Block): string | undefined {
  const name = typeof block.name === "string" ? block.name : "tool";
  const args =
    block.arguments && typeof block.arguments === "object"
      ? (block.arguments as Record<string, unknown>)
      : {};
  for (const key of ARG_KEYS) {
    const value = args[key];
    if (typeof value === "string" && value.trim() !== "") {
      return `${name}: ${clip(value, MAX_ARG_CHARS)}`;
    }
  }
  const entries = Object.entries(args)
    .filter(([, value]) => typeof value === "string")
    .map(([key, value]) => `${key}=${clip(value as string, MAX_ARG_CHARS)}`);
  return entries.length > 0 ? `${name}: ${entries.join(", ")}` : `${name}`;
}

/** The first user request, the skill it invoked by name, and the run's activity. */
export function collectDigest(entries: unknown[]): Digest {
  const digest: Digest = { userText: "", activity: [], notes: [] };
  let sawUser = false;

  for (const entry of entries as SessionEntry[]) {
    if (!entry || entry.type !== "message" || !entry.message) continue;
    const role = entry.message.role;

    if (role === "user") {
      // The first turn ends at the next user message.
      if (sawUser) break;
      sawUser = true;
      const raw = textOf(entry.message.content);
      const expanded = parseSkillBlock(raw);
      if (expanded) {
        digest.skillName = expanded.name;
        digest.userText = expanded.userMessage ?? "";
      } else {
        digest.userText = raw;
      }
      continue;
    }

    if (!sawUser || role !== "assistant") continue;
    for (const block of blocksOf(entry.message.content)) {
      if (block.type === "text" && typeof block.text === "string") {
        digest.notes.push(block.text);
      } else if (block.type === "toolCall") {
        const description = describeCall(block);
        if (description) digest.activity.push(description);
      }
    }
  }

  digest.userText = clip(digest.userText, MAX_PROMPT_CHARS);
  return digest;
}

export function findIssue(digest: Digest): string | undefined {
  const haystack = [digest.userText, digest.skillName ?? "", ...digest.activity].join("\n");
  for (const pattern of ISSUE_PATTERNS) {
    const match = haystack.match(pattern);
    if (match) return `#${match[1]}`;
  }
  return undefined;
}

export function buildRequest(digest: Digest): string | undefined {
  const issue = findIssue(digest);
  const notes = clip(digest.notes.join("\n"), MAX_NOTE_CHARS);
  const activity = digest.activity.slice(0, MAX_ACTIVITY_ITEMS);
  if (digest.userText.trim() === "" && activity.length === 0 && notes === "") return undefined;

  const rules = [
    "Name this coding session. Reply with the name only.",
    '3-6 words, same language as the user request, no quotes, no trailing period, no label like "Session:".',
  ];
  if (issue) rules.push(`Start the name with exactly "${issue}" and a space.`);

  const sections = [rules.join(" ")];
  if (digest.userText) sections.push(`USER REQUEST:\n${digest.userText}`);
  if (digest.skillName) sections.push(`COMMAND: /${digest.skillName}`);
  if (issue) sections.push(`ISSUE: ${issue}`);
  if (activity.length > 0)
    sections.push(`AGENT READ OR RAN:\n${activity.map((item) => `- ${item}`).join("\n")}`);
  if (notes) sections.push(`AGENT NOTES:\n${notes}`);
  return sections.join("\n\n");
}

export function cleanName(raw: string, issue: string | undefined): string | undefined {
  let name = raw.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  name = name
    .replace(/^[\s>*]+/, "")
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
    .trim()
    .replace(/^(?:session|name|title)\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?*_~`]+$/, "")
    .replace(/["'“”‘’]+$/, "")
    .trim();
  if (name.length > MAX_NAME_CHARS) name = clip(name, MAX_NAME_CHARS);
  if (name === "") return undefined;
  if (issue && name !== issue && !name.startsWith(`${issue} `)) {
    name = clip(`${issue} ${name}`, MAX_NAME_CHARS);
  }
  return name;
}

function pickModel(ctx: ExtensionContext) {
  const override = process.env.PI_AUTO_SESSION_NAME_MODEL?.trim();
  if (override) {
    const slash = override.indexOf("/");
    if (slash > 0) {
      const model = ctx.modelRegistry.find(override.slice(0, slash), override.slice(slash + 1));
      if (model && ctx.modelRegistry.hasConfiguredAuth(model)) return model;
    }
  } else if (ctx.model) {
    // Stay on the session's provider; only substitute a preferred model there.
    for (const [provider, id] of PREFERRED_MODELS) {
      if (provider !== ctx.model.provider) continue;
      const model = ctx.modelRegistry.find(provider, id);
      if (model && ctx.modelRegistry.hasConfiguredAuth(model)) return model;
    }
  }
  if (ctx.model && ctx.modelRegistry.hasConfiguredAuth(ctx.model)) return ctx.model;
  if (!override && !ctx.model) {
    for (const [provider, id] of PREFERRED_MODELS) {
      const model = ctx.modelRegistry.find(provider, id);
      if (model && ctx.modelRegistry.hasConfiguredAuth(model)) return model;
    }
  }
  return undefined;
}

async function requestName(ctx: ExtensionContext, digest: Digest): Promise<string | undefined> {
  const request = buildRequest(digest);
  if (!request) return undefined;
  const model = pickModel(ctx);
  if (!model) return undefined;

  const stream = ctx.modelRegistry.streamSimple(
    model,
    {
      messages: [
        {
          role: "user" as const,
          content: [{ type: "text" as const, text: request }],
          timestamp: Date.now(),
        },
      ],
    },
    {
      maxTokens: MAX_TOKENS,
      temperature: 0,
      // Omitting reasoning asks for no extra reasoning; "off" is not a ThinkingLevel and
      // would be clamped up to low on models without an off level.
      // A one-off naming request must not replace the session's server-side thread state.
      disableContinuation: true,
      // opencode-go routes by session: without it the request fails with 400 MissingSessionID.
      sessionId: ctx.sessionManager.getSessionId(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  const response = await stream.result();
  const raw = response.content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n");
  return cleanName(raw, findIssue(digest));
}

export default function (pi: ExtensionAPI) {
  let attempts = 0;
  let naming = false;
  let generation = 0;

  pi.on("session_start", () => {
    attempts = 0;
    naming = false;
    generation += 1;
  });

  pi.on("agent_settled", (event, ctx) => {
    if (process.env.PI_AUTO_SESSION_NAME === "off") return;
    if (!ctx.hasUI || event.aborted) return;
    if (attempts >= MAX_ATTEMPTS || naming) return;
    if (pi.getSessionName()) return;

    const digest = collectDigest(ctx.sessionManager.getBranch());
    if (!buildRequest(digest)) return;

    attempts += 1;
    naming = true;
    const currentGeneration = generation;
    void requestName(ctx, digest)
      .then((name) => {
        if (currentGeneration !== generation) return;
        if (!name || pi.getSessionName()) return;
        pi.setSessionName(name);
        ctx.ui.notify(`Session named: ${name}`, "info");
      })
      .catch(() => {
        // Naming is best effort: a failed request must not disturb the session.
      })
      .finally(() => {
        if (currentGeneration === generation) naming = false;
      });
  });
}

/**
 * Background auto-compaction.
 *
 * Pi summarizes when the context crosses `contextWindow - reserveTokens`, and the agent waits for
 * it. This starts the summary at SOFT_RATIO of that threshold while the agent keeps working, and
 * applies it as soon as it is done: between two turns of a run, or at once when the agent is idle.
 * Messages added in the meantime are kept verbatim. If the threshold comes first, Pi's compaction
 * waits for the running summary. Pi summarizes itself whenever the prepared summary is missing,
 * failed, stale, or would leave the context too large, and for `/compact <text>`.
 *
 * Pi's summary request holds only the old messages, shortened, so its model cannot tell what matters
 * to the work in progress. The agent is asked first, in a side request that is not added to the
 * conversation, and its answer becomes the focus of the summary.
 */
import type { ThinkingLevel } from "@earendil-works/pi-ai";
import {
  type CompactionResult,
  compact,
  convertToLlm,
  type ExtensionAPI,
  type ExtensionContext,
  estimateTokens,
  type FileOperations,
  findCutPoint,
  getAgentDir,
  getLatestCompactionEntry,
  type SessionBeforeCompactEvent,
  type SessionEntry,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

const SOFT_RATIO = 0.8;
const STATUS_KEY = "background-compaction";
const FOCUS_USAGE = "compaction-focus";
const MAX_FOCUS_CHARS = 4000;
const FOCUS_QUESTION =
  "The older part of this conversation is about to be summarized, and you will continue from the summary. Do not continue the task or call tools; a tool call without a real result is still running. Answer briefly, in plain text: what are you working on and what is the next step; which user requirements, corrections and decisions still apply, from the whole conversation; which skills or project rules are you following, with file paths; and which exact details (paths, names, commands, errors) must not be lost?";
const FOCUS_INTRO =
  "Below is the agent's own account of its current work and of what it still needs. Preserve the matching details from the text above, without dropping other requirements and decisions. It may mention later messages: do not add facts that are not above.";

type Preparation = SessionBeforeCompactEvent["preparation"];
type Settings = Preparation["settings"];

type Job = {
  controller: AbortController;
  leafId: string;
  firstKeptEntryId: string;
  previousCompactionId: string | undefined;
  /** Undefined when the summary failed. Never rejects. */
  result: Promise<CompactionResult | undefined>;
  /** The result, once it is there. */
  ready?: CompactionResult;
};

/** Pi does not carry file lists over from compactions an extension supplied. */
function addPreviousFiles(fileOps: FileOperations, entries: SessionEntry[]) {
  const details = getLatestCompactionEntry(entries)?.details as
    | { readFiles?: unknown; modifiedFiles?: unknown }
    | undefined;
  if (Array.isArray(details?.readFiles)) for (const f of details.readFiles) fileOps.read.add(f);
  if (Array.isArray(details?.modifiedFiles))
    for (const f of details.modifiedFiles) fileOps.edited.add(f);
}

function addFileOp(fileOps: FileOperations, tool: string, args: unknown) {
  const path = (args as { path?: unknown } | undefined)?.path;
  if (typeof path !== "string" || !path) return;
  if (tool === "read") fileOps.read.add(path);
  else if (tool === "write") fileOps.written.add(path);
  else if (tool === "edit") fileOps.edited.add(path);
}

/** Pi's prepareCompaction(), which the package does not export. */
function prepare(
  ctx: ExtensionContext,
  settings: Settings,
  tokensBefore: number,
): Preparation | undefined {
  const { entries } = ctx.sessionManager.buildSessionProjection();
  const sources = entries.map((entry) => entry.sourceEntry);
  const previousIndex = entries.findIndex(
    (entry) => entry.sourceEntry.type === "compaction" && entry.messages.length > 0,
  );
  const previous = sources[previousIndex];
  const start = previousIndex + 1;
  const cut = findCutPoint(sources, start, sources.length, settings.keepRecentTokens);
  const firstKept = sources[cut.firstKeptEntryIndex];
  if (!firstKept) return undefined;

  const messagesIn = (from: number, to: number) =>
    entries
      .slice(from, to)
      .flatMap((entry) =>
        entry.sourceEntry.type === "compaction"
          ? []
          : entry.messages.filter((message) => message.role !== "system"),
      );
  const historyEnd = cut.isSplitTurn ? cut.turnStartIndex : cut.firstKeptEntryIndex;
  const messagesToSummarize = messagesIn(start, historyEnd);
  const turnPrefixMessages = messagesIn(historyEnd, cut.firstKeptEntryIndex);
  if (messagesToSummarize.length + turnPrefixMessages.length === 0) return undefined;

  const fileOps: FileOperations = { read: new Set(), written: new Set(), edited: new Set() };
  addPreviousFiles(fileOps, ctx.sessionManager.getBranch());
  for (const message of [...messagesToSummarize, ...turnPrefixMessages]) {
    if (message.role === "assistant") {
      for (const block of message.content)
        if (block.type === "toolCall") addFileOp(fileOps, block.name, block.arguments);
    } else if (message.role === "toolResult") {
      for (const call of message.nestedCalls?.calls ?? [])
        addFileOp(fileOps, call.name, call.arguments);
    }
  }

  return {
    firstKeptEntryId: firstKept.id,
    messagesToSummarize,
    turnPrefixMessages,
    isSplitTurn: cut.isSplitTurn,
    tokensBefore,
    previousSummary: previous?.type === "compaction" ? previous.summary : undefined,
    fileOps,
    settings,
  };
}

/** Whether the summarized part of the branch is still what the job read. */
function isCurrent(job: Job, branch: SessionEntry[]): boolean {
  const leaf = branch.findIndex((entry) => entry.id === job.leafId);
  const firstKept = branch.findIndex((entry) => entry.id === job.firstKeptEntryId);
  if (leaf < 0 || firstKept < 0) return false;
  if (getLatestCompactionEntry(branch)?.id !== job.previousCompactionId) return false;
  const summarized = new Set(branch.slice(0, firstKept).map((entry) => entry.id));
  return !branch
    .slice(leaf + 1)
    .some((entry) => entry.type === "context_edit" && summarized.has(entry.targetId));
}

/** Estimated size of the messages that stay verbatim when the job's summary is applied. */
function keptTokens(job: Job, ctx: ExtensionContext): number {
  const { entries } = ctx.sessionManager.buildSessionProjection();
  const start = entries.findIndex((entry) => entry.sourceEntry.id === job.firstKeptEntryId);
  if (start < 0) return Number.POSITIVE_INFINITY;
  return entries
    .slice(start)
    .flatMap((entry) => entry.messages)
    .reduce((sum, message) => sum + estimateTokens(message), 0);
}

function loadSettings(ctx: ExtensionContext): SettingsManager {
  return SettingsManager.create(ctx.cwd, getAgentDir(), {
    projectTrusted: ctx.isProjectTrusted(),
  });
}

/** Whether applying the job is correct and leaves the context below the point that starts a job. */
function isUsable(job: Job, ctx: ExtensionContext, reserveTokens: number): boolean {
  const hard = (ctx.model?.contextWindow ?? 0) - reserveTokens;
  return isCurrent(job, ctx.sessionManager.getBranch()) && keptTokens(job, ctx) < hard * SOFT_RATIO;
}

export default function (pi: ExtensionAPI) {
  // Kept after a failure too, so each compaction cycle gets one background attempt.
  let job: Job | undefined;

  function drop() {
    job?.controller.abort();
    job = undefined;
  }

  /** Undefined when the agent gave no usable answer; the summary is then Pi's default one. */
  async function askFocus(
    ctx: ExtensionContext,
    model: NonNullable<ExtensionContext["model"]>,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const { thinkingLevel, ui } = ctx;
    try {
      // The conversation unchanged plus one message. Model, thinking level, tools and session id
      // stay the agent's own, so the provider can reuse its cached prefix.
      const reply = await ctx.modelRegistry
        .streamSimple(
          model,
          {
            messages: [
              ...convertToLlm(ctx.sessionManager.buildSessionProjection().messages),
              {
                role: "user",
                content: [{ type: "text", text: FOCUS_QUESTION }],
                timestamp: Date.now(),
              },
            ],
          },
          {
            reasoning:
              thinkingLevel === "off" ? undefined : (thinkingLevel as ThinkingLevel | undefined),
            sessionId: ctx.sessionManager.getSessionId(),
            signal,
          },
        )
        .result();
      if (signal.aborted) return undefined;
      const { provider, usage } = reply;
      pi.appendUsage({ kind: FOCUS_USAGE, provider, model: reply.model, usage });
      if (reply.stopReason === "error") throw new Error(reply.errorMessage ?? "request failed");
      const text = reply.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
        .trim();
      // Text next to a tool call is the agent continuing its task, not an answer.
      if (!text || reply.stopReason === "toolUse") throw new Error("no answer");
      return text.slice(0, MAX_FOCUS_CHARS);
    } catch (error) {
      if (signal.aborted) return undefined;
      const reason = error instanceof Error ? error.message : String(error);
      ui.notify(`Background compaction continues without a focus: ${reason}`, "info");
      return undefined;
    }
  }

  function start(ctx: ExtensionContext, manager: SettingsManager, tokens: number) {
    const { model, modelRegistry, thinkingLevel, ui } = ctx;
    const leafId = ctx.sessionManager.getLeafId();
    if (!model || !leafId) return;
    const preparation = prepare(ctx, manager.getCompactionSettings(model), tokens);
    if (!preparation) return;

    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      ui.setStatus(STATUS_KEY, "compacting in background");
      try {
        const focus = await askFocus(ctx, model, signal);
        const { usage, ...result } = await compact(
          preparation,
          model,
          undefined, // The registry resolves auth.
          undefined,
          focus && `${FOCUS_INTRO}\n\n${focus}`,
          signal,
          thinkingLevel,
          (m, context, options) => modelRegistry.streamSimple(m, context, options),
          undefined,
          manager.getRetrySettings(),
        );
        if (signal.aborted) return undefined;
        // Recorded here, not on the compaction, so a summary that is never used still counts.
        if (usage)
          pi.appendUsage({ kind: STATUS_KEY, provider: model.provider, model: model.id, usage });
        ui.setStatus(STATUS_KEY, "compaction ready");
        // Saved so that the session file shows what the agent asked to keep.
        return { ...result, details: { ...(result.details as object), focus } };
      } catch (error) {
        if (signal.aborted) return undefined;
        ui.setStatus(STATUS_KEY, undefined);
        const reason = error instanceof Error ? error.message : String(error);
        ui.notify(`Background compaction failed, Pi will compact normally: ${reason}`, "warning");
        return undefined;
      }
    };
    const started: Job = {
      controller,
      leafId,
      firstKeptEntryId: preparation.firstKeptEntryId,
      previousCompactionId: getLatestCompactionEntry(ctx.sessionManager.getBranch())?.id,
      result: run(),
    };
    job = started;
    void started.result.then((result) => {
      started.ready = result;
      applyWhenIdle(ctx);
    });
  }

  /** Runs Pi's own compaction, which takes the summary through session_before_compact. */
  function applyWhenIdle(ctx: ExtensionContext) {
    const target = job;
    // Without a UI the process exits after the run.
    if (!target?.ready || !ctx.hasUI) return;
    // Deferred so that a prompt queued by another extension starts first; compact() would abort it.
    setTimeout(() => {
      // Checked first: ctx throws after shutdown, which drops the job.
      if (job !== target || !ctx.isIdle() || !ctx.model) return;
      const { reserveTokens } = loadSettings(ctx).getCompactionSettings(ctx.model);
      if (isUsable(target, ctx, reserveTokens)) ctx.compact();
    }, 0);
  }

  // Tool results are saved by now, so neither the snapshot nor the kept messages have an unanswered
  // tool call. The summary is not awaited, because Pi waits for this handler.
  pi.on("turn_end", (event, ctx) => {
    if (!ctx.model || event.outcome !== "completed") return;
    if (job) {
      // Only between turns: Pi's recovery of a truncated final answer ignores messages older than
      // the latest compaction. After the run, agent_settled applies the summary.
      const midRun = event.message.role === "assistant" && event.message.stopReason === "toolUse";
      if (!job.ready || !midRun) return;
      const { reserveTokens } = loadSettings(ctx).getCompactionSettings(ctx.model);
      if (!isUsable(job, ctx, reserveTokens)) return;
      const { summary, details } = job.ready;
      const { firstKeptEntryId } = job;
      reset(event, ctx); // Entries added here do not fire session_compact.
      return {
        entries: [...event.entries, { type: "compaction", summary, details, firstKeptEntryId }],
      };
    }
    const tokens = ctx.getContextUsage()?.tokens;
    if (!tokens) return;
    const manager = loadSettings(ctx);
    const { enabled, reserveTokens, keepRecentTokens } = manager.getCompactionSettings(ctx.model);
    const hard = ctx.model.contextWindow - reserveTokens;
    const soft = hard * SOFT_RATIO;
    if (!enabled || soft <= keepRecentTokens || tokens < soft || tokens > hard) return;
    start(ctx, manager, tokens);
  });

  pi.on("session_before_compact", async (event, ctx) => {
    const { preparation, branchEntries, signal } = event;
    if (
      job &&
      !event.customInstructions &&
      isUsable(job, ctx, preparation.settings.reserveTokens)
    ) {
      const { firstKeptEntryId } = job;
      const cancelled = new Promise<undefined>((resolve) => {
        if (signal.aborted) resolve(undefined);
        signal.addEventListener("abort", () => resolve(undefined), { once: true });
      });
      const result = await Promise.race([job.result, cancelled]);
      if (signal.aborted) return undefined;
      if (result)
        return {
          // The job's own cut point: later messages are not in its summary.
          compaction: { ...result, firstKeptEntryId, tokensBefore: preparation.tokensBefore },
        };
    }

    // Pi summarizes. It reads this same object, so the file lists reach its summary.
    addPreviousFiles(preparation.fileOps, branchEntries);
    return undefined;
  });

  const reset = (_event: unknown, ctx: ExtensionContext) => {
    drop();
    ctx.ui.setStatus(STATUS_KEY, undefined);
  };
  pi.on("agent_settled", (_event, ctx) => applyWhenIdle(ctx));
  pi.on("session_compact", reset);
  pi.on("session_tree", reset);
  pi.on("session_shutdown", drop);
}

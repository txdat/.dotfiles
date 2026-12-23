/**
 * /btw <question>: ask about the current conversation without adding to it.
 *
 * The request is the main conversation, unchanged, plus one user message, so the provider's
 * cached prefix is reused. Model, thinking level, tools and session id must stay those of the main
 * agent: changing any of them can miss the cache. The answer is a custom entry, which pi shows
 * in the transcript and never sends to a model.
 */
import type { ThinkingLevel } from "@earendil-works/pi-ai";
import {
  convertToLlm,
  type ExtensionAPI,
  type ExtensionCommandContext,
  getMarkdownTheme,
} from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Text } from "@earendil-works/pi-tui";

const INSTRUCTION =
  "Side question from the user. Answer only this, briefly, from the conversation above. Do not call tools or continue the main task; a tool call without a real result is still running. If the conversation does not contain the answer, say so.";

type Exchange = { question: string; answer: string };

export default function (pi: ExtensionAPI) {
  const shutdown = new AbortController();
  let pending = 0;
  pi.on("session_shutdown", () => shutdown.abort());

  pi.registerEntryRenderer<Exchange>("btw", ({ data }, _options, theme) => {
    if (!data) return undefined;
    const view = new Container();
    view.addChild(new Text(theme.fg("accent", "/btw ") + theme.fg("dim", data.question), 1, 1));
    view.addChild(new Markdown(data.answer, 3, 0, getMarkdownTheme()));
    return view;
  });

  async function ask(question: string, ctx: ExtensionCommandContext) {
    const { model, thinkingLevel, ui } = ctx;
    if (!model) return ui.notify("/btw: no model selected", "error");
    ui.setStatus("btw", `/btw answering (${++pending})`);
    try {
      const text = `${INSTRUCTION}\n\n${question}`;
      const reply = await ctx.modelRegistry
        .streamSimple(
          model,
          {
            messages: [
              // Carries the system prompt and tools too. Pi fills in results for running tool calls.
              ...convertToLlm(ctx.sessionManager.buildSessionProjection().messages),
              { role: "user", content: [{ type: "text", text }], timestamp: Date.now() },
            ],
          },
          {
            reasoning:
              thinkingLevel === "off" ? undefined : (thinkingLevel as ThinkingLevel | undefined),
            sessionId: ctx.sessionManager.getSessionId(),
            signal: shutdown.signal,
          },
        )
        .result();
      if (shutdown.signal.aborted) return;
      pi.appendUsage({
        kind: "btw",
        provider: reply.provider,
        model: reply.model,
        usage: reply.usage,
      });
      const answer = reply.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
        .trim();
      if (answer) pi.appendEntry<Exchange>("btw", { question, answer });
      if (reply.stopReason === "error")
        ui.notify(`/btw: ${reply.errorMessage ?? "request failed"}`, "error");
      else if (!answer)
        ui.notify(
          "/btw: no answer; the model tried to use a tool. Ask in the main chat.",
          "warning",
        );
    } catch (error) {
      if (!shutdown.signal.aborted)
        ui.notify(`/btw: ${error instanceof Error ? error.message : error}`, "error");
    } finally {
      pending--;
      if (!shutdown.signal.aborted)
        ui.setStatus("btw", pending ? `/btw answering (${pending})` : undefined);
    }
  }

  pi.registerCommand("btw", {
    description: "Ask a side question without adding to the conversation",
    handler: async (args, ctx) => {
      const question = args.trim();
      if (!question) return ctx.ui.notify("Usage: /btw <question>", "info");
      const done = ask(question, ctx);
      // Awaiting in the TUI would hold back the next prompt while the agent is idle.
      if (ctx.mode !== "tui") await done;
    },
  });
}

/**
 * pi-oppi: the tool-result fixes from Hugging Face's oppi (github.com/huggingface/oppi), ported onto
 * Pi's own built-in tools. Unlike oppi it keeps Pi's system prompt, tool names, parameter names,
 * renderers, prompt snippets, streaming, and PI_* environment, so SYSTEM.md, skills, and dev-stack's
 * gate keep working.
 *
 *   bash   default timeout; on timeout only the foreground command stops, and background jobs
 *          (`cmd &`, nohup) keep running. Output goes to a file, so a chatty background job never
 *          blocks the call. Carriage-return progress bars collapse to their last state. Long output
 *          keeps 1/3 head + 2/3 tail on line boundaries, saves the full output, and gives `rg -n` and
 *          read-tool hints.
 *   read   an image result names its file.
 *   edit   the result shows the diff instead of a bare "Successfully replaced".
 *   write  the result gives line and byte counts.
 *   all    common argument aliases (file_path, cmd, old_string, ...). A missing required argument
 *          fails with every parameter listed.
 *
 * Environment: PI_BASH_TIMEOUT (seconds, default 300), PI_BASH_MAX_OUTPUT_CHARS (default 12000),
 * PI_BASH_OUTPUT_DIR (default <tmpdir>/pi-oppi-output).
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { constants as osConstants, tmpdir } from "node:os";
import { join } from "node:path";
import {
  type BashOperations,
  createBashToolDefinition,
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ExtensionAPI,
  getShellConfig,
  SHELL_COMMAND_ENV_VAR,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const num = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const DEFAULT_TIMEOUT_S = num("PI_BASH_TIMEOUT", 300);
const MAX_TIMEOUT_S = 24 * 3600;
const MAX_OUTPUT_CHARS = num("PI_BASH_MAX_OUTPUT_CHARS", 12_000);
const OUTPUT_DIR = process.env.PI_BASH_OUTPUT_DIR || join(tmpdir(), "pi-oppi-output");
const KILL_GRACE_MS = 2_000;
const STREAM_POLL_MS = 100;
const EDIT_SNIPPET_CHARS = 3_000;

// ---------------------------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------------------------

type Args = Record<string, unknown>;
const isObject = (v: unknown): v is Args => !!v && typeof v === "object" && !Array.isArray(v);

/** Rename alias keys to their canonical name; an explicit canonical key wins. */
function alias(args: unknown, map: Record<string, string>): unknown {
  if (!isObject(args)) return args;
  const out: Args = { ...args };
  for (const [from, to] of Object.entries(map)) {
    if (!(from in out)) continue;
    if (!(to in out)) out[to] = out[from];
    delete out[from];
  }
  return out;
}

/** A missing required argument fails here, listing every parameter, instead of naming only the missing one. */
function requireArgs(
  tool: string,
  args: unknown,
  params: Record<string, string>,
  required: string[],
): unknown {
  if (!isObject(args)) return args;
  const missing = required.filter((name) => args[name] === undefined);
  if (missing.length === 0) return args;
  const unknown = Object.keys(args).filter((k) => !(k in params));
  const expected = Object.entries(params)
    .map(
      ([name, type]) => `${name} (${type}, ${required.includes(name) ? "required" : "optional"})`,
    )
    .join(", ");
  throw new Error(
    `${tool}: missing required argument ${missing.map((m) => `"${m}"`).join(", ")}.` +
      (unknown.length ? ` Unknown argument ${unknown.map((u) => `"${u}"`).join(", ")}.` : "") +
      ` ${tool} takes: ${expected}.`,
  );
}

const PATH_ALIASES = {
  file_path: "path",
  filePath: "path",
  filename: "path",
  file: "path",
  absolute_path: "path",
};
const EDIT_TEXT_ALIASES = {
  old_string: "oldText",
  new_string: "newText",
  old_str: "oldText",
  new_str: "newText",
  old_text: "oldText",
  new_text: "newText",
};

// ---------------------------------------------------------------------------------------------
// Output shaping
// ---------------------------------------------------------------------------------------------

/** Keep what a terminal shows: the text after the last carriage return on each line. */
export function collapseCarriageReturns(text: string): string {
  if (!text.includes("\r")) return text;
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i] !== "") return parts[i];
      return "";
    })
    .join("\n");
}

const countLines = (text: string) =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** Cut `text` to about `limit` chars: 1/3 head, 2/3 tail, on line boundaries, with a marker naming `fullPath`. */
export function truncateMiddle(text: string, limit: number, fullPath?: string): string {
  if (text.length <= limit) return text;
  const headBudget = Math.floor(limit / 3);
  const tailBudget = limit - headBudget;
  let headEnd = text.lastIndexOf("\n", headBudget);
  headEnd = headEnd < headBudget / 2 ? headBudget : headEnd + 1; // one very long line: cut inside it
  const tailFrom = text.length - tailBudget;
  let tailStart = text.indexOf("\n", tailFrom);
  tailStart = tailStart === -1 || tailStart - tailFrom > tailBudget / 2 ? tailFrom : tailStart + 1;
  const head = text.slice(0, headEnd);
  const tail = text.slice(tailStart);
  const totalLines = countLines(text);
  const firstOmitted = countLines(head) + 1;
  const lastOmitted = Math.max(firstOmitted, totalLines - countLines(tail));
  const where = fullPath
    ? ` Full output (${totalLines} lines): ${fullPath}. Search it with rg -n PATTERN ${fullPath}, or read a line range with the read tool (offset, limit).`
    : "";
  const marker = `${head.endsWith("\n") ? "" : "\n"}[... ${tailStart - headEnd} chars omitted (lines ${firstOmitted}-${lastOmitted} of ${totalLines}).${where} ...]\n`;
  return head + marker + tail;
}

function formatSeconds(s: number): string {
  return s < 60
    ? `${s.toFixed(1)}s`
    : `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, "0")}s`;
}

// ---------------------------------------------------------------------------------------------
// Processes
// ---------------------------------------------------------------------------------------------

/** Pids in process group `pgid`, from /proc (Linux only; elsewhere empty). */
function groupMembers(pgid: number): number[] {
  const pids: number[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync("/proc");
  } catch {
    return pids;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" "); // state ppid pgrp ...
      if (Number(fields[2]) === pgid) pids.push(Number(entry));
    } catch {}
  }
  return pids;
}

const kill = (pid: number, sig: NodeJS.Signals) => {
  try {
    process.kill(pid, sig);
  } catch {}
};

/**
 * SIGINT the foreground group, wait for it to drain, then SIGKILL what is left. The shell runs with
 * job control (`set -m`), so background jobs are in their own process groups and stay untouched; a
 * foreground command that ignored SIGINT stays in this group and is killed even after the shell exits.
 */
async function stopForeground(pgid: number, exited: () => boolean): Promise<void> {
  kill(-pgid, "SIGINT");
  const deadline = Date.now() + KILL_GRACE_MS;
  while (Date.now() < deadline && (!exited() || groupMembers(pgid).length > 0))
    await new Promise((r) => setTimeout(r, 50));
  kill(-pgid, "SIGKILL");
}

// Commands still running when Pi exits lose their foreground, as with Pi's own bash tool.
const running = new Set<number>();
process.once("exit", () => {
  for (const pgid of running) kill(-pgid, "SIGKILL");
});

interface Run {
  file?: string;
  bytes: number; // bytes the command wrote before its shell exited
  timedOut: boolean;
  seconds: number;
}

/** Read `file` from `offset` up to its current size. */
function readFrom(fd: number, offset: number, end: number): Buffer {
  const buffer = Buffer.alloc(Math.max(0, end - offset));
  let done = 0;
  while (done < buffer.length) {
    const n = readSync(fd, buffer, done, buffer.length - done, offset + done);
    if (n <= 0) break;
    done += n;
  }
  return buffer.subarray(0, done);
}

/** Create the output directory or verify the existing one is ours and private. */
function ensureOutputDir(): void {
  mkdirSync(OUTPUT_DIR, { recursive: true, mode: 0o700 });
  const info = lstatSync(OUTPUT_DIR);
  if (!info.isDirectory()) throw new Error(`Output directory is not a directory: ${OUTPUT_DIR}`);
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  if (uid === undefined) return;
  if (info.uid !== uid) throw new Error(`Output directory is owned by another user: ${OUTPUT_DIR}`);
  if ((info.mode & 0o077) !== 0) chmodSync(OUTPUT_DIR, 0o700);
}

/**
 * Pi's local shell backend, but stdout and stderr go to a file instead of pipes, so a background job
 * holding them can write forever without blocking the call or dying of SIGPIPE. Pi's tool streams the
 * file through `onData`, keeping its live TUI output.
 */
function fileOperations(run: Run, shellPath?: string): BashOperations {
  return {
    exec: async (command, cwd, { onData, signal, timeout, env }) => {
      if (signal?.aborted) throw new Error("aborted");
      if (!existsSync(cwd))
        throw new Error(`Working directory does not exist: ${cwd}\nCannot execute bash commands.`);
      const shell = getShellConfig(shellPath);
      const transport = shell.commandTransport ?? "argv";
      // Job control without a terminal puts each background job in its own process group.
      const managed = `set -m; ${command}`;
      ensureOutputDir();
      const file = join(OUTPUT_DIR, `run-${randomBytes(8).toString("hex")}.log`);
      run.file = file;
      const writeFd = openSync(file, "wx", 0o600);
      let readFd: number;
      try {
        readFd = openSync(file, "r");
      } catch (e) {
        closeSync(writeFd);
        throw e;
      }
      const started = performance.now();
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(shell.shell, transport === "argv" ? [...shell.args, managed] : shell.args, {
          cwd,
          detached: true,
          env: transport === "env" ? { ...env, [SHELL_COMMAND_ENV_VAR]: managed } : env,
          stdio: [transport === "stdin" ? "pipe" : "ignore", writeFd, writeFd],
        });
      } catch (e) {
        closeSync(writeFd);
        closeSync(readFd);
        throw e;
      }
      closeSync(writeFd);
      if (transport === "stdin") {
        child.stdin?.on("error", () => {});
        child.stdin?.end(managed);
      }
      const pgid = child.pid as number;
      if (pgid) running.add(pgid);
      let offset = 0;
      const pump = (end = fstatSync(readFd).size) => {
        const chunk = readFrom(readFd, offset, end);
        offset += chunk.length;
        if (chunk.length) onData(chunk);
      };
      let exited = false;
      let aborted = false;
      const poll = setInterval(pump, STREAM_POLL_MS);
      const timer = setTimeout(
        () => {
          run.timedOut = true;
          void stopForeground(pgid, () => exited);
        },
        (timeout ?? DEFAULT_TIMEOUT_S) * 1000,
      );
      const onAbort = () => {
        aborted = true;
        kill(-pgid, "SIGKILL");
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        const { code, sig } = await new Promise<{
          code: number | null;
          sig: NodeJS.Signals | null;
        }>((resolve, reject) => {
          child.once("error", reject);
          child.once("exit", (c, s) => {
            exited = true;
            resolve({ code: c, sig: s });
          });
        });
        // Only what was written up to now: background jobs may keep appending.
        run.bytes = fstatSync(readFd).size;
        pump(run.bytes);
        run.seconds = (performance.now() - started) / 1000;
        if (aborted) throw new Error("aborted");
        return {
          exitCode: code ?? (sig ? 128 + (osConstants.signals[sig] ?? 0) : 1),
        };
      } finally {
        clearInterval(poll);
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        running.delete(pgid);
        closeSync(readFd);
      }
    },
  };
}

const unlink = (path: string | undefined) => {
  if (!path) return;
  try {
    unlinkSync(path);
  } catch {}
};

// ---------------------------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------------------------

function bashTool(
  cwd: string,
  getShellSettings: () => { shellPath?: string; commandPrefix?: string },
) {
  const base = createBashToolDefinition(cwd);
  return {
    ...base,
    promptSnippet: "Run bash commands (rg, fd, git, builds, tests)",
    description: `Run a bash command in a fresh shell in the working directory and return its combined stdout and stderr. Stopped after ${DEFAULT_TIMEOUT_S}s unless timeout is set; background jobs (nohup CMD > /tmp/NAME.log 2>&1 &) keep running. Output over ${MAX_OUTPUT_CHARS} chars keeps the start and end, and the full output is saved to a file.`,
    parameters: Type.Object({
      command: Type.String({ description: "Bash command to run" }),
      timeout: Type.Optional(
        Type.Number({
          description: `Seconds before the command is stopped (default ${DEFAULT_TIMEOUT_S})`,
        }),
      ),
    }),
    prepareArguments: (args: unknown) => {
      const out = alias(args, {
        cmd: "command",
        script: "command",
        timeout_seconds: "timeout",
        timeoutSeconds: "timeout",
        timeout_sec: "timeout",
      });
      if (isObject(out) && typeof out.timeout === "string" && /^\d+(\.\d+)?$/.test(out.timeout))
        out.timeout = Number(out.timeout);
      return requireArgs("bash", out, { command: "string", timeout: "seconds" }, ["command"]);
    },
    async execute(
      id: string,
      params: { command: string; timeout?: number },
      signal: any,
      onUpdate: any,
      ctx: any,
    ) {
      const requested = params.timeout;
      if (requested !== undefined && (!Number.isFinite(requested) || requested <= 0)) {
        throw new Error(
          `Invalid timeout ${requested}: give a positive number of seconds (default ${DEFAULT_TIMEOUT_S}, max ${MAX_TIMEOUT_S}).`,
        );
      }
      const timeoutS = Math.min(requested ?? DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S);
      const run: Run = { bytes: 0, timedOut: false, seconds: 0 };
      const shellSettings = getShellSettings();
      const tool = createBashToolDefinition(cwd, {
        operations: fileOperations(run, shellSettings.shellPath),
        commandPrefix: shellSettings.commandPrefix,
        shellPath: shellSettings.shellPath,
      });
      let result: any;
      try {
        result = await tool.execute(
          id,
          { command: params.command, timeout: timeoutS },
          signal,
          onUpdate,
          ctx,
        );
      } catch (e) {
        unlink(run.file);
        throw e;
      }
      // Pi's own copy of long output; ours below replaces it.
      unlink(result.details?.fullOutputPath);

      let raw: Buffer = Buffer.alloc(0);
      if (run.file) {
        const fd = openSync(run.file, "r");
        try {
          raw = readFrom(fd, 0, run.bytes);
        } finally {
          closeSync(fd);
        }
      }
      unlink(run.file);
      let output = collapseCarriageReturns(raw.toString("utf8"));
      let fullPath: string | undefined;
      if (output.length > MAX_OUTPUT_CHARS && run.file) {
        fullPath = run.file.replace(/\.log$/, ".full.log");
        writeFileSync(fullPath, raw, { mode: 0o600, flag: "wx" });
      }
      output = truncateMiddle(output, MAX_OUTPUT_CHARS, fullPath);

      const exitCode: number = result.structuredContent?.exit_code ?? (result.isError ? 1 : 0);
      const notes: string[] = [];
      if (run.timedOut)
        notes.push(
          `[timed out after ${formatSeconds(timeoutS)}: the foreground command was stopped; background jobs it started keep running. If it needs longer, run it again with a larger timeout (seconds), or in the background (nohup CMD > /tmp/NAME.log 2>&1 &) and check the log.]`,
        );
      else if (exitCode !== 0) notes.push(`[exit code ${exitCode}]`);
      if (!run.timedOut && run.seconds >= 30) notes.push(`[took ${formatSeconds(run.seconds)}]`);
      const body = output.trim() === "" ? "(no output)" : output.replace(/\n+$/, "");
      const text = notes.length ? `${body}\n${notes.join(" ")}` : body;
      const structuredContent = result.structuredContent && {
        ...result.structuredContent,
        ...(fullPath ? { full_output_path: fullPath } : {}),
        timed_out: run.timedOut,
      };
      return {
        content: [{ type: "text" as const, text }],
        details: fullPath ? { fullOutputPath: fullPath } : undefined,
        structuredContent,
        isError: run.timedOut || exitCode !== 0,
      };
    },
  };
}

function readTool(cwd: string) {
  const base = createReadToolDefinition(cwd);
  return {
    ...base,
    prepareArguments: (args: unknown) => {
      const out = alias(args, {
        ...PATH_ALIASES,
        start_line: "offset",
        line: "offset",
        lines: "limit",
        max_lines: "limit",
      });
      const prepared = base.prepareArguments ? base.prepareArguments(out as any) : out;
      return requireArgs(
        "read",
        prepared,
        {
          path: "string",
          offset: "first line, 1-based",
          limit: "number of lines",
        },
        ["path"],
      );
    },
    async execute(id: string, params: any, signal: any, onUpdate: any, ctx: any) {
      const result: any = await base.execute(id, params, signal, onUpdate, ctx);
      const content = result.content.map((block: any) =>
        block.type === "text" && block.text.startsWith("Read image file [")
          ? {
              ...block,
              text: block.text.replace(/^Read image file \[/, `Image ${params.path} [`),
            }
          : block,
      );
      return { ...result, content };
    },
  };
}

function editTool(cwd: string) {
  const base = createEditToolDefinition(cwd);
  return {
    ...base,
    prepareArguments: (args: unknown) => {
      const out = alias(alias(args, PATH_ALIASES), EDIT_TEXT_ALIASES);
      if (isObject(out) && Array.isArray(out.edits))
        out.edits = out.edits.map((e) => alias(e, EDIT_TEXT_ALIASES));
      const prepared = base.prepareArguments ? base.prepareArguments(out as any) : out;
      return requireArgs(
        "edit",
        prepared,
        { path: "string", edits: "list of {oldText, newText}" },
        ["path", "edits"],
      );
    },
    async execute(id: string, params: any, signal: any, onUpdate: any, ctx: any) {
      const result: any = await base.execute(id, params, signal, onUpdate, ctx);
      const diff: string = result.details?.diff ?? "";
      if (!diff) return result;
      const snippet =
        diff.length > EDIT_SNIPPET_CHARS
          ? `${diff.slice(0, EDIT_SNIPPET_CHARS)}\n[... diff cut; read the file to see the rest]`
          : diff;
      const n = params.edits?.length ?? 1;
      return {
        ...result,
        content: [
          {
            type: "text",
            text: `Edited ${params.path} (${n} replacement${n === 1 ? "" : "s"}). Changed lines (- old, + new):\n${snippet}`,
          },
        ],
      };
    },
  };
}

function writeTool(cwd: string) {
  const base = createWriteToolDefinition(cwd);
  return {
    ...base,
    prepareArguments: (args: unknown) => {
      const out = alias(args, {
        ...PATH_ALIASES,
        contents: "content",
        text: "content",
      });
      const prepared = base.prepareArguments ? base.prepareArguments(out as any) : out;
      return requireArgs("write", prepared, { path: "string", content: "string" }, [
        "path",
        "content",
      ]);
    },
    async execute(id: string, params: any, signal: any, onUpdate: any, ctx: any) {
      const result: any = await base.execute(id, params, signal, onUpdate, ctx);
      if (result.isError) return result;
      const content: string = params.content ?? "";
      const lines = countLines(content);
      return {
        ...result,
        content: [
          {
            type: "text",
            text: `Wrote ${params.path} (${lines} line${lines === 1 ? "" : "s"}, ${Buffer.byteLength(content)} bytes).`,
          },
        ],
      };
    },
  };
}

export default function piOppi(pi: ExtensionAPI) {
  const cwd = process.cwd();
  const getShellSettings = () => {
    const settings = pi.getSettings();
    return {
      shellPath: settings.shellPath,
      commandPrefix: settings.shellCommandPrefix,
    };
  };
  pi.registerTool(bashTool(cwd, getShellSettings) as any);
  pi.registerTool(readTool(cwd) as any);
  pi.registerTool(editTool(cwd) as any);
  pi.registerTool(writeTool(cwd) as any);
}

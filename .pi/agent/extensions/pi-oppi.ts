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
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { constants as osConstants, tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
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
const IO_CHUNK_BYTES = 256 * 1024;
const STREAM_THRESHOLD_BYTES = 512 * 1024;
const OUTPUT_TTL_MS = 24 * 3600 * 1000;
const OUTPUT_PRUNE_INTERVAL_MS = 10 * 60 * 1000;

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
  const normalized = text.replace(/\r\n/g, "\n");
  if (!normalized.includes("\r")) return normalized;
  const lines = normalized.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes("\r")) continue;
    let end = line.length;
    while (end > 0 && line.charCodeAt(end - 1) === 13) end--;
    if (end === 0) {
      lines[i] = "";
      continue;
    }
    const lastCr = line.lastIndexOf("\r", end - 1);
    lines[i] = lastCr === -1 ? line.slice(0, end) : line.slice(lastCr + 1, end);
  }
  return lines.join("\n");
}

/** Number of newlines in `text[start, end)`; line numbers are 1-based. */
function countNewlines(text: string, end = text.length, start = 0): number {
  let count = 0;
  for (let i = text.indexOf("\n", start); i !== -1 && i < end; i = text.indexOf("\n", i + 1))
    count++;
  return count;
}

const countLines = (text: string) =>
  text === "" ? 0 : countNewlines(text) + (text.endsWith("\n") ? 0 : 1);

function formatTruncated(
  head: string,
  tail: string,
  omittedChars: number,
  firstOmitted: number,
  lastOmitted: number,
  totalLines: number,
  fullPath?: string,
): string {
  const where = fullPath
    ? ` Full output (${totalLines} lines): ${fullPath}. Search it with rg -n PATTERN ${fullPath}, or read a line range with the read tool (offset, limit).`
    : "";
  const marker = `${head.endsWith("\n") ? "" : "\n"}[... ${omittedChars} chars omitted (lines ${firstOmitted}-${lastOmitted} of ${totalLines}).${where} ...]\n`;
  return head + marker + tail;
}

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
  const headNewlines = countNewlines(text, headEnd, 0);
  const midEnd = Math.max(headEnd, tailStart - 1);
  const midNewlines = countNewlines(text, midEnd, headEnd);
  const tailNewlines = countNewlines(text, text.length, midEnd);
  const totalLines = headNewlines + midNewlines + tailNewlines + (text.endsWith("\n") ? 0 : 1);
  const firstOmitted = Math.min(totalLines, headNewlines + 1);
  const lastOmitted = Math.max(
    firstOmitted,
    Math.min(totalLines, headNewlines + midNewlines + 1),
  );
  return formatTruncated(
    head,
    tail,
    tailStart - headEnd,
    firstOmitted,
    lastOmitted,
    totalLines,
    fullPath,
  );
}

interface ShapedOutput {
  exceeded: boolean;
  /** Full collapsed text when `!exceeded`, or a builder taking `fullPath` when `exceeded`. */
  render: (fullPath?: string) => string;
}

/**
 * Stream-read `bytes` from `file`, collapsing `\r` progress bars and keeping only what
 * `truncateMiddle(..., limit)` needs so huge outputs stay O(limit) in memory.
 */
function readShapedOutput(file: string, totalBytes: number, limit: number): ShapedOutput {
  const fd = openSync(file, "r");
  try {
    if (totalBytes <= STREAM_THRESHOLD_BYTES) {
      const text = collapseCarriageReturns(readFrom(fd, 0, totalBytes).toString("utf8"));
      if (text.length <= limit) return { exceeded: false, render: () => text };
      return { exceeded: true, render: (fullPath) => truncateMiddle(text, limit, fullPath) };
    }

    const headBudget = Math.floor(limit / 3);
    const tailBudget = limit - headBudget;
    const keepTail = tailBudget + 1; // +1 so `tailStart - 1` stays inside `tailBuf`
    const trimTailAt = Math.max(keepTail * 2, 64 * 1024);

    let headBuf = "";
    let tailBuf = "";
    let droppedNewlines = 0;
    let totalChars = 0;
    let totalNewlines = 0;
    let endsWithNewline = false;

    const emit = (piece: string, hasNewline: boolean) => {
      const full = hasNewline ? `${piece}\n` : piece;
      if (full.length === 0) return;
      totalChars += full.length;
      if (hasNewline) totalNewlines++;
      endsWithNewline = hasNewline;
      if (headBuf.length <= limit) {
        headBuf += full.slice(0, limit + 1 - headBuf.length);
      }
      tailBuf += full;
      if (tailBuf.length > trimTailAt) {
        const drop = tailBuf.length - keepTail;
        droppedNewlines += countNewlines(tailBuf, drop, 0);
        tailBuf = tailBuf.slice(drop);
      }
    };

    let curLine = "";
    let pendingCr = false;
    const appendSegment = (seg: string) => {
      if (pendingCr) {
        pendingCr = false;
        seg = `\r${seg}`;
      }
      const firstCr = seg.indexOf("\r");
      if (firstCr === -1) {
        curLine += seg;
        return;
      }
      let end = seg.length;
      while (end > firstCr && seg.charCodeAt(end - 1) === 13) end--;
      if (end === firstCr) {
        // Only trailing CRs after `firstCr`: keep `curLine` + text before `firstCr`.
        if (firstCr > 0) curLine += seg.slice(0, firstCr);
        return;
      }
      const lastCr = seg.lastIndexOf("\r", end - 1);
      curLine = seg.slice(lastCr + 1, end);
    };

    const feedChunk = (chunk: string) => {
      if (chunk.length === 0) return;
      let start = 0;
      if (pendingCr && chunk.charCodeAt(0) === 10) {
        // Previous chunk ended with `\r` and this starts with `\n` -> CRLF.
        pendingCr = false;
        emit(curLine, true);
        curLine = "";
        start = 1;
      }
      let slice = start === 0 ? chunk : chunk.slice(start);
      if (slice.length === 0) return;
      if (slice.charCodeAt(slice.length - 1) === 13) {
        slice = slice.slice(0, -1);
        const normalized = slice.includes("\r\n") ? slice.replace(/\r\n/g, "\n") : slice;
        let pos = 0;
        for (
          let nl = normalized.indexOf("\n", pos);
          nl !== -1;
          pos = nl + 1, nl = normalized.indexOf("\n", pos)
        ) {
          appendSegment(normalized.slice(pos, nl));
          emit(curLine, true);
          curLine = "";
        }
        appendSegment(normalized.slice(pos));
        pendingCr = true;
        return;
      }
      const normalized = slice.includes("\r\n") ? slice.replace(/\r\n/g, "\n") : slice;
      let pos = 0;
      for (
        let nl = normalized.indexOf("\n", pos);
        nl !== -1;
        pos = nl + 1, nl = normalized.indexOf("\n", pos)
      ) {
        appendSegment(normalized.slice(pos, nl));
        emit(curLine, true);
        curLine = "";
      }
      appendSegment(normalized.slice(pos));
    };

    const decoder = new StringDecoder("utf8");
    const buf = Buffer.allocUnsafe(IO_CHUNK_BYTES);
    let offset = 0;
    while (offset < totalBytes) {
      const n = readSync(fd, buf, 0, Math.min(buf.length, totalBytes - offset), offset);
      if (n <= 0) break;
      offset += n;
      feedChunk(decoder.write(buf.subarray(0, n)));
    }
    feedChunk(decoder.end());
    pendingCr = false;
    if (curLine.length > 0) emit(curLine, false);

    if (totalChars <= limit) {
      return { exceeded: false, render: () => headBuf };
    }

    let headEnd = headBuf.lastIndexOf("\n", headBudget);
    headEnd = headEnd < headBudget / 2 ? headBudget : headEnd + 1;
    const head = headBuf.slice(0, headEnd);
    const tailBufOffset = totalChars - tailBuf.length;
    const tailFrom = totalChars - tailBudget;
    const relTailFrom = tailFrom - tailBufOffset;
    let relTailStart = tailBuf.indexOf("\n", relTailFrom);
    relTailStart =
      relTailStart === -1 || relTailStart - relTailFrom > tailBudget / 2
        ? relTailFrom
        : relTailStart + 1;
    const tailStart = tailBufOffset + relTailStart;
    const tail = tailBuf.slice(relTailStart);
    const totalLines = totalChars === 0 ? 0 : totalNewlines + (endsWithNewline ? 0 : 1);
    const headNewlines = countNewlines(headBuf, headEnd, 0);
    const firstOmitted = Math.min(totalLines, headNewlines + 1);
    const newlinesBeforeTail =
      droppedNewlines + countNewlines(tailBuf, Math.max(0, relTailStart - 1), 0);
    const lastOmitted = Math.max(firstOmitted, Math.min(totalLines, newlinesBeforeTail + 1));
    return {
      exceeded: true,
      render: (fullPath) =>
        formatTruncated(
          head,
          tail,
          tailStart - headEnd,
          firstOmitted,
          lastOmitted,
          totalLines,
          fullPath,
        ),
    };
  } finally {
    closeSync(fd);
  }
}

function formatSeconds(s: number): string {
  return s < 60
    ? `${s.toFixed(1)}s`
    : `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, "0")}s`;
}

// ---------------------------------------------------------------------------------------------
// Processes
// ---------------------------------------------------------------------------------------------

/** Processes from /proc (Linux only; empty elsewhere). */
interface ProcStat {
  pid: number;
  ppid: number;
  pgrp: number;
  session: number;
  zombie: boolean;
}

const HAS_PROC = existsSync("/proc");

function parseProcStat(pid: number, stat: string): ProcStat | undefined {
  const rparen = stat.lastIndexOf(")");
  if (rparen === -1) return undefined;
  const fields = stat.slice(rparen + 2).split(" ", 4); // state ppid pgrp session
  if (fields.length < 4) return undefined;
  return {
    pid,
    ppid: Number(fields[1]),
    pgrp: Number(fields[2]),
    session: Number(fields[3]),
    zombie: fields[0] === "Z" || fields[0] === "X",
  };
}

function readProcStat(pid: number): ProcStat | undefined {
  try {
    return parseProcStat(pid, readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return undefined;
  }
}

function procStats(): Map<number, ProcStat> {
  const procs = new Map<number, ProcStat>();
  let entries: string[] = [];
  try {
    entries = readdirSync("/proc");
  } catch {
    return procs;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    const proc = readProcStat(pid);
    if (proc) procs.set(pid, proc);
  }
  return procs;
}

const kill = (pid: number, sig: NodeJS.Signals) => {
  try {
    process.kill(pid, sig);
  } catch {}
};

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

/** Whether `command` contains an unquoted `&` that starts a background job (not `&&`, `>&`, `&>`). */
function hasBackgroundOperator(command: string): boolean {
  let quote: '"' | "'" | "`" | undefined;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === "'") quote = undefined;
      continue;
    }
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch !== "&") continue;
    const next = command[i + 1];
    if (next === "&") {
      i++;
      continue;
    }
    if (next === ">") {
      i++;
      if (command[i + 1] === ">") i++;
      continue;
    }
    const prev = command[i - 1];
    if (prev === ">" || prev === "<" || prev === "|") continue;
    return true;
  }
  return false;
}

interface BgRecord {
  pid: number;
  recorder: number; // pid of the shell instance whose DEBUG trap recorded it (0 if unknown)
}

/** Background job pids recorded by the shell's DEBUG trap for this run. */
function readBgRecords(file: string | undefined): BgRecord[] {
  const records: BgRecord[] = [];
  if (!file) return records;
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const [pidText, recorderText] = line.trim().split(/\s+/);
      const pid = Number(pidText);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      const recorder = Number(recorderText);
      records.push({ pid, recorder: Number.isInteger(recorder) && recorder > 0 ? recorder : 0 });
    }
  } catch {}
  return records;
}

interface BgProtection {
  pids: Set<number>;
  groups: Set<number>;
}

/**
 * Background jobs that must survive a timeout, captured from a snapshot taken while the shell is
 * still alive. A pid recorded from a subshell counts only when its parent is the shell itself; a
 * pid started inside a foreground subshell or command substitution is foreground work.
 */
function bgProtection(
  session: number,
  procs: Map<number, ProcStat>,
  records: BgRecord[],
): BgProtection {
  const pids = new Set<number>();
  const groups = new Set<number>();
  for (const { pid, recorder } of records) {
    if (pid === session) continue;
    const proc = procs.get(pid);
    const recordedByShell = recorder === session;
    if (proc) {
      if (!recordedByShell && proc.ppid !== session) continue;
      pids.add(pid);
      if (proc.pgrp !== session) groups.add(proc.pgrp);
    } else if (recordedByShell) {
      // The leader exited; its process group can still have members. Job control uses the pid as group id.
      groups.add(pid);
    }
  }
  return { pids, groups };
}

interface ForegroundTargets {
  groups: number[];
  singles: number[];
}

/**
 * The foreground work of a run: every process in the shell's session except the trees of background
 * jobs in `protection`. Background jobs own process groups (`set -m`), so a group containing both
 * protected and unprotected processes (job control turned off inside the command) is split into
 * individual pids.
 */
function foregroundTargets(
  session: number,
  procs: Map<number, ProcStat>,
  protection: BgProtection,
): ForegroundTargets {
  if (protection.pids.size === 0 && protection.groups.size === 0) {
    const groups = new Set<number>();
    for (const proc of procs.values()) {
      if (proc.session !== session || proc.zombie) continue;
      groups.add(proc.pgrp);
    }
    return { groups: [...groups], singles: [] };
  }
  const children = new Map<number, number[]>();
  for (const proc of procs.values()) {
    const list = children.get(proc.ppid);
    if (list) list.push(proc.pid);
    else children.set(proc.ppid, [proc.pid]);
  }
  const protectedPids = new Set<number>();
  const queue: number[] = [];
  const protect = (pid: number) => {
    if (protectedPids.has(pid) || pid === session) return;
    protectedPids.add(pid);
    queue.push(pid);
  };
  for (const pid of protection.pids) protect(pid);
  for (const proc of procs.values()) {
    if (proc.pgrp !== session && protection.groups.has(proc.pgrp)) protect(proc.pid);
  }
  while (queue.length > 0) {
    const pid = queue.pop() as number;
    for (const child of children.get(pid) ?? []) protect(child);
  }
  const mixedGroups = new Set<number>();
  for (const pid of protectedPids) {
    const proc = procs.get(pid);
    if (proc) mixedGroups.add(proc.pgrp);
  }
  const groups = new Set<number>();
  const singles = new Set<number>();
  for (const proc of procs.values()) {
    if (proc.session !== session || proc.zombie || protectedPids.has(proc.pid)) continue;
    if (mixedGroups.has(proc.pgrp)) singles.add(proc.pid);
    else groups.add(proc.pgrp);
  }
  return { groups: [...groups], singles: [...singles] };
}

function signalForeground(
  session: number,
  protection: BgProtection,
  signal: NodeJS.Signals,
  procs?: Map<number, ProcStat>,
): void {
  if (!HAS_PROC) {
    kill(-session, signal);
    return;
  }
  const { groups, singles } = foregroundTargets(session, procs ?? procStats(), protection);
  for (const group of groups) kill(-group, signal);
  for (const pid of singles) kill(pid, signal);
}

function foregroundRemains(session: number, protection: BgProtection): boolean {
  if (!HAS_PROC) return false;
  const { groups, singles } = foregroundTargets(session, procStats(), protection);
  return groups.length > 0 || singles.length > 0;
}

/**
 * SIGINT the foreground work, wait for it to drain, then SIGKILL what is left. The shell runs with
 * job control (`set -m`), which puts each job—including the foreground one—in its own process group,
 * so the target is found through /proc by session, minus the background jobs a DEBUG trap recorded.
 */
async function stopForeground(
  session: number,
  exited: () => boolean,
  bgFile: string | undefined,
): Promise<void> {
  const procs = HAS_PROC ? procStats() : new Map<number, ProcStat>();
  const protection = bgProtection(session, procs, readBgRecords(bgFile));
  signalForeground(session, protection, "SIGINT", procs);
  const deadline = Date.now() + KILL_GRACE_MS;
  let drained = false;
  while (Date.now() < deadline) {
    if (exited() && !foregroundRemains(session, protection)) {
      drained = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  if (!drained || !HAS_PROC) signalForeground(session, protection, "SIGKILL");
}

// Commands still running when Pi exits lose their foreground, as with Pi's own bash tool.
const running = new Map<number, string | undefined>();
process.once("exit", () => {
  if (running.size === 0) return;
  const procs = HAS_PROC ? procStats() : new Map<number, ProcStat>();
  for (const [session, bgFile] of running) {
    const protection = bgProtection(session, procs, readBgRecords(bgFile));
    signalForeground(session, protection, "SIGKILL", procs);
  }
});

interface Run {
  file?: string;
  hasBg: boolean;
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

let lastPruneAt = 0;

/** Best-effort cleanup of stale `.full.log` files in `OUTPUT_DIR`, throttled per process. */
function pruneOutputDir(): void {
  const now = Date.now();
  if (now - lastPruneAt < OUTPUT_PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  let entries: string[];
  try {
    entries = readdirSync(OUTPUT_DIR);
  } catch {
    return;
  }
  const cutoff = now - OUTPUT_TTL_MS;
  for (const entry of entries) {
    if (!/^run-[0-9a-f]+\.full\.log$/.test(entry)) continue;
    const full = join(OUTPUT_DIR, entry);
    try {
      if (statSync(full).mtimeMs < cutoff) unlinkSync(full);
    } catch {}
  }
}

/** Copy the first `bytes` of `srcPath` into a new private file `dstPath` in bounded chunks. */
function copyBytesToNewFile(srcPath: string, dstPath: string, bytes: number): void {
  const srcFd = openSync(srcPath, "r");
  let dstFd: number | undefined;
  try {
    dstFd = openSync(dstPath, "wx", 0o600);
    const buf = Buffer.allocUnsafe(Math.min(Math.max(bytes, 1), IO_CHUNK_BYTES));
    let offset = 0;
    while (offset < bytes) {
      const n = readSync(srcFd, buf, 0, Math.min(buf.length, bytes - offset), offset);
      if (n <= 0) break;
      let written = 0;
      while (written < n) {
        written += writeSync(dstFd, buf, written, n - written);
      }
      offset += n;
    }
  } catch (e) {
    if (dstFd !== undefined) {
      closeSync(dstFd);
      dstFd = undefined;
      unlink(dstPath);
    }
    throw e;
  } finally {
    closeSync(srcFd);
    if (dstFd !== undefined) closeSync(dstFd);
  }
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
      ensureOutputDir();
      const file = join(OUTPUT_DIR, `run-${randomBytes(8).toString("hex")}.log`);
      run.file = file;
      const hasBg = hasBackgroundOperator(command);
      run.hasBg = hasBg;
      let writeFd: number | undefined;
      let readFd: number | undefined;
      let bgFile: string | undefined;
      let managed = `set -m; ${command}`;
      let child: ReturnType<typeof spawn>;
      const started = performance.now();
      try {
        writeFd = openSync(file, "wx", 0o600);
        readFd = openSync(file, "r");
        // Job control without a terminal puts each background job in its own process group. When the
        // command may start one (`&`), a DEBUG trap records its pid before the shell starts the next
        // command, so a timeout can stop the foreground without touching those jobs.
        if (hasBg) {
          bgFile = join(OUTPUT_DIR, `bg-${randomBytes(8).toString("hex")}.log`);
          writeFileSync(bgFile, "", { mode: 0o600, flag: "wx" });
          const trapBody =
            'if [ "${!-}" != "${__pi_oppi_bg_pid-}" ]; then ' +
            '__pi_oppi_bg_pid=${!-}; printf "%s %s\\n" "${!-}" "${BASHPID-}" >> ' +
            `${shellQuote(bgFile)} || true; fi`;
          managed = `set -m; set -T; trap ${shellQuote(trapBody)} DEBUG; ${command}`;
        }
        child = spawn(shell.shell, transport === "argv" ? [...shell.args, managed] : shell.args, {
          cwd,
          detached: true,
          env: transport === "env" ? { ...env, [SHELL_COMMAND_ENV_VAR]: managed } : env,
          stdio: [transport === "stdin" ? "pipe" : "ignore", writeFd, writeFd],
        });
      } catch (e) {
        if (writeFd !== undefined) closeSync(writeFd);
        if (readFd !== undefined) closeSync(readFd);
        unlink(bgFile);
        unlink(file);
        run.file = undefined;
        throw e;
      }
      closeSync(writeFd);
      if (transport === "stdin") {
        child.stdin?.on("error", () => {});
        child.stdin?.end(managed);
      }
      const session = child.pid as number;
      if (session) running.set(session, bgFile);
      let offset = 0;
      const pump = (end = fstatSync(readFd).size) => {
        while (offset < end) {
          const chunk = readFrom(readFd, offset, Math.min(end, offset + IO_CHUNK_BYTES));
          if (chunk.length === 0) break;
          offset += chunk.length;
          onData(chunk);
        }
      };
      let exited = false;
      let aborted = false;
      let stopPromise: Promise<void> | undefined;
      const poll = setInterval(pump, STREAM_POLL_MS);
      const timer = setTimeout(
        () => {
          // Ignore a timer that fires while the shell is already gone; its exit event is on its way.
          if (HAS_PROC) {
            const proc = readProcStat(session);
            if (!proc || proc.zombie) return;
          }
          run.timedOut = true;
          stopPromise = stopForeground(session, () => exited, bgFile);
        },
        (timeout ?? DEFAULT_TIMEOUT_S) * 1000,
      );
      const onAbort = () => {
        aborted = true;
        if (!session) return;
        const procs = HAS_PROC ? procStats() : new Map<number, ProcStat>();
        const protection = bgProtection(session, procs, readBgRecords(bgFile));
        signalForeground(session, protection, "SIGKILL", procs);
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
        if (stopPromise) await stopPromise;
        if (aborted) throw new Error("aborted");
        return {
          exitCode: code ?? (sig ? 128 + (osConstants.signals[sig] ?? 0) : 1),
        };
      } finally {
        clearInterval(poll);
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        if (session) running.delete(session);
        closeSync(readFd);
        unlink(bgFile);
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
      const run: Run = { hasBg: false, bytes: 0, timedOut: false, seconds: 0 };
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
      // Pi's own copy of long output; ours below replaces it unless a write fails and we keep it.
      const builtInFull: string | undefined = result.details?.fullOutputPath;

      const shaped: ShapedOutput = run.file
        ? readShapedOutput(run.file, run.bytes, MAX_OUTPUT_CHARS)
        : { exceeded: false, render: () => "" };
      let fullPath: string | undefined;
      let fullSaveError: string | undefined;
      let renamed = false;
      if (shaped.exceeded) {
        if (run.file) {
          const target = run.file.replace(/\.log$/, ".full.log");
          try {
            if (!run.hasBg) {
              // No background job can still be appending to `run.file`; rename in O(1).
              renameSync(run.file, target);
              renamed = true;
            } else {
              copyBytesToNewFile(run.file, target, run.bytes);
            }
            fullPath = target;
            pruneOutputDir();
          } catch (e) {
            // Fall back to Pi's copy if it still exists; otherwise report the failure on the result.
            if (builtInFull && existsSync(builtInFull)) fullPath = builtInFull;
            else fullSaveError = e instanceof Error ? e.message : String(e);
          }
        } else {
          fullSaveError = "output file was not created";
        }
      }
      if (!renamed) unlink(run.file);
      const output = shaped.render(fullPath);
      const keepBuiltIn =
        !!builtInFull &&
        (builtInFull === fullPath ||
          (!fullPath &&
            !fullSaveError &&
            result.structuredContent?.full_output_path === builtInFull));
      if (builtInFull && !keepBuiltIn) unlink(builtInFull);

      const exitCode: number = result.structuredContent?.exit_code ?? (result.isError ? 1 : 0);
      const notes: string[] = [];
      if (run.timedOut)
        notes.push(
          `[timed out after ${formatSeconds(timeoutS)}: the foreground command was stopped; background jobs it started keep running. If it needs longer, run it again with a larger timeout (seconds), or in the background (nohup CMD > /tmp/NAME.log 2>&1 &) and check the log.]`,
        );
      else if (exitCode !== 0) notes.push(`[exit code ${exitCode}]`);
      if (!run.timedOut && run.seconds >= 30) notes.push(`[took ${formatSeconds(run.seconds)}]`);
      if (fullSaveError) notes.push(`[full output could not be saved: ${fullSaveError}]`);
      const body = output.trim() === "" ? "(no output)" : output.replace(/\n+$/, "");
      const text = notes.length ? `${body}\n${notes.join(" ")}` : body;
      const structuredContent = result.structuredContent && {
        ...result.structuredContent,
        timed_out: run.timedOut,
      };
      if (structuredContent) {
        if (fullPath) {
          structuredContent.full_output_path = fullPath;
          delete structuredContent.full_output_error;
        } else if (!keepBuiltIn) {
          delete structuredContent.full_output_path;
          if (fullSaveError) structuredContent.full_output_error = fullSaveError;
          else delete structuredContent.full_output_error;
        }
      }
      return {
        content: [{ type: "text" as const, text }],
        details: fullPath
          ? { fullOutputPath: fullPath }
          : fullSaveError
            ? { fullOutputError: fullSaveError }
            : undefined,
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

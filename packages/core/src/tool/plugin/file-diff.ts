import { FileDiff } from "@opencode/schema/file-diff"
import { formatPatch, structuredPatch } from "diff"

// Myers line diff is O(N*D) on the server's main thread; cap runaway rewrites so a single large write cannot stall
// other sessions or trip the PTY request timeout.
const DIFF_TIMEOUT_MS = 250

export function fileDiff(
  file: string,
  before: string,
  after: string,
  status: typeof FileDiff.Info.Type.status = "modified",
): typeof FileDiff.Info.Type {
  if (before === after) return { file, patch: header(file), status, additions: 0, deletions: 0 }
  if (before === "" || after === "") return whole(file, before, after, status)
  const patch = structuredPatch(file, file, before, after, undefined, undefined, { timeout: DIFF_TIMEOUT_MS })
  if (patch === undefined) return fallback(file, before, after, status)
  let additions = 0
  let deletions = 0
  for (const hunk of patch.hunks)
    for (const line of hunk.lines) {
      if (line[0] === "+") additions++
      else if (line[0] === "-") deletions++
    }
  return { file, patch: formatPatch(patch), status, additions, deletions }
}

function header(file: string) {
  return `Index: ${file}\n${"=".repeat(67)}\n--- ${file}\n+++ ${file}\n`
}

function countLines(text: string) {
  if (text === "") return 0
  const body = text.endsWith("\n") ? text.slice(0, -1) : text
  let count = 1
  for (let index = body.indexOf("\n"); index !== -1; index = body.indexOf("\n", index + 1)) count++
  return count
}

function formatSpan(sign: "+" | "-", text: string) {
  if (text === "") return ""
  const ended = text.endsWith("\n")
  const body = ended ? text.slice(0, -1) : text
  return `${sign}${body.replaceAll("\n", "\n" + sign)}\n${ended ? "" : "\\ No newline at end of file\n"}`
}

// When Myers diff hits its timeout, emit one valid coarse hunk covering the differing middle span in linear time so
// consumers that render or apply the patch (such as permission previews and ACP) still see the full change.
function fallback(file: string, before: string, after: string, status: typeof FileDiff.Info.Type.status) {
  const min = Math.min(before.length, after.length)
  let start = 0
  while (start < min && before.charCodeAt(start) === after.charCodeAt(start)) start++
  start = start === 0 ? 0 : before.lastIndexOf("\n", start - 1) + 1

  let beforeEnd = before.length
  let afterEnd = after.length
  while (beforeEnd > start && afterEnd > start && before.charCodeAt(beforeEnd - 1) === after.charCodeAt(afterEnd - 1)) {
    beforeEnd--
    afterEnd--
  }
  const atBoundary =
    (beforeEnd === 0 || before.charCodeAt(beforeEnd - 1) === 10) &&
    (afterEnd === 0 || after.charCodeAt(afterEnd - 1) === 10)
  if (!atBoundary) {
    const nextNewline = before.indexOf("\n", beforeEnd)
    const shift = nextNewline === -1 ? before.length - beforeEnd : nextNewline + 1 - beforeEnd
    beforeEnd += shift
    afterEnd += shift
  }

  const removed = before.slice(start, beforeEnd)
  const added = after.slice(start, afterEnd)
  const deletions = countLines(removed)
  const additions = countLines(added)
  const prefix = countLines(before.slice(0, start))
  const oldStart = deletions === 0 ? prefix : prefix + 1
  const newStart = additions === 0 ? prefix : prefix + 1
  const range = `@@ -${oldStart},${deletions} +${newStart},${additions} @@`

  return {
    file,
    patch: `${header(file)}${range}\n${formatSpan("-", removed)}${formatSpan("+", added)}`,
    status,
    additions,
    deletions,
  }
}

// A change from or to an empty file is every line added or removed: the patch `structuredPatch` would build, without
// diffing.
function whole(file: string, before: string, after: string, status: typeof FileDiff.Info.Type.status) {
  const added = before === ""
  const text = added ? after : before
  const count = countLines(text)
  const range = added ? `@@ -0,0 +1,${count} @@` : `@@ -1,${count} +0,0 @@`
  return {
    file,
    patch: `${header(file)}${range}\n${formatSpan(added ? "+" : "-", text)}`,
    status,
    additions: added ? count : 0,
    deletions: added ? 0 : count,
  }
}

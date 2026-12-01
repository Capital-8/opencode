export * as CodeModeInputBlocks from "./input-blocks.js"

import type { CodeMode } from "@opencode/codemode"

const OPENER =
  /^\s*\/\/\s*@input:\s*([A-Za-z_$][\w$]*)\s*<<\s*(?:'([A-Za-z_$][\w$]*)'|"([A-Za-z_$][\w$]*)"|([A-Za-z_$][\w$]*))\s*$/

export type Parsed =
  | {
      readonly ok: true
      readonly code: string
      readonly inputs: Record<string, string>
      /** Why the program fails to parse, if it does: a body line equal to its tag ended the block early. */
      readonly collision: CodeMode.Diagnostic | undefined
    }
  | { readonly ok: false; readonly error: CodeMode.Diagnostic }

/**
 * Takes the `// @input: <name> <<'TAG'` ... `TAG` blocks out of a program. A body is the exact text between its opener
 * line and the first line that equals its tag. Each block becomes as many empty lines as it spans, so the program's
 * line numbers stay those of the source.
 */
export function parse(source: string): Parsed {
  const lines = source.split("\n")
  const inputs = new Map<string, string>()
  const openers: Array<{ readonly tag: string; readonly index: number }> = []
  const program: Array<string> = []
  for (let index = 0; index < lines.length; index++) {
    const match = OPENER.exec(stripCR(lines[index]))
    if (!match) {
      program.push(lines[index])
      continue
    }
    const name = match[1]
    const tag = match[2] ?? match[3] ?? match[4]
    if (inputs.has(name)) return { ok: false, error: diagnostic(index + 1, `duplicate input block name "${name}"`) }
    const close = lines.findIndex((line, at) => at > index && stripCR(line) === tag)
    if (close === -1)
      return { ok: false, error: diagnostic(index + 1, `input block "${name}" has no closing ${tag} line`) }
    // The last body line's \r belongs to the line break before the closing tag.
    inputs.set(name, stripCR(lines.slice(index + 1, close).join("\n")))
    openers.push({ tag, index })
    program.push(...Array.from({ length: close - index + 1 }, () => ""))
    index = close
  }
  const collision = program
    .flatMap((line, index) => {
      const opener = openers.findLast((item) => item.tag === stripCR(line) && item.index < index)
      return opener
        ? [
            diagnostic(
              index + 1,
              `line ${index + 1} equals the tag of the input block opened at line ${opener.index + 1}; pick a tag no body line uses`,
            ),
          ]
        : []
    })
    .at(0)
  return {
    ok: true,
    code: program.join("\n"),
    inputs: Object.fromEntries(inputs),
    collision,
  }
}

/** A program's parse failure, explained by an input block that ended early when there is one. */
export function explain(parsed: Extract<Parsed, { ok: true }>, error: CodeMode.Diagnostic) {
  return error.kind === "ParseError" && parsed.collision ? parsed.collision : error
}

function diagnostic(line: number, message: string): CodeMode.Diagnostic {
  return { kind: "ParseError", message: `SyntaxError: ${message} (line ${line}, col 1)`, location: { line, column: 1 } }
}

function stripCR(line: string) {
  return line.endsWith("\r") ? line.slice(0, -1) : line
}

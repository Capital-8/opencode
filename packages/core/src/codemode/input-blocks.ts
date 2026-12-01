export * as CodeModeInputBlocks from "./input-blocks.js"

const OPENER =
  /^\s*\/\/ ?@input:\s*([A-Za-z_$][\w$]*)\s*<<\s*(?:'([A-Za-z_$][\w$]*)'|"([A-Za-z_$][\w$]*)"|([A-Za-z_$][\w$]*))\s*$/

export type Parsed =
  | { readonly ok: true; readonly code: string; readonly inputs: Record<string, string> }
  | { readonly ok: false; readonly message: string; readonly line: number }

/**
 * Takes the `// @input: <name> <<'TAG'` ... `TAG` blocks out of a program. A body is the exact text between its opener
 * line and the first line that equals its tag. Each block becomes as many empty lines as it spans, so the program's
 * line numbers stay those of the source.
 */
export function parse(source: string): Parsed {
  const lines = source.split("\n")
  const inputs: Record<string, string> = {}
  const openers: Array<{ readonly tag: string; readonly line: number }> = []
  const program: Array<string> = []
  for (let index = 0; index < lines.length; index++) {
    const match = OPENER.exec(stripCR(lines[index]))
    if (!match) {
      program.push(lines[index])
      continue
    }
    const name = match[1]
    const tag = match[2] ?? match[3] ?? match[4]
    if (Object.hasOwn(inputs, name))
      return { ok: false, line: index + 1, message: `duplicate input block name "${name}"` }
    const close = lines.findIndex((line, at) => at > index && stripCR(line) === tag)
    if (close === -1) return { ok: false, line: index + 1, message: `input block "${name}" has no closing ${tag} line` }
    inputs[name] = lines.slice(index + 1, close).join("\n")
    openers.push({ tag, line: index + 1 })
    program.push(...Array.from({ length: close - index + 1 }, () => ""))
    index = close
  }
  // A body line equal to its tag ends the block early, and the rest of the body is left to parse as JavaScript.
  const collision = program
    .flatMap((line, index) => {
      const tag = line.trim()
      const opener =
        openers.findLast((item) => item.tag === tag && item.line <= index) ?? openers.find((item) => item.tag === tag)
      return opener ? [{ line: index + 1, opener: opener.line }] : []
    })
    .at(0)
  if (collision)
    return {
      ok: false,
      line: collision.line,
      message: `line ${collision.line} equals the tag of the input block opened at line ${collision.opener}; pick a tag no body line uses`,
    }
  return { ok: true, code: program.join("\n"), inputs }
}

function stripCR(line: string) {
  return line.endsWith("\r") ? line.slice(0, -1) : line
}

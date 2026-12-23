/**
 * What a pull request must bring: tests. Run in CI after `pnpm test:coverage`, on the change against its base:
 *
 *   node scripts/check-pr-tests.mjs origin/main
 *
 * 1. New or changed code in `src/` comes with a change in `test/`. The label `no-tests-needed` (env `PR_LABELS`),
 *    set by a maintainer, excuses a change that can't have one (a pure refactor, say).
 * 2. At least 90% of the new or changed lines that can run are run by the tests. No label excuses this one.
 *
 * Comments, types and blank lines don't count: only the lines the coverage report says can run. It writes the
 * result, with the package's coverage, to the job's summary (`GITHUB_STEP_SUMMARY`).
 */
import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import process from "node:process"
import { pathToFileURL } from "node:url"

export const MIN_CHANGED = 90
export const SKIP_LABEL = "no-tests-needed"

/** `git diff --unified=0` → the added or changed line numbers per file. */
export function changedLines(diff) {
  const files = new Map()
  let lines = null
  for (const row of diff.split("\n")) {
    if (row.startsWith("+++ ")) {
      const path = row.slice(4).trim()
      lines = path === "/dev/null" ? null : new Set()
      if (lines) files.set(path.replace(/^b\//, ""), lines)
    } else if (lines && row.startsWith("@@")) {
      const [, start, count] = /\+(\d+)(?:,(\d+))?/.exec(row) ?? []
      for (let i = 0; i < Number(count ?? 1); i++) lines.add(Number(start) + i)
    }
  }
  return files
}

/** An lcov report → per file, each line that can run and how often it ran. */
export function lineHits(lcov) {
  const files = new Map()
  let hits = null
  for (const row of lcov.split("\n")) {
    if (row.startsWith("SF:")) files.set(row.slice(3).trim().replaceAll("\\", "/"), (hits = new Map()))
    else if (hits && row.startsWith("DA:")) {
      const [line, count] = row.slice(3).split(",")
      hits.set(Number(line), Number(count))
    }
  }
  return files
}

/** The verdict on a change: what its new lines cover, and what is missing. */
export function review({ changed, hits, labels = [] }) {
  let total = 0
  let covered = 0
  const missed = []
  for (const [file, lines] of changed) {
    const ran = hits.get(file)
    if (!file.startsWith("src/") || !ran) continue
    const runnable = [...lines].filter((line) => ran.has(line))
    const not = runnable.filter((line) => ran.get(line) === 0)
    total += runnable.length
    covered += runnable.length - not.length
    if (not.length) missed.push({ file, lines: not })
  }
  const percent = total ? Math.floor((covered / total) * 1000) / 10 : 100
  const hasTests = [...changed.keys()].some((file) => file.startsWith("test/"))
  const excused = labels.includes(SKIP_LABEL)
  const problems = []
  if (total && !hasTests && !excused) {
    problems.push(`This changes code in src/ but no test in test/. Add or update a test, or ask a maintainer for the \`${SKIP_LABEL}\` label.`)
  }
  if (percent < MIN_CHANGED) problems.push(`The tests run ${percent}% of the new or changed lines; at least ${MIN_CHANGED}% is needed.`)
  return { total, covered, percent, missed, hasTests, excused, problems }
}

/** The job summary, in Markdown. */
export function summary(result, coverage) {
  const rows = ["lines", "branches", "functions", "statements"].map((kind) => `| ${kind} | ${coverage.total[kind].pct}% |`)
  return [
    "## Tests and coverage",
    "",
    ...(result.problems.length ? result.problems.map((problem) => `- ❌ ${problem}`) : ["- ✅ The change comes with the tests it needs."]),
    `- New or changed lines run by the tests: ${result.total ? `**${result.percent}%** (${result.covered} of ${result.total})` : "none to run"}`,
    ...(result.excused ? [`- A maintainer set \`${SKIP_LABEL}\`.`] : []),
    ...result.missed.map(({ file, lines }) => `- Not run: \`${file}\` ${lines.join(", ")}`),
    "",
    "| Whole package | Coverage |",
    "| --- | --- |",
    ...rows,
    "",
  ].join("\n")
}

function main([base = "origin/main"]) {
  const diff = execFileSync("git", ["diff", "--unified=0", "--no-color", "--no-ext-diff", `${base}...HEAD`, "--", "src", "test"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  if (!existsSync("coverage/lcov.info")) throw new Error("No coverage report: run `pnpm test:coverage` first.")
  const labels = (process.env.PR_LABELS ?? "").split(",").map((label) => label.trim())
  const result = review({ changed: changedLines(diff), hits: lineHits(readFileSync("coverage/lcov.info", "utf8")), labels })
  const text = summary(result, JSON.parse(readFileSync("coverage/coverage-summary.json", "utf8")))
  process.stdout.write(`${text}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
  if (result.problems.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))

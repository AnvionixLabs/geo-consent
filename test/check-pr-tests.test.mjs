// The rule for pull requests: code comes with tests (scripts/check-pr-tests.mjs).
import { expect, test } from "vitest"

import { changedLines, lineHits, review, SKIP_LABEL, summary } from "../scripts/check-pr-tests.mjs"

const diff = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -2,0 +3,2 @@ export",
  "+one",
  "+two",
  "@@ -9 +11 @@",
  "-old",
  "+new",
  "diff --git a/src/gone.ts b/src/gone.ts",
  "--- a/src/gone.ts",
  "+++ /dev/null",
  "@@ -1,2 +0,0 @@",
  "-x",
].join("\n")
const lcov = (line11) => `SF:src/a.ts\nDA:3,4\nDA:4,1\nDA:11,${line11}\nDA:20,0\nend_of_record\n`
const withTest = (text) => `${text}\n+++ b/test/a.test.ts\n@@ -0,0 +1 @@\n+t`

test("reads the changed lines, and skips deleted files", () => {
  expect([...changedLines(diff)].map(([file, lines]) => [file, [...lines]])).toEqual([["src/a.ts", [3, 4, 11]]])
})

test("code without a test change fails, even when old tests run it", () => {
  const result = review({ changed: changedLines(diff), hits: lineHits(lcov(2)) })
  expect(result.percent).toBe(100)
  expect(result.problems).toHaveLength(1)
  expect(result.problems[0]).toContain("no test in test/")
})

test("the label excuses the missing test, not untested lines", () => {
  expect(review({ changed: changedLines(diff), hits: lineHits(lcov(2)), labels: [SKIP_LABEL] }).problems).toEqual([])
  const result = review({ changed: changedLines(diff), hits: lineHits(lcov(0)), labels: [SKIP_LABEL] })
  expect(result.percent).toBe(66.6)
  expect(result.missed).toEqual([{ file: "src/a.ts", lines: [11] }])
  expect(result.problems[0]).toContain("66.6%")
})

test("tested code passes; lines the change didn't touch don't count", () => {
  expect(review({ changed: changedLines(withTest(diff)), hits: lineHits(lcov(1)) })).toMatchObject({ total: 3, percent: 100, problems: [] })
})

test("docs, comments and types need no test", () => {
  expect(review({ changed: changedLines("+++ b/README.md\n@@ -1 +1 @@\n+x"), hits: new Map() }).problems).toEqual([])
  expect(review({ changed: changedLines(diff), hits: lineHits("SF:src/a.ts\nDA:20,0\nend_of_record\n") }).problems).toEqual([])
})

test("the summary says what is missing", () => {
  const pct = { pct: 97 }
  const text = summary(review({ changed: changedLines(diff), hits: lineHits(lcov(0)) }), { total: { lines: pct, branches: pct, functions: pct, statements: pct } })
  expect(text).toContain("❌")
  expect(text).toContain("`src/a.ts` 11")
  expect(text).toContain("| lines | 97% |")
})

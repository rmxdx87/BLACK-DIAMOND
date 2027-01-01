import assert from "node:assert/strict"
import test from "node:test"
import { processHistoricalData } from "../lib/prediction/data-quality.ts"
import { generateNumberProbabilities, normalizeNumberProbabilities } from "../lib/prediction/statistical-engines.ts"
import { evaluateDistributionHistory } from "../lib/prediction/evaluation.ts"
import { PATTERN_FAMILIES } from "../lib/prediction/pattern-library.ts"

function record(period, number, color = "red", colors = [color]) {
  return { period, number, color, colors, size: null, premium: number, sum: number, timestamp: null }
}

test("data quality detects duplicates, conflicts, invalids, and missing periods", () => {
  const quality = processHistoricalData([
    record("100", 1),
    record("101", 2),
    record("103", 3),
    record("103", 7),
    record("104", 10),
  ])

  assert.equal(quality.status, "Conflicting")
  assert.equal(quality.invalidCount, 1)
  assert.equal(quality.conflictingCount, 1)
  assert.equal(quality.missingPeriodCount, 1)
  assert.deepEqual(quality.missingPeriods, ["102"])
})

test("number probabilities normalize and require low evidence for ten records", () => {
  const history = Array.from({ length: 10 }, (_, index) => record(String(100 + index), index))
  const candidates = normalizeNumberProbabilities(generateNumberProbabilities(history))
  const total = candidates.reduce((sum, candidate) => sum + candidate.probability, 0)

  assert.equal(candidates.length, 10)
  assert.ok(Math.abs(total - 1) < 1e-9)
  assert.ok(candidates.every((candidate) => candidate.interval[0] >= 0))
  assert.ok(candidates.every((candidate) => candidate.interval[1] <= 1))
  assert.ok(candidates.every((candidate) => candidate.evidenceStatus === "INSUFFICIENT DATA"))
})

test("distribution evaluation reports top-k, reciprocal rank, Brier, and log loss", () => {
  const rankings = [[1, 2, 3, 4], [5, 6, 7, 8]]
  const probabilities = Array.from({ length: 2 }, () => Array.from({ length: 10 }, () => 0.1))
  const metric = evaluateDistributionHistory(rankings, [1, 9], probabilities)

  assert.equal(metric.top1, 0.5)
  assert.equal(metric.top4, 0.5)
  assert.equal(metric.coverage, 1)
  assert.equal(metric.meanReciprocalRank, 0.5)
  assert.ok(metric.brierScore > 0)
  assert.ok(metric.logLoss > 0)
})

test("pattern framework provides at least 100 families per category", () => {
  for (const category of ["number", "size", "colour"]) {
    const count = PATTERN_FAMILIES.filter((family) => family.category === category).length
    assert.ok(count >= 100, `${category} has ${count} families`)
  }
  assert.equal(new Set(PATTERN_FAMILIES.map((family) => family.id)).size, PATTERN_FAMILIES.length)
})

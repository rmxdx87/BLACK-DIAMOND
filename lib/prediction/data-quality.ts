import type { GameResult } from "../types"

export type HistoricalDataStatus = "Verified" | "Incomplete" | "Duplicate" | "Conflicting" | "Invalid"

export interface DataQualityIssue {
  status: HistoricalDataStatus
  period: string | null
  reason: string
}

export interface VerifiedHistory {
  verified: GameResult[]
  status: HistoricalDataStatus
  eligibleRecordCount: number
  invalidCount: number
  duplicateCount: number
  conflictingCount: number
  missingPeriodCount: number
  missingPeriods: string[]
  issues: DataQualityIssue[]
  sourceRecordCount: number
}

function comparePeriodIds(left: string, right: string): number {
  if (!/^\d+$/.test(left) || !/^\d+$/.test(right)) return left.localeCompare(right)
  const leftValue = left.replace(/^0+(?=\d)/, "")
  const rightValue = right.replace(/^0+(?=\d)/, "")
  if (leftValue.length !== rightValue.length) return leftValue.length - rightValue.length
  return leftValue.localeCompare(rightValue)
}

function nextNumericPeriod(period: string): string | null {
  if (!/^\d+$/.test(period)) return null
  const value = Number(period)
  if (!Number.isSafeInteger(value)) return null
  const next = String(value + 1)
  return next.padStart(period.length, "0")
}

export function processHistoricalData(source: readonly GameResult[]): VerifiedHistory {
  const byPeriod = new Map<string, GameResult[]>()
  const issues: DataQualityIssue[] = []
  let invalidCount = 0
  let conflictingCount = 0

  for (const record of source) {
    if (
      !record ||
      typeof record.period !== "string" ||
      !/^\d+$/.test(record.period) ||
      !Number.isInteger(record.number) ||
      record.number < 0 ||
      record.number > 9
    ) {
      invalidCount++
      issues.push({
        status: "Invalid",
        period: typeof record?.period === "string" ? record.period : null,
        reason: "Invalid period or number.",
      })
      continue
    }

    const memberships = record.colors?.length ? record.colors : [record.color]
    if (
      !memberships.length ||
      memberships.some((colour) => !["red", "green", "violet"].includes(colour))
    ) {
      invalidCount++
      issues.push({ status: "Invalid", period: record.period, reason: "Invalid colour membership." })
      continue
    }

    const group = byPeriod.get(record.period) ?? []
    group.push(record)
    byPeriod.set(record.period, group)
  }

  const verified: GameResult[] = []
  let duplicateCount = 0
  for (const [period, records] of [...byPeriod.entries()].sort(([left], [right]) => comparePeriodIds(left, right))) {
    if (records.length > 1) {
      duplicateCount += records.length - 1
      const first = records[0]
      const conflicting = records.some((record) =>
        record.number !== first.number ||
        JSON.stringify([...(record.colors ?? [record.color])].sort()) !==
          JSON.stringify([...(first.colors ?? [first.color])].sort()),
      )
      if (conflicting) {
        conflictingCount++
        issues.push({ status: "Conflicting", period, reason: "Duplicate period has conflicting outcomes." })
        continue
      }
      issues.push({ status: "Duplicate", period, reason: "Duplicate period detected; first verified occurrence retained." })
    }
    verified.push(records[0])
  }

  const missingPeriods: string[] = []
  const qualityPeriods = [...byPeriod.keys()].sort(comparePeriodIds)
  for (let index = 1; index < qualityPeriods.length; index++) {
    const previous = qualityPeriods[index - 1]
    const current = qualityPeriods[index]
    if (/^\d+$/.test(previous) && /^\d+$/.test(current) && previous.length === current.length) {
      let cursor = nextNumericPeriod(previous)
      while (cursor && comparePeriodIds(cursor, current) < 0 && missingPeriods.length < 1000) {
        missingPeriods.push(cursor)
        cursor = nextNumericPeriod(cursor)
      }
    }
  }

  const status: HistoricalDataStatus = conflictingCount
    ? "Conflicting"
    : invalidCount
      ? "Invalid"
      : duplicateCount
        ? "Duplicate"
        : missingPeriods.length
          ? "Incomplete"
          : "Verified"

  if (missingPeriods.length) {
    issues.push({
      status: "Incomplete",
      period: null,
      reason: `${missingPeriods.length} sequential period(s) are missing.`,
    })
  }

  return {
    verified,
    status,
    eligibleRecordCount: verified.length,
    invalidCount,
    duplicateCount,
    conflictingCount,
    missingPeriodCount: missingPeriods.length,
    missingPeriods,
    issues,
    sourceRecordCount: source.length,
  }
}

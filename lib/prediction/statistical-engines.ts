export type EvidenceStatus =
  | "STRONG HISTORICAL EVIDENCE"
  | "MODERATE EVIDENCE"
  | "LOW EVIDENCE"
  | "INSUFFICIENT DATA"
  | "MODEL DISAGREEMENT"
  | "NO RELIABLE SIGNAL"

export interface StatisticalHistoryRecord {
  number: number
  color: "red" | "green" | "violet" | "RED" | "GREEN" | "VIOLET"
  colors?: readonly ("red" | "green" | "violet" | "RED" | "GREEN" | "VIOLET")[]
}

export interface ProbabilityCandidate {
  value: number
  probability: number
  interval: readonly [number, number]
  sampleCount: number
  baselineProbability: number
  evidenceStatus: EvidenceStatus
  agreement: number
  reasons: readonly string[]
}

export interface CategoryProbability {
  primary: string | number
  probabilities: Readonly<Record<string, number>>
  evidenceStatus: EvidenceStatus
  sampleCount: number
}

export interface BinaryCategoryProbability {
  primary: "BIG" | "SMALL"
  probabilities: readonly [number, number]
  evidenceStatus: EvidenceStatus
  sampleCount: number
  intervals: Readonly<Record<"BIG" | "SMALL", readonly [number, number]>>
}

export function generateSizeProbabilities(history: readonly StatisticalHistoryRecord[]): BinaryCategoryProbability {
  const counts = { BIG: 0, SMALL: 0 }
  for (const record of history) counts[record.number >= 5 ? "BIG" : "SMALL"]++
  const denominator = history.length + 2
  const big = (counts.BIG + 1) / denominator
  const small = (counts.SMALL + 1) / denominator
  const total = big + small
  const probabilities: readonly [number, number] = [big / total, small / total]
  const gap = Math.abs(probabilities[0] - probabilities[1])
  const agreement = gap >= 0.1 ? 0.8 : 0.35

  return {
    primary: probabilities[0] >= probabilities[1] ? "BIG" : "SMALL",
    probabilities,
    evidenceStatus: evidenceStatus(history.length, gap, agreement),
    sampleCount: history.length,
    intervals: {
      BIG: wilsonInterval(counts.BIG, history.length),
      SMALL: wilsonInterval(counts.SMALL, history.length),
    },
  }
}

export function generateColourProbabilities(history: readonly StatisticalHistoryRecord[]): CategoryProbability {
  const values = ["red", "green", "violet"] as const
  const counts = { red: 0, green: 0, violet: 0 }
  let memberships = 0
  for (const record of history) {
    for (const rawColour of new Set(record.colors?.length ? record.colors : [record.color])) {
      const colour = rawColour.toLowerCase() as "red" | "green" | "violet"
      if (!values.includes(colour)) continue
      counts[colour]++
      memberships++
    }
  }
  const denominator = memberships + values.length
  const probabilities = Object.fromEntries(values.map((colour) => [
    colour,
    (counts[colour] + 1) / denominator,
  ])) as Record<string, number>
  const ordered = values.map((colour) => probabilities[colour]).sort((left, right) => right - left)
  const gap = (ordered[0] ?? 0) - (ordered[1] ?? 0)
  const primary = values
    .slice()
    .sort((left, right) => probabilities[right] - probabilities[left])[0]
  const agreement = gap >= 0.05 ? 0.75 : 0.35

  return {
    primary,
    probabilities,
    evidenceStatus: evidenceStatus(history.length, gap, agreement),
    sampleCount: history.length,
  }
}

function wilsonInterval(successes: number, trials: number): readonly [number, number] {
  if (trials <= 0) return [0, 1]
  const z = 1.96
  const p = successes / trials
  const denominator = 1 + z * z / trials
  const centre = (p + z * z / (2 * trials)) / denominator
  const margin = z * Math.sqrt((p * (1 - p) + z * z / (4 * trials)) / trials) / denominator
  return [Math.max(0, centre - margin), Math.min(1, centre + margin)]
}

function evidenceStatus(sampleCount: number, uniformGap: number, agreement: number): EvidenceStatus {
  if (sampleCount < 30) return "INSUFFICIENT DATA"
  if (agreement < 0.34) return "MODEL DISAGREEMENT"
  if (uniformGap < 0.01) return "NO RELIABLE SIGNAL"
  if (sampleCount >= 100 && agreement >= 0.67) return "STRONG HISTORICAL EVIDENCE"
  if (sampleCount >= 30) return "MODERATE EVIDENCE"
  return "LOW EVIDENCE"
}

export function generateNumberProbabilities(history: readonly StatisticalHistoryRecord[]): ProbabilityCandidate[] {
  const counts = Array.from({ length: 10 }, () => 0)
  const recent = history.slice(-Math.min(20, history.length))
  const recentCounts = Array.from({ length: 10 }, () => 0)
  for (const record of history) counts[record.number]++
  for (const record of recent) recentCounts[record.number]++

  const transitionCounts = new Map<string, number[]>()
  for (let index = 1; index < history.length; index++) {
    const key = String(history[index - 1].number)
    const next = transitionCounts.get(key) ?? Array.from({ length: 10 }, () => 0)
    next[history[index].number]++
    transitionCounts.set(key, next)
}

  const last = history.at(-1)?.number
  const transition = last === undefined ? undefined : transitionCounts.get(String(last))

  return Array.from({ length: 10 }, (_, value) => {
    const frequency = (counts[value] + 1) / (history.length + 10)
    const recentFrequency = (recentCounts[value] + 1) / (recent.length + 10)
    const transitionCount = transition?.[value] ?? 0
    const transitionTotal = transition?.reduce((sum, count) => sum + count, 0) ?? 0
    const transitionProbability = transitionTotal
      ? (transitionCount + 1) / (transitionTotal + 10)
      : frequency

    const probability = history.length
      ? frequency * 0.5 + recentFrequency * 0.35 + transitionProbability * 0.15
      : 0.1

    const agreementParts = [
      frequency >= 1 / 10 ? 1 : 0,
      recentFrequency >= 1 / 10 ? 1 : 0,
      transitionTotal >= 10 && transitionProbability >= 1 / 10 ? 1 : 0,
    ]
    const agreement = agreementParts.filter(Boolean).length / agreementParts.length
    const baseline = 0.1
    const interval = wilsonInterval(counts[value], history.length)
    const status = evidenceStatus(history.length, probability - baseline, agreement)

    return {
      value,
      probability,
      interval,
      sampleCount: history.length,
      baselineProbability: baseline,
      evidenceStatus: status,
      agreement,
      reasons: [
        `${counts[value]} observed appearances in ${history.length} results`,
        `${recentCounts[value]} appearances in the recent ${recent.length}-record window`,
        transitionTotal ? `${transitionCount}/${transitionTotal} first-order transitions after ${last}` : "No eligible transition context",
      ],
    }
  })
}

export function normalizeNumberProbabilities(candidates: readonly ProbabilityCandidate[]): ProbabilityCandidate[] {
  const total = candidates.reduce((sum, candidate) => sum + candidate.probability, 0)
  if (!total) {
    return candidates.map((candidate) => ({ ...candidate, probability: 0.1 }))
  }
  return candidates.map((candidate) => ({ ...candidate, probability: candidate.probability / total }))
}

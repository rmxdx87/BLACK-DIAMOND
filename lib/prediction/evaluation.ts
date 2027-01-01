export interface BinaryMetric {
  predictions: number
  hits: number
  accuracy: number | null
}

export interface DistributionMetric {
  top1: number | null
  top2: number | null
  top3: number | null
  top4: number | null
  meanReciprocalRank: number | null
  brierScore: number | null
  logLoss: number | null
  calibrationError: number | null
  coverage: number | null
  predictions: number
}

export function rankMetric<T>(
  ranking: readonly T[],
  actual: T,
  rankLimit: number,
): boolean {
  return ranking.slice(0, rankLimit).includes(actual)
}

export function reciprocalRank<T>(ranking: readonly T[], actual: T): number | null {
  const index = ranking.indexOf(actual)
  return index >= 0 ? 1 / (index + 1) : 0
}

export function evaluateDistributionHistory(
  rankings: readonly (readonly number[])[],
  actuals: readonly number[],
  probabilities: readonly (readonly number[])[],
): DistributionMetric {
  if (rankings.length !== actuals.length) throw new RangeError("Rankings and actual outcomes must have equal lengths")
  const predictions = actuals.length
  if (!predictions) {
    return {
      top1: null,
      top2: null,
      top3: null,
      top4: null,
      meanReciprocalRank: null,
      brierScore: null,
      logLoss: null,
      calibrationError: null,
      coverage: null,
      predictions: 0,
    }
  }

  const hitCount = (limit: number) =>
    rankings.reduce((hits, ranking, index) => hits + (rankMetric(ranking, actuals[index], limit) ? 1 : 0), 0)
  const reciprocal = rankings.reduce((sum, ranking, index) =>
    sum + (reciprocalRank(ranking, actuals[index]) ?? 0), 0)

  let brier = 0
  let logLoss = 0
  let calibrationMass = 0
  let calibrationSquare = 0
  for (let index = 0; index < predictions; index++) {
    const distribution = probabilities[index] ?? []
    const actual = actuals[index]
    if (distribution.length !== 10) continue
    let rowBrier = 0
    for (let value = 0; value < 10; value++) {
      const probability = Math.max(0, Math.min(1, distribution[value] ?? 0))
      const outcome = value === actual ? 1 : 0
      rowBrier += (probability - outcome) ** 2
    }
    brier += rowBrier / 10
    const actualProbability = Math.max(1e-12, distribution[actual] ?? 0)
    logLoss -= Math.log(actualProbability)
    const topProbability = Math.max(...distribution)
    calibrationMass++
    const actualHit = distribution.indexOf(topProbability) === actual ? 1 : 0
    calibrationSquare += Math.abs(topProbability - actualHit)
  }

  const top1Predictions = rankings.filter((ranking) => ranking.length >= 1).length
  const top2Predictions = rankings.filter((ranking) => ranking.length >= 2).length
  const top3Predictions = rankings.filter((ranking) => ranking.length >= 3).length
  const top4Predictions = rankings.filter((ranking) => ranking.length >= 4).length

  return {
    top1: top1Predictions ? hitCount(1) / top1Predictions : null,
    top2: top2Predictions ? hitCount(2) / top2Predictions : null,
    top3: top3Predictions ? hitCount(3) / top3Predictions : null,
    top4: top4Predictions ? hitCount(4) / top4Predictions : null,
    meanReciprocalRank: reciprocal / predictions,
    brierScore: calibrationMass ? brier / calibrationMass : null,
    logLoss: calibrationMass ? logLoss / calibrationMass : null,
    calibrationError: calibrationMass ? calibrationSquare / calibrationMass : null,
    coverage: top4Predictions / predictions,
    predictions,
  }
}

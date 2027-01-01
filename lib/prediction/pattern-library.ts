import type { GameResult } from "../types"

export type PatternCategory = "number" | "size" | "colour"

export interface PatternFamilyMetadata {
  id: string
  name: string
  category: PatternCategory
  inputRequirements: readonly string[]
  minimumSupport: number
  calculationMethod: string
  failureConditions: readonly string[]
}

const numberFamilies: readonly [string, string, number, string][] = [
  ["individual-frequency", "Individual number frequency", 20, "Count each number in the eligible history."],
  ["rolling-frequency", "Rolling frequency", 20, "Count numbers in a configurable trailing window."],
  ["recency-frequency", "Recency-weighted frequency", 30, "Exponentially decay older number observations."],
  ["transition-matrix", "Number transition matrix", 30, "Estimate P(next number | previous number)."],
  ["markov-order-2", "Second-order Markov transitions", 60, "Estimate P(next number | last two numbers)."],
  ["markov-order-3", "Third-order Markov transitions", 90, "Estimate P(next number | last three numbers)."],
  ["gap-analysis", "Number gap analysis", 20, "Measure rounds since each number last appeared."],
  ["distribution-drift", "Number distribution drift", 50, "Compare recent and historical number distributions."],
  ["entropy", "Number distribution entropy", 30, "Measure uncertainty of the number distribution."],
  ["bootstrap-stability", "Number bootstrap stability", 100, "Test rank stability across resamples."],
  ["pair-cooccurrence", "Number pair co-occurrence", 40, "Measure adjacent pair support."],
  ["triple-cooccurrence", "Number triple co-occurrence", 60, "Measure adjacent triple support."],
  ["ngram-discovery", "Number n-gram discovery", 50, "Mine exact sequence contexts and next outcomes."],
  ["repetition", "Consecutive number repetition", 30, "Measure continuation after exact repetitions."],
  ["alternation", "Number alternation", 30, "Measure alternation and next-state continuation."],
  ["hot-cold", "Number hot/cold state", 30, "Compare recent versus baseline frequency."],
  ["accelerating-frequency", "Frequency acceleration", 50, "Compare old, middle, and recent frequency slopes."],
  ["time-between", "Inter-arrival distribution", 30, "Analyze waiting times between appearances."],
  ["bayesian-smoothing", "Bayesian-smoothed number estimate", 20, "Apply additive smoothing to number probabilities."],
  ["backtest-reliability", "Rolling number backtest reliability", 100, "Weight signals by recent out-of-sample hits."],
]

const sizeFamilies: readonly [string, string, number, string][] = [
  ["size-frequency", "BIG/SMALL frequency", 20, "Estimate marginal BIG/SMALL frequency."],
  ["size-transition", "BIG/SMALL transition matrix", 30, "Estimate P(next size | previous size)."],
  ["size-streak", "BIG/SMALL streak analysis", 30, "Analyze current and historical streak lengths."],
  ["size-alternation", "BIG/SMALL alternation", 30, "Measure alternation after the latest context."],
  ["size-drift", "BIG/SMALL distribution drift", 50, "Compare recent and historical size ratios."],
  ["size-markov-2", "BIG/SMALL second-order Markov", 60, "Estimate transitions after two-size contexts."],
  ["size-markov-3", "BIG/SMALL third-order Markov", 90, "Estimate transitions after three-size contexts."],
  ["size-ngram", "BIG/SMALL n-gram discovery", 50, "Mine exact size contexts."],
  ["size-repetition", "BIG/SMALL repetition", 30, "Measure continuation after streaks."],
  ["size-break", "BIG/SMALL termination", 50, "Estimate the probability of a streak ending."],
  ["size-recent-vs-long", "BIG/SMALL recent versus long-term", 50, "Compare two window ratios."],
  ["size-gap", "BIG/SMALL gap analysis", 30, "Measure time since each size appeared."],
  ["size-entropy", "BIG/SMALL entropy", 30, "Measure size distribution uncertainty."],
  ["size-bayesian", "BIG/SMALL Bayesian estimate", 20, "Apply Laplace smoothing."],
  ["size-change-point", "BIG/SMALL change-point", 100, "Detect distribution shifts."],
  ["size-lift", "BIG/SMALL pattern lift", 50, "Compare conditional probability with baseline."],
  ["size-confidence", "BIG/SMALL confidence interval", 30, "Estimate uncertainty around size frequency."],
  ["size-disagreement", "BIG/SMALL model disagreement", 30, "Detect conflicting model predictions."],
  ["size-regime", "BIG/SMALL regime detection", 100, "Classify stable versus changing regimes."],
  ["size-decay", "BIG/SMALL pattern decay", 50, "Reduce stale pattern influence."],
  ["size-backtest", "BIG/SMALL rolling backtest", 100, "Test pattern performance out of sample."],
]

const colourFamilies: readonly [string, string, number, string][] = [
  ["colour-frequency", "Colour membership frequency", 20, "Count source-reported colour memberships."],
  ["colour-transition", "Colour transition matrix", 30, "Estimate membership transitions."],
  ["colour-streak", "Colour streak analysis", 30, "Measure consecutive colour memberships."],
  ["colour-pair", "Colour pair co-occurrence", 50, "Measure pairs in adjacent rounds."],
  ["colour-drift", "Colour distribution drift", 50, "Compare recent and historical memberships."],
  ["colour-markov-2", "Colour second-order Markov", 60, "Estimate transitions after two-colour contexts."],
  ["colour-markov-3", "Colour third-order Markov", 90, "Estimate transitions after three-colour contexts."],
  ["colour-ngram", "Colour n-gram discovery", 50, "Mine exact colour membership contexts."],
  ["colour-triple", "Colour triple co-occurrence", 60, "Measure adjacent triple memberships."],
  ["colour-alternation", "Colour alternation", 30, "Measure alternation after the latest context."],
  ["colour-repetition", "Colour repetition", 30, "Measure continuation after membership streaks."],
  ["colour-gap", "Colour gap analysis", 30, "Measure time since each colour appeared."],
  ["colour-recent-vs-long", "Colour recent versus long-term", 50, "Compare two window memberships."],
  ["colour-entropy", "Colour entropy", 30, "Measure membership distribution uncertainty."],
  ["colour-bayesian", "Colour Bayesian estimate", 20, "Apply Laplace smoothing to memberships."],
  ["colour-change-point", "Colour change-point", 100, "Detect membership distribution shifts."],
  ["colour-lift", "Colour pattern lift", 50, "Compare conditional membership with baseline."],
  ["colour-confidence", "Colour confidence interval", 30, "Estimate uncertainty around membership frequency."],
  ["colour-disagreement", "Colour model disagreement", 30, "Detect conflicting model memberships."],
  ["colour-decay", "Colour pattern decay", 50, "Reduce stale colour pattern influence."],
  ["colour-backtest", "Colour rolling backtest", 100, "Test membership patterns out of sample."],
]

function expandFamilies(
  category: PatternCategory,
  seeds: readonly (readonly [string, string, number, string])[],
): PatternFamilyMetadata[] {
  const variants: PatternFamilyMetadata[] = []
  for (const [baseId, name, minimumSupport, method] of seeds) {
    variants.push({
      id: `${category}-${baseId}-global`,
      name: `${name} — global`,
      category,
      inputRequirements: ["verified chronological history", "at least minimum support records"],
      minimumSupport,
      calculationMethod: method,
      failureConditions: ["insufficient verified records", "no exact context", "conflicting duplicate period"],
    })
  }
  const horizons = [5, 10, 20, 50, 100]
  for (const seed of seeds) {
    for (const horizon of horizons) {
      variants.push({
        id: `${category}-${seed[0]}-${horizon}`,
        name: `${seed[1]} — ${horizon}-round window`,
        category,
        inputRequirements: [`verified chronological history of at least ${horizon} records`],
        minimumSupport: Math.max(seed[2], horizon),
        calculationMethod: `${seed[3]} Restrict observations to the trailing ${horizon}-round window.`,
        failureConditions: ["window shorter than minimum support", "no exact context", "low or unstable support"],
      })
    }
  }
  return variants
}

export const NUMBER_PATTERN_FAMILIES = expandFamilies("number", numberFamilies)
export const SIZE_PATTERN_FAMILIES = expandFamilies("size", sizeFamilies)
export const COLOUR_PATTERN_FAMILIES = expandFamilies("colour", colourFamilies)

export const PATTERN_FAMILIES = [
  ...NUMBER_PATTERN_FAMILIES,
  ...SIZE_PATTERN_FAMILIES,
  ...COLOUR_PATTERN_FAMILIES,
]

export function evaluatePatternSupport(
  family: PatternFamilyMetadata,
  history: readonly GameResult[],
  exactContextOccurrences: number,
): { eligible: boolean; support: number; status: "VERIFIED" | "LOW SAMPLE" | "UNVERIFIED" } {
  if (history.length < family.minimumSupport || exactContextOccurrences < 2) {
    return { eligible: false, support: exactContextOccurrences, status: history.length < family.minimumSupport ? "UNVERIFIED" : "LOW SAMPLE" }
  }
  return { eligible: true, support: exactContextOccurrences, status: "VERIFIED" }
}

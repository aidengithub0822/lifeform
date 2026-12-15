// Per-muscle rank: the same personal-growth engine as the overall rank
// (see growthRank.ts), filtered to the lifts that train one muscle.
//
// A muscle ranks up when the lifts that work it get stronger than where you
// started them: more reps at the same weight, or more weight. Fixed weight
// targets are gone, so a 10 lb lateral raise that becomes 12 lb is real
// progress for shoulders, the same as a bench going from 135 to 145.

import type { MuscleGroup, ExerciseKind } from "./trainingSplits";
import type { RankTier } from "./rank";
import { computeGrowthRank, type BodyweightEntry, type ExerciseGrowth } from "./growthRank";

export interface LiftForRank {
  lift_name: string;
  weight_lb: number;
  reps: number;
  sets: number;
  logged_at: string;
  /** Warm-up sets never count toward rank — see is_warmup on the lifts table. */
  is_warmup?: boolean;
}

// The minimal shape a custom (user-typed, AI-classified) lift needs to slot
// into the rank pipeline — see src/app/api/lifts/custom/route.ts.
export interface CatalogEntryForRank {
  name: string;
  kind: ExerciseKind;
  muscles: MuscleGroup[];
}

export interface MuscleRankResult {
  muscle: MuscleGroup;
  tier: RankTier;
  /** Tier your first logs for this muscle placed you at. */
  startTier: RankTier;
  /** Growth points (see growthRank.ts). */
  points: number;
  /** Average growth across this muscle's lifts, as a fraction (0.1 = +10%). */
  averageGrowth: number;
  bestLift: { name: string; weight_lb: number; reps: number } | null;
  /** Lift with the most growth so far, for "your best progress" copy. */
  topGrowth: Pick<ExerciseGrowth, "name" | "growth" | "baseline" | "best"> | null;
  totalSetsLogged: number;
  trainingDays: number;
  /** Progress toward the next tier, 0-1 (1 = at the top tier). */
  progress: number;
  nextTier: RankTier | null;
  /** What's currently holding back the next tier, for UI copy. */
  limitingFactor: "growth" | "days" | null;
  pointsToNext: number | null;
  daysToNext: number | null;
}

export function computeMuscleRank(
  muscle: MuscleGroup,
  lifts: LiftForRank[],
  bodyweightLb: number | null,
  extraCatalog: CatalogEntryForRank[] = [],
  bodyweights: BodyweightEntry[] = []
): MuscleRankResult {
  const r = computeGrowthRank({
    lifts,
    bodyweights,
    fallbackBodyweightLb: bodyweightLb,
    extraCatalog,
    muscle,
  });
  const top = r.exercises.find((e) => e.sessions >= 2 && e.growth > 0) ?? null;
  return {
    muscle,
    tier: r.tier,
    startTier: r.startTier,
    points: r.points,
    averageGrowth: r.averageGrowth,
    bestLift: r.bestLift,
    topGrowth: top ? { name: top.name, growth: top.growth, baseline: top.baseline, best: top.best } : null,
    totalSetsLogged: r.totalSetsLogged,
    trainingDays: r.trainingDays,
    progress: r.progress,
    nextTier: r.nextTier,
    limitingFactor: r.limitingFactor,
    pointsToNext: r.pointsToNext,
    daysToNext: r.daysToNext,
  };
}

export function computeAllMuscleRanks(
  muscles: readonly MuscleGroup[],
  lifts: LiftForRank[],
  bodyweightLb: number | null,
  extraCatalog: CatalogEntryForRank[] = [],
  bodyweights: BodyweightEntry[] = []
): MuscleRankResult[] {
  return muscles.map((m) => computeMuscleRank(m, lifts, bodyweightLb, extraCatalog, bodyweights));
}

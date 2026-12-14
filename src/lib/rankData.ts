// Server-side loader for everything the growth rank needs, so /api/rank,
// /api/muscle-rank and the Coach all rank from exactly the same data.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExerciseKind, MuscleGroup } from "./trainingSplits";
import type { BodyweightEntry, GrowthCatalogEntry } from "./growthRank";
import type { LiftForRank } from "./muscleRank";

export interface GrowthRankData {
  lifts: LiftForRank[];
  bodyweights: BodyweightEntry[];
  /** Used when there are no weigh-ins: goal's current weight, then the Train quiz weight. */
  fallbackBodyweightLb: number | null;
  bodyweightSource: "progress" | "goal" | "quiz" | "default";
  extraCatalog: GrowthCatalogEntry[];
}

export async function loadGrowthRankData(supabase: SupabaseClient, userId: string): Promise<GrowthRankData> {
  const [{ data: lifts }, { data: measurements }, { data: goal }, { data: plan }, { data: customLifts }] =
    await Promise.all([
      supabase
        .from("lifts")
        .select("lift_name, weight_lb, reps, sets, logged_at, is_warmup")
        .eq("user_id", userId)
        .order("logged_at", { ascending: true })
        .limit(5000),
      supabase
        .from("measurements")
        .select("logged_at, weight_lb")
        .eq("user_id", userId)
        .not("weight_lb", "is", null)
        .order("logged_at", { ascending: true }),
      supabase.from("goals").select("current_weight_lb").eq("user_id", userId).maybeSingle(),
      supabase.from("training_plans").select("ideal_weight_lb").eq("user_id", userId).maybeSingle(),
      // RLS scopes this to approved lifts plus this user's own pending ones.
      supabase.from("custom_lifts").select("name, kind, muscles"),
    ]);

  const bodyweights = (measurements ?? []) as BodyweightEntry[];
  const goalWeight = (goal as { current_weight_lb: number | null } | null)?.current_weight_lb ?? null;
  const quizWeight = (plan as { ideal_weight_lb: number | null } | null)?.ideal_weight_lb ?? null;
  const fallbackBodyweightLb = goalWeight ?? quizWeight ?? null;
  const bodyweightSource: GrowthRankData["bodyweightSource"] =
    bodyweights.length > 0 ? "progress" : goalWeight ? "goal" : quizWeight ? "quiz" : "default";

  const extraCatalog: GrowthCatalogEntry[] = ((customLifts ?? []) as { name: string; kind: string; muscles: string[] }[]).map(
    (c) => ({ name: c.name, kind: c.kind as ExerciseKind, muscles: c.muscles as MuscleGroup[] })
  );

  return {
    lifts: (lifts ?? []) as LiftForRank[],
    bodyweights,
    fallbackBodyweightLb,
    bodyweightSource,
    extraCatalog,
  };
}

/** Latest known body weight from the loaded data, for display. */
export function latestBodyweight(data: GrowthRankData): number | null {
  const last = data.bodyweights[data.bodyweights.length - 1];
  return last?.weight_lb ?? data.fallbackBodyweightLb;
}

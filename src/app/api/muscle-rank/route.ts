import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { MUSCLE_GROUPS } from "@/lib/trainingSplits";
import { computeAllMuscleRanks } from "@/lib/muscleRank";
import { weeklyMuscleVolume } from "@/lib/hypertrophyEngine";
import { loadGrowthRankData, latestBodyweight } from "@/lib/rankData";
import type { TrainingPlan } from "@/lib/types";

// GET: per-muscle rank for every tracked muscle group, from the signed-in
// user's own growth on the lifts that train each muscle (see growthRank.ts).
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const [data, { data: plan }] = await Promise.all([
    loadGrowthRankData(supabase, user.id),
    supabase.from("training_plans").select("*").eq("user_id", user.id).maybeSingle(),
  ]);

  const trainingPlan = plan as TrainingPlan | null;
  const ranks = computeAllMuscleRanks(MUSCLE_GROUPS, data.lifts, data.fallbackBodyweightLb, data.extraCatalog, data.bodyweights);

  // The split's weekly per-muscle volume (direct + fractional secondary
  // credit) — lets the Fitness page show "this split trains it for ~X
  // sets/week" instead of only a rank badge. Null when no plan exists yet.
  const weeklyVolume = trainingPlan ? weeklyMuscleVolume(trainingPlan.split_type) : null;

  return NextResponse.json({
    ranks,
    bodyweightLb: latestBodyweight(data),
    bodyweightSource: data.bodyweightSource,
    weeklyVolume,
  });
}

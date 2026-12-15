import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rankMeta } from "@/lib/rank";
import { computeGrowthRank } from "@/lib/growthRank";
import { loadGrowthRankData } from "@/lib/rankData";

// GET /api/rank — the Fitness page's "Overall Rank" card. Rank comes only
// from personal strength growth (see growthRank.ts); food logging and XP
// play no part in it.
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const data = await loadGrowthRankData(supabase, user.id);
  const r = computeGrowthRank(data);
  const meta = rankMeta(r.tier);
  const nextMeta = r.nextTier ? rankMeta(r.nextTier) : null;
  const top = r.exercises.find((e) => e.sessions >= 2 && e.growth > 0) ?? null;

  return NextResponse.json({
    tier: r.tier,
    label: meta.label,
    color: meta.color,
    badge: meta.badge,
    startTier: r.startTier,
    startTierLabel: rankMeta(r.startTier).label,
    points: Math.round(r.points * 10) / 10,
    trainingDays: r.trainingDays,
    averageGrowthPct: Math.round(r.averageGrowth * 1000) / 10,
    topGrowth: top
      ? { name: top.name, growthPct: Math.round(top.growth * 1000) / 10, baseline: top.baseline, best: top.best }
      : null,
    progress: r.progress,
    nextTier: r.nextTier,
    nextTierLabel: nextMeta?.label ?? null,
    limitingFactor: r.limitingFactor,
    daysToNext: r.daysToNext,
  });
}

// POST /api/rank — recomputes and persists the CALLER's own rank. Reads
// through the caller's normal (RLS-scoped) session so it can only ever see
// its own data, then writes with the service-role client, the only way
// `profiles.rank` can change (see the lock_profile_admin_fields trigger).
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const data = await loadGrowthRankData(supabase, user.id);
  const { tier } = computeGrowthRank(data);

  const admin = createAdminClient();
  await admin.from("profiles").update({ rank: tier }).eq("user_id", user.id);

  const meta = rankMeta(tier);
  return NextResponse.json({ rank: tier, label: meta.label, color: meta.color });
}

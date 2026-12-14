"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, type MuscleCategory } from "@/lib/workoutCatalog";
import { LIFT_SUBSECTIONS, resolveSubsection, customLiftSubsectionKey } from "@/lib/liftBrowser";
import {
  SPLITS,
  ALL_EXERCISES,
  currentDay,
  MUSCLE_LABELS,
  type SplitExercise,
  type MuscleGroup,
  type ExerciseKind,
} from "@/lib/trainingSplits";
import { explainPrescription, type MuscleWeeklyVolume } from "@/lib/hypertrophyEngine";
import type { TrainingPlan, Lift, CustomLift } from "@/lib/types";
import XpSparkToast from "@/components/XpSparkToast";
import MuscleMapOverlay, { muscleMapColor } from "@/components/MuscleMapOverlay";
import RankCalculator from "@/components/RankCalculator";
import ExerciseStatsPanel from "@/components/ExerciseStatsPanel";
import LiftHistoryPanel from "@/components/LiftHistoryPanel";
import { rankMeta, RANK_TIERS, type RankTier } from "@/lib/rank";
import { buildTodaysWorkout, lastLoggedByExercise, type LastLogged } from "@/lib/todaysWorkout";

type Sex = "male" | "female";

interface RankSummary {
  tier: RankTier;
  label: string;
  color: string | null;
  badge: string;
  startTier: RankTier;
  startTierLabel: string;
  points: number;
  trainingDays: number;
  averageGrowthPct: number;
  topGrowth: {
    name: string;
    growthPct: number;
    baseline: { weight_lb: number; reps: number };
    best: { weight_lb: number; reps: number };
  } | null;
  progress: number;
  nextTier: RankTier | null;
  nextTierLabel: string | null;
  limitingFactor: "growth" | "days" | null;
  daysToNext: number | null;
}

interface MuscleRankApiResult {
  muscle: MuscleGroup;
  tier: RankTier;
  startTier: RankTier;
  points: number;
  averageGrowth: number;
  bestLift: { name: string; weight_lb: number; reps: number } | null;
  topGrowth: {
    name: string;
    growth: number;
    baseline: { weight_lb: number; reps: number };
    best: { weight_lb: number; reps: number };
  } | null;
  totalSetsLogged: number;
  trainingDays: number;
  progress: number;
  nextTier: RankTier | null;
  limitingFactor: "growth" | "days" | null;
  pointsToNext: number | null;
  daysToNext: number | null;
}

function formatShortDate(day: string | null): string {
  if (!day) return "last";
  const d = new Date(`${day}T12:00:00`);
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function localToday(): string {
  // en-CA formats as YYYY-MM-DD, the same shape as logged_at.
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Inline set-logging form shown under a tapped exercise row. Kept as its own
// component so each row owns its own weight/reps/sets draft state instead of
// one shared draft that would leak between rows.
function LogSetForm({
  exercise,
  onLogged,
  custom,
  last,
}: {
  exercise: SplitExercise;
  onLogged: (lift: Lift) => void;
  /** True when `exercise` is a synthesized stand-in for a custom (user-typed) lift — posts to /api/lifts/custom instead of /api/lifts. */
  custom?: boolean;
  /** The user's most recent working entry for this exercise, used to prefill the form. */
  last?: LastLogged | null;
}) {
  // Start from what you did last time on THIS exercise, so logging the same
  // weight again is one tap and beating it is a small edit.
  const [weight, setWeight] = useState(last ? String(last.weight_lb) : "");
  const [reps, setReps] = useState(last ? String(last.reps) : "");
  const [sets, setSets] = useState(String(last?.sets ?? exercise.sets));
  const [rir, setRir] = useState("");
  const [isWarmup, setIsWarmup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit() {
    setError(null);
    const weightLb = Number(weight);
    const repsN = Number(reps);
    const setsN = Number(sets);
    const rirN = rir.trim() === "" ? null : Number(rir);
    if (!Number.isFinite(weightLb) || weightLb < 0) return setError("Enter a valid weight");
    if (!Number.isInteger(repsN) || repsN <= 0) return setError("Enter a valid rep count");
    if (!Number.isInteger(setsN) || setsN <= 0) return setError("Enter a valid set count");
    if (rirN != null && (!Number.isFinite(rirN) || rirN < 0 || rirN > 10)) return setError("RIR should be between 0 and 10");

    setSaving(true);
    try {
      const res = await fetch(custom ? "/api/lifts/custom" : "/api/lifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(custom ? { name: exercise.name } : { lift_name: exercise.name }),
          weight_lb: weightLb,
          reps: repsN,
          sets: setsN,
          rir: rirN,
          is_warmup: isWarmup,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't save that lift");
        return;
      }
      setSaved(true);
      if (body.lift) onLogged(body.lift as Lift);
    } finally {
      setSaving(false);
    }
  }

  if (saved) {
    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-emerald-900/40 bg-emerald-500/10 px-3 py-2.5 text-xs font-medium text-emerald-400">
        <span>
          Logged {weight} lb × {reps} for {sets} {Number(sets) === 1 ? "set" : "sets"}
          {rir.trim() !== "" ? ` @ ${rir} RIR` : ""}
          {isWarmup ? " (warm-up)" : ""} ✓
        </span>
        <button
          onClick={() => setSaved(false)}
          className="shrink-0 rounded-full border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
        >
          Log another
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-xl border border-[#1f1f23] bg-[#0d0d0f] p-3">
      <div className="grid grid-cols-4 gap-2">
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Weight (lb)</label>
          <input
            type="number"
            inputMode="decimal"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="lb"
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Reps</label>
          <input
            type="number"
            inputMode="numeric"
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            placeholder="8"
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Sets</label>
          <input
            type="number"
            inputMode="numeric"
            value={sets}
            onChange={(e) => setSets(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">RIR</label>
          <input
            type="number"
            inputMode="numeric"
            value={rir}
            onChange={(e) => setRir(e.target.value)}
            placeholder={`${exercise.failureRir[0]}`}
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
      </div>
      {last && (
        <p className="mt-2 text-[11px] text-[#71717a]">
          Last time: {last.weight_lb} lb × {last.reps}, {last.sets} {last.sets === 1 ? "set" : "sets"}. One more rep or a little more weight counts as growth.
        </p>
      )}
      <label className="mt-2.5 flex items-center gap-2 text-xs text-[#a1a1aa]">
        <input type="checkbox" checked={isWarmup} onChange={(e) => setIsWarmup(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-500" />
        This was a warm-up set (won&apos;t count toward weekly volume or your muscle rank)
      </label>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      <button
        onClick={submit}
        disabled={saving}
        className="mt-2.5 w-full rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-black disabled:opacity-60"
      >
        {saving ? "Saving..." : "Log set"}
      </button>
    </div>
  );
}

// "Type your lift" — for an exercise that isn't in the fixed catalog. One
// submit does three things at once: logs the set, has the AI classify the
// lift (muscles + difficulty) if this is a brand-new name, and — if it's
// new — queues it on /dev for a developer to approve into everyone's
// catalog. Kept as its own small component (rather than bolted onto
// LogSetForm) since it owns an extra field (the name) and a different kind
// of success message.
function CustomLiftForm({
  onLogged,
  onCancel,
}: {
  onLogged: (
    customLift: { name: string; kind: ExerciseKind; muscles: MuscleGroup[]; status: string; difficultyNote: string | null; matchedExisting: boolean },
    lift: Lift
  ) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState("");
  const [sets, setSets] = useState("3");
  const [rir, setRir] = useState("");
  const [isWarmup, setIsWarmup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ status: string; difficultyNote: string | null; name: string; matchedExisting: boolean } | null>(
    null
  );

  async function submit() {
    setError(null);
    const trimmed = name.trim();
    const weightLb = Number(weight);
    const repsN = Number(reps);
    const setsN = Number(sets);
    const rirN = rir.trim() === "" ? null : Number(rir);
    if (!trimmed) return setError("Type the name of the lift");
    if (!Number.isFinite(weightLb) || weightLb < 0) return setError("Enter a valid weight");
    if (!Number.isInteger(repsN) || repsN <= 0) return setError("Enter a valid rep count");
    if (!Number.isInteger(setsN) || setsN <= 0) return setError("Enter a valid set count");
    if (rirN != null && (!Number.isFinite(rirN) || rirN < 0 || rirN > 10)) return setError("RIR should be between 0 and 10");

    setSaving(true);
    try {
      const res = await fetch("/api/lifts/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, weight_lb: weightLb, reps: repsN, sets: setsN, rir: rirN, is_warmup: isWarmup }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't save that lift");
        return;
      }
      setResult({
        status: body.customLift.status,
        difficultyNote: body.customLift.difficultyNote,
        name: body.customLift.name,
        matchedExisting: body.customLift.matchedExisting,
      });
      if (body.lift) onLogged(body.customLift, body.lift as Lift);
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <div className="mt-2 rounded-xl border border-emerald-900/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-300">
        {result.matchedExisting ? (
          // Already on the list (catalog or a previously-approved custom
          // lift) — just confirm it logged under its real name, no AI
          // explanation to show since none ran.
          <p className="font-medium">Logged to &ldquo;{result.name}&rdquo; ✓</p>
        ) : (
          <>
            <p className="font-medium">
              Logged &ldquo;{result.name}&rdquo; ✓{" "}
              {result.status === "pending"
                ? "— added to your lifts, and sent to the dev page for approval before it joins everyone's."
                : "— already in everyone's catalog."}
            </p>
            {result.difficultyNote && <p className="mt-1 text-emerald-300/80">{result.difficultyNote}</p>}
          </>
        )}
        <button onClick={onCancel} className="mt-2 rounded-full border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold">
          Done
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-xl border border-[#1f1f23] bg-[#0d0d0f] p-3">
      <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Exercise name</label>
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Exercise name"
        className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
      />
      <p className="mt-1.5 text-[11px] text-[#71717a]">
        Not on the list? The AI will figure out which muscle it trains and how hard it is — just this once per new name.
      </p>
      <div className="mt-2.5 grid grid-cols-4 gap-2">
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Weight (lb)</label>
          <input
            type="number"
            inputMode="decimal"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="15"
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Reps</label>
          <input
            type="number"
            inputMode="numeric"
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            placeholder="10"
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Sets</label>
          <input
            type="number"
            inputMode="numeric"
            value={sets}
            onChange={(e) => setSets(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">RIR</label>
          <input
            type="number"
            inputMode="numeric"
            value={rir}
            onChange={(e) => setRir(e.target.value)}
            placeholder="2"
            className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
      </div>
      <label className="mt-2.5 flex items-center gap-2 text-xs text-[#a1a1aa]">
        <input type="checkbox" checked={isWarmup} onChange={(e) => setIsWarmup(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-500" />
        This was a warm-up set
      </label>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      <div className="mt-2.5 flex gap-2">
        <button onClick={onCancel} className="rounded-lg border border-[#27272a] px-3 py-2 text-xs font-semibold text-zinc-300">
          Cancel
        </button>
        <button
          onClick={submit}
          disabled={saving}
          className="flex-1 rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-black disabled:opacity-60"
        >
          {saving ? "Classifying & saving..." : "Log set"}
        </button>
      </div>
    </div>
  );
}

export default function FitnessPage() {
  const [sex, setSex] = useState<Sex>("male");
  const [category, setCategory] = useState<MuscleCategory | null>(null);
  const [logged, setLogged] = useState(false);
  const [logging, setLogging] = useState(false);
  const [sparkXp, setSparkXp] = useState<number | null>(null);
  const [plan, setPlan] = useState<TrainingPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(true);
  const [openExercise, setOpenExercise] = useState<string | null>(null);
  const [loggedNames, setLoggedNames] = useState<Set<string>>(new Set());
  const [openSub, setOpenSub] = useState<string | null>(null);
  const [showToday, setShowToday] = useState(false);
  // Remembered lifts: exercise name -> recency (lower = logged more recently).
  // `history` drives the green highlight and updates live as you log;
  // `orderHistory` is what the lists are SORTED by and is only refreshed when
  // you open a section, so a row never jumps out from under your finger.
  const [history, setHistory] = useState<Map<string, number>>(new Map());
  const [orderHistory, setOrderHistory] = useState<Map<string, number>>(new Map());
  const [muscleRanks, setMuscleRanks] = useState<MuscleRankApiResult[] | null>(null);
  const [weeklyVolume, setWeeklyVolume] = useState<Record<MuscleGroup, MuscleWeeklyVolume> | null>(null);
  const [infoExercise, setInfoExercise] = useState<string | null>(null);
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup | null>(null);
  const [rankSummary, setRankSummary] = useState<RankSummary | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [showLifts, setShowLifts] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [bodyweightLb, setBodyweightLb] = useState<number | null>(null);
  // Custom (user-typed, AI-classified) lifts visible to this account —
  // everyone's approved ones plus this user's own still-pending submissions.
  // Fetched once on mount; a freshly-logged new one is appended locally so
  // it shows up immediately without a round trip.
  const [customLifts, setCustomLifts] = useState<CustomLift[]>([]);
  // Full lift history (newest first) — feeds "last time" prefills and the
  // history-based Today's workout.
  const [liftHistory, setLiftHistory] = useState<Lift[]>([]);
  const [showCustomForm, setShowCustomForm] = useState(false);

  useEffect(() => {

    (async () => {
      const res = await fetch("/api/training-plan");
      if (res.ok) {
        const body = await res.json();
        setPlan(body.plan);
      }
      setPlanLoading(false);
    })();
    refreshMuscleRanks();
    refreshRankSummary();
    loadHistory();
    loadCustomLifts();

    // Default the body-view toggle to whatever the user told onboarding
    // (Set your targets -> Sex) rather than always starting on "male" — the
    // toggle still lets them switch manually, this only sets the default.
    (async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("goals")
        .select("sex")
        .eq("user_id", user.id)
        .maybeSingle<{ sex: string | null }>();
      if (data?.sex === "female") setSex("female");
    })();
  }, []);

  async function loadHistory() {
    try {
      const res = await fetch("/api/lifts?limit=1000");
      if (!res.ok) return;
      const body = await res.json();
      const map = new Map<string, number>();
      // The API returns newest first, so a name's first appearance is its latest log.
      for (const l of (body.lifts ?? []) as Lift[]) {
        if (!map.has(l.lift_name)) map.set(l.lift_name, map.size);
      }
      setLiftHistory((body.lifts ?? []) as Lift[]);
      setHistory(map);
      setOrderHistory(map);
    } catch {
      // Highlighting is a nicety — the lists still work without it.
    }
  }

  async function loadCustomLifts() {
    try {
      const res = await fetch("/api/lifts/custom");
      if (!res.ok) return;
      const body = await res.json();
      setCustomLifts((body.items ?? []) as CustomLift[]);
    } catch {
      // The "type your lift" shortcut still works without this — it just
      // won't show previously-added custom lifts as browsable rows yet.
    }
  }

  // Turns a custom-lift row into the minimal SplitExercise shape LogSetForm
  // needs to render a row — only `kind`/`muscles`/`name` are ever read for a
  // custom lift's logic; the rest are display-only placeholders.
  function customLiftAsExercise(c: CustomLift): SplitExercise {
    return {
      name: c.name,
      kind: c.kind as ExerciseKind,
      sets: 3,
      repRange: "8-12",
      repRangeMin: 8,
      repRangeMax: 12,
      cue: "",
      muscles: c.muscles as MuscleGroup[],
      muscleShares: [],
      stability: "moderate",
      fatigueCost: "moderate",
      lengthenedLoading: false,
      failureRir: [1, 3],
      progressionFriendly: true,
      equipment: "dumbbell",
    };
  }

  async function refreshMuscleRanks() {
    const res = await fetch("/api/muscle-rank");
    if (res.ok) {
      const body = await res.json();
      setMuscleRanks(body.ranks);
      if (typeof body.bodyweightLb === "number") setBodyweightLb(body.bodyweightLb);
      if (body.weeklyVolume) setWeeklyVolume(body.weeklyVolume);
    }
  }

  async function refreshRankSummary() {
    const res = await fetch("/api/rank");
    if (res.ok) setRankSummary(await res.json());
  }

  const split = plan ? SPLITS[plan.split_type] : null;
  const day = plan ? currentDay(plan.split_type, plan.day_index) : null;

  const lastByExercise = lastLoggedByExercise(liftHistory);
  const exerciseByName = new Map<string, SplitExercise>(ALL_EXERCISES.map((e) => [e.name, e]));
  for (const c of customLifts) if (!exerciseByName.has(c.name)) exerciseByName.set(c.name, customLiftAsExercise(c));
  const todaysWorkout = buildTodaysWorkout({ plannedDay: day, lifts: liftHistory, exerciseByName, today: localToday() });

  const ranksByMuscle: Partial<Record<MuscleGroup, RankTier>> = {};
  for (const r of muscleRanks ?? []) ranksByMuscle[r.muscle] = r.tier;
  const selectedRank = muscleRanks?.find((r) => r.muscle === selectedMuscle) ?? null;

  function markLogged(exerciseName: string, lift?: Lift) {
    setLoggedNames((prev) => new Set(prev).add(exerciseName));
    if (lift) setLiftHistory((prev) => [lift, ...prev]);
    setHistory((prev) => {
      const next = new Map(prev);
      let min = 0;
      for (const v of next.values()) min = Math.min(min, v);
      next.set(exerciseName, min - 1);
      return next;
    });
    // The set that was just logged may have moved this muscle's rank —
    // refresh so the map reflects it without a full page reload, and save
    // the overall rank so the name tag elsewhere in the app keeps up.
    refreshMuscleRanks();
    fetch("/api/rank", { method: "POST" })
      .catch(() => {})
      .finally(() => refreshRankSummary());
  }

  async function logWorkout() {
    setLogging(true);
    try {
      const res = await fetch("/api/workouts", { method: "POST" });
      if (res.ok) {
        const body = await res.json();
        setLogged(true);
        if (body.spark) setSparkXp(body.spark.xpEarned);
      }
      // Advance the split's day rotation regardless of whether today was
      // already checked in — it's the "I finished this day" signal.
      if (plan) fetch("/api/training-plan", { method: "PATCH" }).catch(() => {});
    } finally {
      setLogging(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-5 py-8">
      <XpSparkToast xp={sparkXp} onDone={() => setSparkXp(null)} />
      <Link href="/" className="text-sm font-medium text-emerald-400">
        ← Back
      </Link>
      <h1 className="mt-2 text-2xl font-bold">Fitness</h1>
      <p className="mt-1 text-sm text-zinc-400">Pick a muscle group to see what to train today.</p>

      {rankSummary && (
        <div
          className="mt-5 rounded-2xl border p-4"
          style={{
            borderColor: `${rankSummary.color ?? "#3f3f46"}55`,
            background: `linear-gradient(135deg, ${rankSummary.color ?? "#3f3f46"}22, #111113)`,
            boxShadow: `0 0 24px -8px ${rankSummary.color ?? "#3f3f46"}66`,
          }}
        >
          <div className="flex items-center gap-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={rankSummary.badge} alt="" className="h-14 w-14 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#a1a1aa]">Overall Rank</p>
              <p className="truncate text-xl font-extrabold uppercase tracking-tight" style={{ color: rankSummary.color ?? "#f4f4f5" }}>
                {rankSummary.label}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#a1a1aa]">
                <span>
                  <span className="font-semibold text-[#e4e4e7]">Growth</span>{" "}
                  {rankSummary.averageGrowthPct > 0 ? `+${rankSummary.averageGrowthPct}%` : "0%"}
                </span>
                <span>
                  <span className="font-semibold text-[#e4e4e7]">Training days</span> {rankSummary.trainingDays}
                </span>
                {rankSummary.nextTier && (
                  <span>
                    <span className="font-semibold text-[#e4e4e7]">Rank progress</span> {Math.round(rankSummary.progress * 100)}%
                  </span>
                )}
              </div>
            </div>
          </div>
          {rankSummary.nextTier ? (
            <>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#1f1f23]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.max(4, rankSummary.progress * 100)}%`, backgroundColor: rankSummary.color ?? "#71717a" }}
                />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[#a1a1aa]">
                {rankSummary.limitingFactor === "days" && rankSummary.daysToNext
                  ? `${rankSummary.daysToNext} more training day${rankSummary.daysToNext === 1 ? "" : "s"} to reach ${rankSummary.nextTierLabel}.`
                  : `Beat any of your past numbers by a rep or a few pounds to move toward ${rankSummary.nextTierLabel}.`}
                {rankSummary.topGrowth
                  ? ` Best progress: ${rankSummary.topGrowth.name}, ${rankSummary.topGrowth.baseline.weight_lb}×${rankSummary.topGrowth.baseline.reps} → ${rankSummary.topGrowth.best.weight_lb}×${rankSummary.topGrowth.best.reps} (+${rankSummary.topGrowth.growthPct}%).`
                  : ""}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[#71717a]">Top tier reached</p>
          )}
        </div>
      )}

      <div className="mt-3 flex gap-2.5">
        <button
          onClick={() => setShowStats(true)}
          className="flex flex-1 items-center justify-center gap-2 rounded-full border border-[#1f1f23] bg-[#111113] py-2.5 text-xs font-semibold text-[#e4e4e7]"
        >
          📊 Exercise Stats
        </button>
        <button
          onClick={() => setShowCalculator(true)}
          className="flex flex-1 items-center justify-center gap-2 rounded-full border border-[#1f1f23] bg-[#111113] py-2.5 text-xs font-semibold text-[#e4e4e7]"
        >
          🧮 Rank Calculator
        </button>
      </div>
      <button
        onClick={() => setShowLifts(true)}
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-full border border-[#1f1f23] bg-[#111113] py-2.5 text-xs font-semibold text-[#e4e4e7]"
      >
        🏋️ My lifts — edit or delete
      </button>

      <p className="mt-6 text-xs text-[#71717a]">
        Each muscle is colored by its own rank, from how much stronger you&apos;ve gotten on the lifts that train it since you started. Tap a muscle for details.
      </p>
      <MuscleMapOverlay sex={sex} ranks={ranksByMuscle} onSelect={(m) => setSelectedMuscle(m === selectedMuscle ? null : m)} />

      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5">
        {RANK_TIERS.filter((t) => t.tier !== "newbie").map((t) => (
          <div key={t.tier} className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: muscleMapColor(t.tier) }} />
            <span className="text-[10px] font-medium text-[#71717a]">{t.label}</span>
          </div>
        ))}
      </div>

      {selectedRank && (
        <div className="mt-3 rounded-2xl border border-[#1f1f23] bg-[#111113] p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#f4f4f5]">{MUSCLE_LABELS[selectedRank.muscle]}</span>
            <div className="flex items-center gap-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={rankMeta(selectedRank.tier).badge} alt="" className="h-7 w-7" />
              <span className="text-xs font-bold uppercase tracking-wide" style={{ color: rankMeta(selectedRank.tier).color ?? "#a1a1aa" }}>
                {rankMeta(selectedRank.tier).label}
              </span>
            </div>
          </div>
          {selectedRank.topGrowth ? (
            <p className="mt-1.5 text-xs text-[#a1a1aa]">
              Best progress: {selectedRank.topGrowth.name}, {selectedRank.topGrowth.baseline.weight_lb}lb × {selectedRank.topGrowth.baseline.reps} →{" "}
              {selectedRank.topGrowth.best.weight_lb}lb × {selectedRank.topGrowth.best.reps} (+{Math.round(selectedRank.topGrowth.growth * 1000) / 10}%)
            </p>
          ) : selectedRank.bestLift ? (
            <p className="mt-1.5 text-xs text-[#a1a1aa]">
              Starting point: {selectedRank.bestLift.name} — {selectedRank.bestLift.weight_lb}lb × {selectedRank.bestLift.reps}. Log it again on
              another day to start tracking growth.
            </p>
          ) : selectedRank.totalSetsLogged > 0 ? (
            <p className="mt-1.5 text-xs text-[#a1a1aa]">{selectedRank.totalSetsLogged} sets logged so far — keep going to rank up.</p>
          ) : (
            <p className="mt-1.5 text-xs text-[#71717a]">No sets logged for this muscle yet.</p>
          )}
          {weeklyVolume?.[selectedRank.muscle] && (
            <p className="mt-1.5 text-[11px] text-[#71717a]">
              This split trains it for ~{Math.round(weeklyVolume[selectedRank.muscle].total * 10) / 10} direct + secondary working sets/week
              (~{Math.round(weeklyVolume[selectedRank.muscle].direct * 10) / 10} direct).
            </p>
          )}

          {selectedRank.nextTier ? (
            <div className="mt-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#71717a]">
                  Progress to {rankMeta(selectedRank.nextTier).label}
                </span>
                <span className="text-[10px] font-semibold text-[#a1a1aa]">{Math.round(selectedRank.progress * 100)}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#1f1f23]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(4, selectedRank.progress * 100)}%`,
                    backgroundColor: rankMeta(selectedRank.nextTier).color ?? "#71717a",
                  }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[#71717a]">
                {selectedRank.limitingFactor === "days" && selectedRank.daysToNext
                  ? `${selectedRank.daysToNext} more day${selectedRank.daysToNext === 1 ? "" : "s"} training this muscle to rank up.`
                  : selectedRank.limitingFactor === "growth"
                    ? "Add a rep or a little weight on any lift for this muscle to rank up."
                    : "Keep training consistently to rank up."}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[#71717a]">Top tier reached</p>
          )}
        </div>
      )}

      {!muscleRanks && (
        <p className="mt-3 text-center text-xs text-[#52525b]">Loading muscle ranks…</p>
      )}

      <section className="mt-8">
        <h2 className="text-sm font-semibold text-zinc-200">Log a lift</h2>
        <p className="mt-0.5 text-xs text-[#71717a]">Pick a muscle group, then a muscle, then tap an exercise to log it.</p>

        <div className="mt-3 overflow-hidden rounded-2xl border border-dashed border-emerald-500/40 bg-emerald-500/[0.06]">
          {showCustomForm ? (
            <div className="px-4 py-3.5">
              <CustomLiftForm
                onLogged={(customLift, lift) => {
                  setCustomLifts((prev) => {
                    if (prev.some((c) => c.name.toLowerCase() === customLift.name.toLowerCase())) return prev;
                    return [
                      ...prev,
                      {
                        id: lift.id,
                        name: customLift.name,
                        normalized_name: customLift.name.toLowerCase(),
                        kind: customLift.kind,
                        muscles: customLift.muscles,
                        difficulty_note: customLift.difficultyNote,
                        status: customLift.status as CustomLift["status"],
                        created_by: lift.user_id,
                        created_by_username: null,
                        reviewed_by: null,
                        reviewed_at: null,
                        created_at: lift.logged_at,
                      },
                    ];
                  });
                  markLogged(customLift.name);
                }}
                onCancel={() => setShowCustomForm(false)}
              />
            </div>
          ) : (
            <button
              onClick={() => setShowCustomForm(true)}
              className="animate-[lf-breathe_2.6s_ease-in-out_infinite] flex w-full items-center justify-center gap-2 px-4 py-3.5 text-center text-sm font-semibold text-emerald-300"
            >
              ＋ Can&apos;t find your lift? Type it in
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              onClick={() => {
                setCategory(category === c.key ? null : c.key);
                setOpenSub(null);
                setOpenExercise(null);
                setOrderHistory(history);
              }}
              className={`flex flex-col items-center gap-1 rounded-2xl border px-2 py-3.5 text-center active:scale-[0.97] ${
                category === c.key ? "border-emerald-500 bg-emerald-500/10" : "border-zinc-800 bg-zinc-900"
              }`}
            >
              <span className="text-xl">{c.icon}</span>
              <span className="text-xs font-semibold text-zinc-200">{c.label}</span>
            </button>
          ))}
        </div>

        {category && (
          <div className="mt-4 space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#71717a]">
              {CATEGORIES.find((c) => c.key === category)?.label}
            </p>
            {LIFT_SUBSECTIONS[category].map((sub) => {
              const subKey = `${category}:${sub.key}`;
              const isSubOpen = openSub === subKey;
              // Custom (typed-in, AI-classified) lifts that belong in THIS
              // sub-section — placed here by muscle, same as a catalog
              // exercise, never in a separate bucket. Still pending (not
              // yet dev-approved) is tracked per-name below so it can be
              // outlined white: visible only to the person who typed it,
              // until approval makes it look just like everything else.
              const customHere = customLifts.filter(
                (c) => customLiftSubsectionKey(category, c.muscles as MuscleGroup[]) === sub.key
              );
              const pendingCustomNames = new Set(customHere.filter((c) => c.status === "pending").map((c) => c.name));
              // Lifts you've logged before float to the top (most recent first),
              // then everything else in the catalog's own order.
              const exercises = [...resolveSubsection(sub), ...customHere.map(customLiftAsExercise)]
                .map((exercise, idx) => ({ exercise, idx }))
                .sort((a, b) => {
                  const ra = orderHistory.get(a.exercise.name);
                  const rb = orderHistory.get(b.exercise.name);
                  if (ra !== undefined && rb !== undefined) return ra - rb;
                  if (ra !== undefined) return -1;
                  if (rb !== undefined) return 1;
                  return a.idx - b.idx;
                })
                .map((x) => x.exercise);
              const rememberedCount = exercises.filter((e) => history.has(e.name)).length;
              return (
                <div key={subKey} className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                  <button
                    onClick={() => {
                      setOpenSub(isSubOpen ? null : subKey);
                      setOpenExercise(null);
                      setOrderHistory(history);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-100">{sub.label}</p>
                      <p className="mt-0.5 text-[11px] text-[#71717a]">
                        {exercises.length} exercises
                        {rememberedCount > 0 && <span className="text-emerald-400"> · {rememberedCount} logged before</span>}
                      </p>
                    </div>
                    <span className="shrink-0 text-[#52525b]">{isSubOpen ? "︿" : "﹀"}</span>
                  </button>
                  {isSubOpen && (
                    <div className="border-t border-zinc-800 px-4 pb-1">
                      {exercises.map((exercise) => {
                        const key = `${subKey}:${exercise.name}`;
                        const isOpen = openExercise === key;
                        const isLogged = loggedNames.has(exercise.name);
                        const remembered = history.has(exercise.name);
                        const isCustom = customHere.some((c) => c.name === exercise.name);
                        const isPendingCustom = pendingCustomNames.has(exercise.name);
                        return (
                          <div
                            key={key}
                            className={`border-b border-[#1a1a1d] last:border-0 ${
                              isPendingCustom
                                ? "-mx-4 rounded-lg border border-white/70 px-[14px] py-3"
                                : remembered
                                  ? "-mx-4 border-l-2 border-l-emerald-500/60 bg-emerald-500/[0.07] px-[14px] py-3"
                                  : "py-3"
                            }`}
                          >
                            <button
                              onClick={() => setOpenExercise(isOpen ? null : key)}
                              className="flex w-full items-center gap-2 text-left"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-[#f4f4f5]">{exercise.name}</p>
                                {isCustom ? (
                                  <p className="mt-0.5 text-xs text-[#71717a]">
                                    {isPendingCustom ? "Pending dev approval — visible only to you" : "Typed in"}
                                  </p>
                                ) : (
                                  <p className="mt-0.5 text-xs text-[#71717a]">
                                    {exercise.sets} working {exercise.sets === 1 ? "set" : "sets"} · {exercise.repRangeMin}-{exercise.repRangeMax} reps ·{" "}
                                    {exercise.failureRir[0]}-{exercise.failureRir[1]} RIR
                                  </p>
                                )}
                              </div>
                              {isLogged && <span className="shrink-0 text-xs font-medium text-emerald-400">Logged ✓</span>}
                              <span className="shrink-0 text-[#3f3f46]">{isOpen ? "︿" : "﹀"}</span>
                            </button>
                            {isOpen && (
                              <LogSetForm
                                  exercise={exercise}
                                  custom={isCustom}
                                  last={lastByExercise.get(exercise.name) ?? null}
                                  onLogged={(lift) => markLogged(exercise.name, lift)}
                                />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            <button
              onClick={logWorkout}
              disabled={logging || logged}
              className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-black disabled:opacity-60"
            >
              {logged ? "Logged for today ✓" : logging ? "Logging..." : "I trained today"}
            </button>
          </div>
        )}
      </section>

      {!planLoading && todaysWorkout.items.length > 0 && (plan || todaysWorkout.source === "history") && (
        <div className="mt-6">
          <button
            onClick={() => setShowToday((v) => !v)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#1f1f23] bg-[#111113] px-4 py-3.5 text-left"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#e4e4e7]">Today&apos;s workout</p>
              <p className="mt-0.5 text-xs text-[#71717a]">
                {todaysWorkout.source === "history"
                  ? `${todaysWorkout.label} · like your ${formatShortDate(todaysWorkout.basedOn)} session · ${todaysWorkout.items.length} exercises`
                  : `${split?.label ?? "Your split"} · ${todaysWorkout.label} · ${todaysWorkout.items.length} exercises`}
              </p>
            </div>
            <span className="shrink-0 text-[#52525b]">{showToday ? "︿" : "﹀"}</span>
          </button>

          {showToday && (
            <div className="mt-2 rounded-2xl border border-[#1f1f23] bg-[#0d0d0f] px-4 pb-4">
              {todaysWorkout.items.map(({ exercise, last, recommended }) => {
                const key = `today:${exercise.name}`;
                const isOpen = openExercise === key;
                const isLogged = loggedNames.has(exercise.name);
                const copy = plan ? explainPrescription(exercise, plan.split_type, exercise.muscles[0]) : null;
                const infoOpen = infoExercise === exercise.name;
                const isCustom = !ALL_EXERCISES.some((e) => e.name === exercise.name);
                return (
                  <div key={exercise.name} className="border-b border-[#1a1a1d] py-3 last:border-0">
                    <button
                      onClick={() => setOpenExercise(isOpen ? null : key)}
                      className="flex w-full items-center gap-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#f4f4f5]">
                          {exercise.name}
                          {recommended && (
                            <span className="ml-1.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                              Try this
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-[#71717a]">
                          {last
                            ? `Last time ${last.weight_lb} lb × ${last.reps}, ${last.sets} ${last.sets === 1 ? "set" : "sets"}`
                            : recommended
                              ? "New for you: pick a light weight and find your starting point"
                              : copy
                                ? `${copy.setsLabel} · ${copy.repsLabel} · ${copy.rirLabel}`
                                : exercise.repRange}
                        </p>
                      </div>
                      {isLogged && <span className="shrink-0 text-xs font-medium text-emerald-400">Logged ✓</span>}
                      <span className="shrink-0 text-[11px] capitalize text-[#52525b]">{exercise.muscles[0]}</span>
                      <span className="shrink-0 text-[#3f3f46]">{isOpen ? "︿" : "﹀"}</span>
                    </button>
                    {copy && (
                      <button
                        onClick={() => setInfoExercise(infoOpen ? null : exercise.name)}
                        className="mt-1.5 text-[11px] font-medium text-emerald-400/80"
                      >
                        {infoOpen ? "Hide" : "Why only this much?"} ⓘ
                      </button>
                    )}
                    {copy && infoOpen && (
                      <div className="mt-1.5 rounded-lg border border-[#1f1f23] bg-[#111113] p-2.5 text-[11px] leading-relaxed text-[#a1a1aa]">
                        <p>{copy.volumeExplanation}</p>
                        <p className="mt-1.5">{copy.effortCue}</p>
                        {exercise.lengthenedLoading && exercise.lengthenedNote && <p className="mt-1.5">{exercise.lengthenedNote}</p>}
                      </div>
                    )}
                    {isOpen && (
                      <LogSetForm
                        exercise={exercise}
                        custom={isCustom}
                        last={last}
                        onLogged={(lift) => markLogged(exercise.name, lift)}
                      />
                    )}
                  </div>
                );
              })}
              <button
                onClick={logWorkout}
                disabled={logging || logged}
                className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-black disabled:opacity-60"
              >
                {logged ? "Logged for today ✓" : logging ? "Logging..." : "I trained today"}
              </button>
            </div>
          )}
        </div>
      )}

      {!planLoading && !plan && (
        <Link
          href="/train/setup"
          className="mt-6 flex items-center justify-between rounded-2xl border border-[#1f1f23] bg-[#111113] px-4 py-3.5"
        >
          <span className="text-sm font-medium text-[#e4e4e7]">Set up your training split to see today&apos;s workout</span>
          <span className="text-[#71717a]">›</span>
        </Link>
      )}

      {showStats && muscleRanks && (
        <ExerciseStatsPanel
          rows={muscleRanks.map((r) => ({ muscle: r.muscle, tier: r.tier, bestLift: r.bestLift, totalSetsLogged: r.totalSetsLogged }))}
          totalSetsLogged={
            liftHistory.length > 0
              ? liftHistory.filter((l) => !l.is_warmup).reduce((sum, l) => sum + (l.sets > 0 ? l.sets : 1), 0)
              : undefined
          }
          onClose={() => setShowStats(false)}
        />
      )}
      {showLifts && (
        <LiftHistoryPanel
          onClose={() => setShowLifts(false)}
          onChanged={() => {
            refreshMuscleRanks();
            refreshRankSummary();
            loadHistory();
          }}
        />
      )}
      {showCalculator && (
        <RankCalculator defaultBodyweightLb={bodyweightLb} history={liftHistory} onClose={() => setShowCalculator(false)} />
      )}
    </div>
  );
}

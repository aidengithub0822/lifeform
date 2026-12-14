// "Today's workout" built from what the user actually does, not only from
// the static split.
//
// The app looks back over recent training days, groups them into the kinds
// of session the user really runs (an upper-body day, a back-and-biceps day,
// legs, ...), and picks the one that fits today:
//
//   1. If they've already logged something today, it's that kind of day.
//   2. Otherwise, if their split says what today should be and they've done
//      a day like that before, it's that.
//   3. Otherwise it's the kind of day they did longest ago (next in their
//      own rotation).
//
// The workout is the lifts from the most recent day of that kind, with the
// weight and reps they used last time, plus at most one suggested lift for
// those same muscles that they haven't done yet. With no usable history it
// falls back to the split's planned day. Pure logic, no I/O.

import { ALL_EXERCISES, MUSCLE_LABELS, type MuscleGroup, type SplitDay, type SplitExercise } from "./trainingSplits";

export interface WorkoutHistoryLift {
  lift_name: string;
  weight_lb: number;
  reps: number;
  sets: number;
  logged_at: string;
  is_warmup?: boolean | null;
}

export interface LastLogged {
  weight_lb: number;
  reps: number;
  sets: number;
  logged_at: string;
}

export interface TodaysWorkoutItem {
  exercise: SplitExercise;
  last: LastLogged | null;
  /** The one suggested lift the user hasn't done before. */
  recommended: boolean;
}

export interface TodaysWorkout {
  source: "history" | "plan";
  /** The past day this workout is copied from (history only). */
  basedOn: string | null;
  label: string;
  items: TodaysWorkoutItem[];
}

const LOOKBACK_DAYS = 35;
const SAME_KIND = 0.5;

/** Most recent working (non-warm-up) entry per exercise. Lifts may be in any order. */
export function lastLoggedByExercise(lifts: WorkoutHistoryLift[]): Map<string, LastLogged> {
  const map = new Map<string, LastLogged>();
  for (const l of lifts) {
    if (l.is_warmup) continue;
    const prev = map.get(l.lift_name);
    if (!prev || l.logged_at.slice(0, 10) > prev.logged_at.slice(0, 10)) {
      map.set(l.lift_name, { weight_lb: l.weight_lb, reps: l.reps, sets: l.sets, logged_at: l.logged_at.slice(0, 10) });
    }
  }
  return map;
}

function similarity(a: Set<MuscleGroup>, b: Set<MuscleGroup>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const m of a) if (b.has(m)) inter++;
  return inter / (a.size + b.size - inter);
}

function daysAgo(day: string, today: string): number {
  return Math.round((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${day}T00:00:00Z`).getTime()) / 86400000);
}

const UPPER: MuscleGroup[] = ["chest", "back", "shoulders", "biceps", "triceps", "traps", "forearms"];
const LOWER: MuscleGroup[] = ["quads", "hamstrings", "glutes", "calves"];

/** A plain name for a session from the muscles it trains, e.g. "Back & biceps" or "Upper body". */
export function sessionLabel(muscleCounts: Map<MuscleGroup, number>): string {
  const muscles = [...muscleCounts.keys()].filter((m) => m !== "abs");
  const upper = muscles.filter((m) => UPPER.includes(m));
  const lower = muscles.filter((m) => LOWER.includes(m));
  if (upper.length >= 3 && lower.length >= 2) return "Full body";
  if (upper.length >= 4 && lower.length === 0) return "Upper body";
  if (lower.length >= 2 && upper.length === 0) return "Lower body";
  const top = [...muscleCounts.entries()]
    .filter(([m]) => m !== "abs" || muscles.length === 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([m]) => MUSCLE_LABELS[m].toLowerCase());
  if (top.length === 0) return "Workout";
  const text = top.join(" & ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

interface PastDay {
  day: string;
  /** Lift names in the order they were first logged that day. */
  names: string[];
  setsByName: Map<string, number>;
  muscles: Set<MuscleGroup>;
  muscleCounts: Map<MuscleGroup, number>;
}

export function buildTodaysWorkout(opts: {
  plannedDay: SplitDay | null;
  /** Logged lifts, any order. */
  lifts: WorkoutHistoryLift[];
  /** Exercise lookup, including the user's custom lifts. */
  exerciseByName: Map<string, SplitExercise>;
  /** Today's date, YYYY-MM-DD in the user's time zone. */
  today: string;
}): TodaysWorkout {
  const { plannedDay, lifts, exerciseByName, today } = opts;
  const last = lastLoggedByExercise(lifts);
  const everLogged = new Set(lifts.map((l) => l.lift_name));

  // Group working sets into days. The API's order within a day isn't
  // guaranteed, so names keep the order they appear in the input.
  const byDay = new Map<string, PastDay>();
  for (const l of lifts) {
    if (l.is_warmup) continue;
    const exercise = exerciseByName.get(l.lift_name);
    if (!exercise) continue;
    const day = l.logged_at.slice(0, 10);
    const ago = daysAgo(day, today);
    if (ago < 0 || ago > LOOKBACK_DAYS) continue;
    const d =
      byDay.get(day) ??
      ({ day, names: [], setsByName: new Map(), muscles: new Set(), muscleCounts: new Map() } as PastDay);
    if (!d.setsByName.has(l.lift_name)) {
      d.names.push(l.lift_name);
      const primary = exercise.muscles[0];
      if (primary) {
        d.muscles.add(primary);
        d.muscleCounts.set(primary, (d.muscleCounts.get(primary) ?? 0) + 1);
      }
    }
    d.setsByName.set(l.lift_name, (d.setsByName.get(l.lift_name) ?? 0) + (l.sets > 0 ? l.sets : 1));
    byDay.set(day, d);
  }

  const todayLogs = byDay.get(today) ?? null;
  const past = [...byDay.values()].filter((d) => d.day !== today).sort((a, b) => b.day.localeCompare(a.day));

  const planFallback = (): TodaysWorkout => ({
    source: "plan",
    basedOn: null,
    label: plannedDay?.label ?? "Workout",
    items: (plannedDay?.exercises ?? []).map((exercise) => ({ exercise, last: last.get(exercise.name) ?? null, recommended: false })),
  });
  if (past.length === 0) return planFallback();

  // Group past days into kinds of session; each kind is keyed by its most recent day.
  const kinds: { latest: PastDay; lastSeen: string; count: number }[] = [];
  for (const d of past) {
    const kind = kinds.find((k) => similarity(k.latest.muscles, d.muscles) >= SAME_KIND);
    if (kind) kind.count++;
    else kinds.push({ latest: d, lastSeen: d.day, count: 1 });
  }
  // A one-off day shouldn't steer the rotation when there's a real pattern.
  const regular = kinds.some((k) => k.count >= 2) ? kinds.filter((k) => k.count >= 2) : kinds;

  let chosen: PastDay | null = null;
  if (todayLogs) {
    chosen = past.find((d) => similarity(d.muscles, todayLogs.muscles) >= SAME_KIND) ?? null;
  }
  if (!chosen && plannedDay) {
    const plannedMuscles = new Set(plannedDay.exercises.map((e) => e.muscles[0]).filter(Boolean));
    chosen = past.find((d) => similarity(d.muscles, plannedMuscles) >= SAME_KIND) ?? null;
  }
  if (!chosen && !todayLogs) {
    // Next in their own rotation: the kind of day done longest ago.
    chosen = [...regular].sort((a, b) => a.lastSeen.localeCompare(b.lastSeen))[0]?.latest ?? null;
  }
  if (!chosen) return planFallback();

  const items: TodaysWorkoutItem[] = chosen.names.map((name) => {
    const base = exerciseByName.get(name)!;
    return {
      exercise: { ...base, sets: chosen.setsByName.get(name) ?? base.sets },
      last: last.get(name) ?? null,
      recommended: false,
    };
  });

  // One lift for these muscles they haven't tried yet. The least-covered
  // muscle in the session gets it; the planned split day's choices come
  // first, then the catalog. Core work is skipped.
  const coverage = [...chosen.muscleCounts.entries()].filter(([m]) => m !== "abs").sort((a, b) => a[1] - b[1]);
  const candidates = [...(plannedDay?.exercises ?? []), ...ALL_EXERCISES];
  for (const [muscle] of coverage) {
    const pick = candidates.find(
      (e) => e.muscles[0] === muscle && e.kind !== "core" && !everLogged.has(e.name) && !chosen.setsByName.has(e.name)
    );
    if (pick) {
      items.push({ exercise: pick, last: null, recommended: true });
      break;
    }
  }

  return { source: "history", basedOn: chosen.day, label: sessionLabel(chosen.muscleCounts), items };
}

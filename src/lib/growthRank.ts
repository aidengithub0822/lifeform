// Personal-growth rank engine — pure logic, no I/O.
//
// WHY THIS EXISTS: the old rank asked for fixed numbers (a 135 bench for
// Bronze, 185 for Silver, ...) plus account age and streak XP. That meant a
// lighter or newer lifter could train hard for months and never leave
// Bronze, and food logging (which feeds XP) leaked into a fitness rank.
//
// HOW IT WORKS NOW:
//
// 1. Your starting point. The first day you log an exercise is its baseline.
//    Every later session is compared to that baseline, so you only ever
//    compete with yourself.
//
// 2. Growth = more weight OR more reps. Each session's best set becomes an
//    estimated one-rep max (Epley: weight x (1 + reps/30)), so 135x8 -> 135x9
//    is ~+2.6% and 135x8 -> 140x8 is ~+3.7%. Small improvements always count.
//
// 3. Body weight is respected. Growth is measured two ways, absolute
//    strength and strength per pound of body weight, and the better one
//    counts. Someone cutting who loses a little strength while dropping
//    body weight still shows growth; someone bulking gets credit for raw
//    strength.
//
// 4. Your rank never drops from a bad day. Growth uses your best session
//    since your baseline, not your latest one.
//
// 5. Already-strong users start higher. Your FIRST logs are compared to an
//    exercise-specific strength standard relative to your body weight (a
//    20 lb lateral raise is strong; a 20 lb bench is not). A strong start
//    places you as high as Platinum. Because strength is judged per pound
//    of body weight, carrying extra weight lowers the starting tier for the
//    same lifts. Above that starting tier you climb only from your own
//    growth, and the higher you start the smaller each step is, since
//    experienced lifters progress slowly.
//
// 6. Consistency. Each tier also needs a number of distinct training days,
//    so one great week can't jump you several tiers.
//
// 7. Plausibility. Counted growth per exercise is capped at a realistic
//    rate for the time elapsed, so a typo can't hand out a huge rank-up.

import { ALL_EXERCISES, type ExerciseKind, type MuscleGroup } from "./trainingSplits";
import { RANK_TIERS, type RankTier } from "./rank";

export interface GrowthLift {
  lift_name: string;
  weight_lb: number;
  reps: number;
  sets?: number | null;
  logged_at: string;
  is_warmup?: boolean | null;
}

export interface BodyweightEntry {
  logged_at: string;
  weight_lb: number | null;
}

export interface GrowthCatalogEntry {
  name: string;
  kind: ExerciseKind;
  muscles: MuscleGroup[];
}

// ---- Exercise standards --------------------------------------------------
//
// "Clearly strong" estimated one-rep max for each exercise, as a multiple of
// body weight. Used ONLY to place a brand-new user's starting tier. Dumbbell
// numbers are per dumbbell, which is how people log them.

const STANDARD_BY_NAME: Record<string, number> = {
  "Barbell bench press": 1.5,
  "Incline barbell bench press": 1.25,
  "Decline bench press": 1.55,
  "Close-grip bench press": 1.3,
  "Smith machine bench press": 1.4,
  "Machine chest press": 1.3,
  "Incline machine press": 1.15,
  "Dumbbell bench press": 0.6,
  "Incline dumbbell press": 0.5,
  "Decline dumbbell press": 0.6,
  "Dumbbell fly": 0.3,
  "Incline dumbbell fly": 0.28,
  "Cable chest fly": 0.3,
  "Low-to-high cable fly": 0.25,
  "High-to-low cable fly": 0.3,
  "Pec deck": 0.9,
  "Back squat": 2.0,
  "Front squat": 1.6,
  "Hack squat": 2.2,
  "Smith machine squat": 1.9,
  "Goblet squat": 0.6,
  "Bulgarian split squat": 0.5,
  "Leg press": 3.2,
  "Walking lunges": 0.45,
  "Reverse lunge": 0.45,
  "Step-ups": 0.45,
  "Leg extension": 1.1,
  "Deadlift": 2.4,
  "Conventional deadlift": 2.4,
  "Sumo deadlift": 2.4,
  "Rack pull": 2.6,
  "Romanian deadlift": 1.7,
  "Stiff-leg deadlift": 1.6,
  "Good morning": 0.9,
  "Hip thrust": 2.2,
  "Glute bridge": 1.8,
  "Cable pull-through": 0.6,
  "Cable glute kickback": 0.25,
  "Hip abduction machine": 1.1,
  "Lying leg curl": 0.7,
  "Seated leg curl": 0.8,
  "Back extension": 0.5,
  "Standing calf raise": 1.6,
  "Seated calf raise": 1.2,
  "Calf press on leg press": 2.0,
  "Donkey calf raise": 1.6,
  "Single-leg calf raise": 0.3,
  "Standing overhead press": 0.95,
  "Seated overhead press": 0.95,
  "Machine shoulder press": 0.9,
  "Dumbbell shoulder press": 0.38,
  "Arnold press": 0.33,
  // Lateral, front and rear-delt raises: tiny weights by design. A
  // bodybuilder sits around 15-20 lb, most people 5-10 lb.
  "Dumbbell lateral raise": 0.15,
  "Cable lateral raise": 0.12,
  "Machine lateral raise": 0.4,
  "Front raise": 0.18,
  "Rear delt fly": 0.15,
  "Cable rear delt fly": 0.12,
  "Reverse pec deck": 0.6,
  "Cable rear delt row": 0.4,
  "Face pulls": 0.4,
  "Upright row": 0.6,
  "Barbell row": 1.3,
  "Pendlay row": 1.2,
  "T-bar row": 1.3,
  "Seated cable row": 1.2,
  "Chest-supported row": 1.0,
  "Single-arm dumbbell row": 0.6,
  "Machine row": 1.2,
  "Lat pulldown": 1.2,
  "Close-grip lat pulldown": 1.2,
  "Neutral-grip lat pulldown": 1.2,
  "Straight-arm pulldown": 0.45,
  "Barbell shrug": 1.8,
  "Dumbbell shrug": 0.65,
  "Farmer's carry": 0.9,
  "Barbell curl": 0.6,
  "EZ-bar curl": 0.6,
  "Preacher curl": 0.5,
  "Cable curl": 0.5,
  "Spider curl": 0.25,
  "Dumbbell curl": 0.3,
  "Incline dumbbell curl": 0.25,
  "Concentration curl": 0.25,
  "Hammer curl": 0.33,
  "Reverse curl": 0.45,
  "Wrist curl": 0.5,
  "Reverse wrist curl": 0.3,
  "Cable tricep pushdown": 0.6,
  "Triceps pushdown": 0.6,
  "Rope triceps pushdown": 0.5,
  "Overhead triceps extension": 0.5,
  "Cable overhead triceps extension": 0.5,
  "Skull crushers": 0.5,
  "Dumbbell tricep kickback": 0.15,
  // Bodyweight lifts: standard is on total load (body weight share + any
  // added weight), see BODYWEIGHT_SHARE below.
  "Pull-ups / weighted pull-ups": 1.5,
  "Pull-ups / lat pulldown": 1.5,
  "Chin-ups": 1.55,
  "Triceps dips": 1.65,
  "Dips (chest-leaning)": 1.65,
  "Push-ups": 1.25,
  "Diamond push-ups": 1.15,
  "Inverted row": 1.05,
  "Nordic curl": 0.8,
};

const STANDARD_BY_KIND: Record<ExerciseKind, number> = {
  heavy_compound: 1.4,
  moderate_compound: 1.0,
  isolation: 0.4,
  core: 0, // core is never used to place a starting tier
};

/** Share of body weight that a bodyweight exercise moves (added weight goes on top). */
const BODYWEIGHT_SHARE: Record<string, number> = {
  "Pull-ups / weighted pull-ups": 1.0,
  "Chin-ups": 1.0,
  "Triceps dips": 1.0,
  "Dips (chest-leaning)": 1.0,
  "Push-ups": 0.65,
  "Diamond push-ups": 0.65,
  "Inverted row": 0.55,
  "Nordic curl": 0.5,
};

export function strengthStandard(name: string, kind: ExerciseKind): number {
  return STANDARD_BY_NAME[name] ?? STANDARD_BY_KIND[kind];
}

/**
 * Body-weight share for an exercise: bodyweight catalog moves, core work
 * (so planks and crunches can show progress in reps/seconds), and the
 * ambiguous "Pull-ups / lat pulldown" when logged with no weight.
 */
function bodyweightShare(name: string, kind: ExerciseKind, weightLb: number): number {
  if (name in BODYWEIGHT_SHARE) return BODYWEIGHT_SHARE[name];
  if (name === "Pull-ups / lat pulldown") return weightLb > 0 ? 0 : 1.0;
  if (kind === "core") return 0.3;
  return 0;
}

/** Highest rep count that still counts toward an estimate (stops 135x40 reading as a huge max). */
function repCap(name: string, kind: ExerciseKind): number {
  if (kind === "core" || name === "Farmer's carry") return 120; // planks and carries log seconds as reps
  if (name in BODYWEIGHT_SHARE || name === "Pull-ups / lat pulldown") return 50;
  return 20;
}

/** Estimated one-rep max (Epley). */
export function estimateOneRepMax(loadLb: number, reps: number): number {
  if (loadLb <= 0 || reps <= 0) return 0;
  return loadLb * (1 + reps / 30);
}

/**
 * Strength of one set as an estimated max, counting body weight for
 * bodyweight moves (pull-ups, dips, push-ups) and capping silly rep counts.
 * Returns 0 when it can't be measured (e.g. a weighted lift logged at 0 lb).
 */
export function setStrength(name: string, kind: ExerciseKind, weightLb: number, reps: number, bodyweightLb: number): number {
  const load = bodyweightShare(name, kind, weightLb) * bodyweightLb + Math.max(0, weightLb);
  return estimateOneRepMax(load, Math.min(reps, repCap(name, kind)));
}

// ---- Tier ladder ---------------------------------------------------------
//
// Index-aligned with RANK_TIERS. GROWTH_POINTS is for someone starting at
// Newbie; DAYS is distinct training days. Growth points are roughly "percent
// of growth summed over your most-improved lifts" (see growthPoints()), so
// Bronze is your first real personal record and Gold is something like
// four lifts each up ~12% from where you started.
export const GROWTH_POINTS = [0, 4, 15, 35, 65, 110, 170, 250, 350];
export const TRAINING_DAYS = [0, 2, 6, 14, 28, 60, 110, 170, 250];

/** How far each step above a starting tier is shrunk: experienced lifters grow slowly. */
const STEP_SCALE_BY_START = [1, 0.85, 0.7, 0.55, 0.4];

/** Highest starting tier anyone can be placed at: Platinum. */
export const MAX_START_INDEX = 4;

/** Start score (first-session strength / standard) needed for each starting tier, index-aligned. */
const START_SCORE = [0, 0.4, 0.55, 0.7, 0.85];

/** Weight of the Nth most-improved lift in the growth total. */
const OVERALL_DECAY = 0.8;
const MUSCLE_DECAY = 0.6;
/** Muscle ladders use the same shape, scaled down (fewer lifts and days per muscle). */
const MUSCLE_LADDER_SCALE = 0.6;

const KIND_GROWTH_WEIGHT: Record<ExerciseKind, number> = {
  heavy_compound: 1,
  moderate_compound: 1,
  isolation: 0.85,
  core: 0.5,
};

// ---- Results -------------------------------------------------------------

export interface ExerciseGrowth {
  name: string;
  kind: ExerciseKind;
  sessions: number;
  baseline: { weight_lb: number; reps: number; logged_at: string };
  best: { weight_lb: number; reps: number; logged_at: string };
  /** Counted growth as a fraction (0.12 = +12%), after the plausibility cap. */
  growth: number;
  /** First-session strength vs this exercise's standard, or null when it can't be judged (core). */
  startScore: number | null;
}

export interface GrowthRankResult {
  tier: RankTier;
  tierIndex: number;
  /** Tier the user's first logs placed them at (Newbie to Platinum). */
  startTier: RankTier;
  /** Growth points earned (see GROWTH_POINTS). */
  points: number;
  trainingDays: number;
  nextTier: RankTier | null;
  /** 0-1 toward nextTier; 1 at the top tier. */
  progress: number;
  limitingFactor: "growth" | "days" | null;
  pointsToNext: number | null;
  daysToNext: number | null;
  /** Average counted growth across the lifts that have one, as a fraction. */
  averageGrowth: number;
  exercises: ExerciseGrowth[];
  bestLift: { name: string; weight_lb: number; reps: number } | null;
  totalSetsLogged: number;
}

// ---- Helpers -------------------------------------------------------------

function daysBetween(a: string, b: string): number {
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return Math.max(0, Math.round(ms / 86400000));
}

/**
 * Body weight on a given day: interpolated between the weigh-ins around it,
 * the nearest weigh-in outside that range, else the fallback.
 */
export function bodyweightLookup(entries: BodyweightEntry[], fallbackLb: number | null): (day: string) => number {
  const sorted = entries
    .filter((e): e is { logged_at: string; weight_lb: number } => typeof e.weight_lb === "number" && e.weight_lb > 0)
    .map((e) => ({ t: new Date(`${e.logged_at.slice(0, 10)}T00:00:00Z`).getTime(), w: e.weight_lb }))
    .sort((a, b) => a.t - b.t);
  const fallback = fallbackLb && fallbackLb > 0 ? fallbackLb : 170;
  return (day: string) => {
    if (sorted.length === 0) return fallback;
    const t = new Date(`${day.slice(0, 10)}T00:00:00Z`).getTime();
    if (t <= sorted[0].t) return sorted[0].w;
    const last = sorted[sorted.length - 1];
    if (t >= last.t) return last.w;
    for (let i = 1; i < sorted.length; i++) {
      const b = sorted[i];
      if (t <= b.t) {
        const a = sorted[i - 1];
        return b.t === a.t ? b.w : a.w + ((b.w - a.w) * (t - a.t)) / (b.t - a.t);
      }
    }
    return last.w;
  };
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Most realistic counted growth for the time between baseline and best session. */
function plausibleGrowthCap(days: number): number {
  return Math.min(1.5, 0.12 + 0.035 * (days / 7));
}

/** Sum of growth, most-improved lift first, each next lift weighted a bit less. Never goes down when a lift improves or a new lift is added. */
function growthPoints(weightedGrowths: number[], decay: number): number {
  const sorted = [...weightedGrowths].sort((a, b) => b - a);
  let total = 0;
  let w = 1;
  for (const g of sorted) {
    total += g * 100 * w;
    w *= decay;
  }
  return total;
}

// ---- Engine --------------------------------------------------------------

export interface GrowthRankOptions {
  lifts: GrowthLift[];
  bodyweights: BodyweightEntry[];
  /** Used when there are no weigh-ins: the goal's current weight, then 170 lb. */
  fallbackBodyweightLb: number | null;
  /** Custom (typed-in) lifts visible to this user, on top of the static catalog. */
  extraCatalog?: GrowthCatalogEntry[];
  /** When set, only lifts that train this muscle count, and the muscle ladder is used. */
  muscle?: MuscleGroup;
}

export function catalogMap(extraCatalog: GrowthCatalogEntry[] = []): Map<string, GrowthCatalogEntry> {
  const map = new Map<string, GrowthCatalogEntry>(ALL_EXERCISES.map((e) => [e.name, e]));
  for (const c of extraCatalog) if (!map.has(c.name)) map.set(c.name, c);
  return map;
}

export function computeGrowthRank(opts: GrowthRankOptions): GrowthRankResult {
  const catalog = catalogMap(opts.extraCatalog);
  const bwAt = bodyweightLookup(opts.bodyweights, opts.fallbackBodyweightLb);
  const muscle = opts.muscle;

  const relevant = opts.lifts.filter((l) => {
    if (l.is_warmup) return false;
    if (!(l.reps > 0)) return false;
    const entry = catalog.get(l.lift_name);
    if (!entry) return false;
    return muscle ? entry.muscles.includes(muscle) : true;
  });

  const totalSetsLogged = relevant.reduce((sum, l) => sum + (l.sets && l.sets > 0 ? l.sets : 1), 0);
  const trainingDays = new Set(relevant.map((l) => l.logged_at.slice(0, 10))).size;

  // Best set per exercise per day.
  type Session = { day: string; e1rm: number; rel: number; weight: number; reps: number };
  const byExercise = new Map<string, Map<string, Session>>();
  for (const l of relevant) {
    const entry = catalog.get(l.lift_name)!;
    const day = l.logged_at.slice(0, 10);
    const bw = bwAt(day);
    const e1rm = setStrength(entry.name, entry.kind, l.weight_lb, l.reps, bw);
    if (e1rm <= 0) continue; // a weighted lift logged at 0 lb can't be measured
    const sessions = byExercise.get(entry.name) ?? new Map<string, Session>();
    const prev = sessions.get(day);
    if (!prev || e1rm > prev.e1rm) sessions.set(day, { day, e1rm, rel: e1rm / bw, weight: l.weight_lb, reps: l.reps });
    byExercise.set(entry.name, sessions);
  }

  const exercises: ExerciseGrowth[] = [];
  let bestLift: GrowthRankResult["bestLift"] = null;
  let bestLiftScore = -1;

  for (const [name, sessionMap] of byExercise) {
    const entry = catalog.get(name)!;
    const sessions = [...sessionMap.values()].sort((a, b) => a.day.localeCompare(b.day));
    const base = sessions[0];
    const standard = strengthStandard(name, entry.kind);
    const startScore =
      entry.kind === "core" || standard <= 0
        ? null
        : estimateOneRepMax(
            bodyweightShare(name, entry.kind, base.weight) * bwAt(base.day) + base.weight,
            Math.min(base.reps, 12)
          ) /
          bwAt(base.day) /
          standard;

    let growth = 0;
    let best = base;
    for (const s of sessions.slice(1)) {
      const g = Math.max(s.e1rm / base.e1rm, s.rel / base.rel) - 1;
      if (g > growth) {
        growth = g;
        best = s;
      }
    }
    growth = Math.min(growth, plausibleGrowthCap(daysBetween(base.day, best.day)));

    exercises.push({
      name,
      kind: entry.kind,
      sessions: sessions.length,
      baseline: { weight_lb: base.weight, reps: base.reps, logged_at: base.day },
      best: { weight_lb: best.weight, reps: best.reps, logged_at: best.day },
      growth,
      startScore,
    });

    // "Best lift" for display: strongest set relative to that exercise's standard.
    const top = sessions.reduce((a, b) => (b.rel > a.rel ? b : a));
    const score = standard > 0 ? top.rel / standard : top.rel * 0.01;
    if (score > bestLiftScore) {
      bestLiftScore = score;
      bestLift = { name, weight_lb: top.weight, reps: top.reps };
    }
  }

  // Starting tier from first logs.
  const startScores = exercises.map((e) => e.startScore).filter((s): s is number => s != null);
  const startMuscles = new Set(
    exercises.filter((e) => e.startScore != null).flatMap((e) => catalog.get(e.name)!.muscles.slice(0, 1))
  );
  let startIndex = 0;
  const startMedian = median(startScores);
  for (let i = 1; i <= MAX_START_INDEX; i++) if (startMedian >= START_SCORE[i]) startIndex = i;
  // Placing someone above Bronze needs enough evidence that it isn't one lift.
  const enoughEvidence = muscle ? startScores.length >= 2 : startScores.length >= 3 && startMuscles.size >= 2;
  if (!enoughEvidence) startIndex = Math.min(startIndex, 1);
  if (startScores.length === 0) startIndex = 0;

  // Growth points.
  const decay = muscle ? MUSCLE_DECAY : OVERALL_DECAY;
  const counted = exercises.filter((e) => e.sessions >= 2);
  const points = growthPoints(
    counted.map((e) => e.growth * KIND_GROWTH_WEIGHT[e.kind]),
    decay
  );
  const averageGrowth = counted.length ? counted.reduce((s, e) => s + e.growth, 0) / counted.length : 0;

  // Requirements per tier for this user's start.
  const ladderScale = muscle ? MUSCLE_LADDER_SCALE : 1;
  const stepScale = STEP_SCALE_BY_START[startIndex];
  const needPoints = (t: number) => {
    if (t <= startIndex) return 0;
    let total = 0;
    for (let j = startIndex + 1; j <= t; j++) total += (GROWTH_POINTS[j] - GROWTH_POINTS[j - 1]) * stepScale;
    return total * ladderScale;
  };
  const needDays = (t: number) =>
    t <= startIndex ? (startIndex > 0 && t === startIndex ? 1 : 0) : Math.ceil((TRAINING_DAYS[t] - TRAINING_DAYS[startIndex]) * ladderScale);

  let tierIndex = startIndex > 0 && trainingDays >= 1 ? startIndex : 0;
  for (let t = startIndex + 1; t < RANK_TIERS.length; t++) {
    if (points >= needPoints(t) && trainingDays >= needDays(t)) tierIndex = t;
    else break;
  }

  const nextIndex = tierIndex + 1;
  let progress = 1;
  let limitingFactor: GrowthRankResult["limitingFactor"] = null;
  let pointsToNext: number | null = null;
  let daysToNext: number | null = null;
  if (nextIndex < RANK_TIERS.length) {
    const fromPts = needPoints(tierIndex);
    const toPts = needPoints(nextIndex);
    const ptsProgress = toPts > fromPts ? Math.min(1, Math.max(0, (points - fromPts) / (toPts - fromPts))) : 1;
    const toDays = needDays(nextIndex);
    const daysProgress = toDays > 0 ? Math.min(1, trainingDays / toDays) : 1;
    progress = Math.min(ptsProgress, daysProgress);
    limitingFactor = ptsProgress <= daysProgress ? "growth" : "days";
    pointsToNext = Math.max(0, toPts - points);
    daysToNext = Math.max(0, toDays - trainingDays);
  }

  return {
    tier: RANK_TIERS[tierIndex].tier,
    tierIndex,
    startTier: RANK_TIERS[startIndex].tier,
    points,
    trainingDays,
    nextTier: nextIndex < RANK_TIERS.length ? RANK_TIERS[nextIndex].tier : null,
    progress,
    limitingFactor,
    pointsToNext,
    daysToNext,
    averageGrowth,
    exercises: exercises.sort((a, b) => b.growth - a.growth),
    bestLift,
    totalSetsLogged,
  };
}

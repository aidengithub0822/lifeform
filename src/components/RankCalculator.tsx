"use client";

import { useMemo, useState } from "react";
import { ALL_EXERCISES } from "@/lib/trainingSplits";
import { setStrength } from "@/lib/growthRank";

interface HistoryLift {
  lift_name: string;
  weight_lb: number;
  reps: number;
  logged_at: string;
  is_warmup?: boolean | null;
}

// Growth calculator. Rank comes from getting stronger than where you
// started (see growthRank.ts), so this compares a starting set with a
// current one and shows how much you've grown, plus the smallest next step
// that would count. Prefills from your own logs for the chosen exercise.
export default function RankCalculator({
  defaultBodyweightLb,
  history = [],
  onClose,
}: {
  defaultBodyweightLb: number | null;
  /** The user's logged lifts, any order. */
  history?: HistoryLift[];
  onClose: () => void;
}) {
  const logged = useMemo(() => {
    const byName = new Map<string, HistoryLift[]>();
    for (const l of history) {
      if (l.is_warmup) continue;
      const arr = byName.get(l.lift_name) ?? [];
      arr.push(l);
      byName.set(l.lift_name, arr);
    }
    for (const arr of byName.values()) arr.sort((a, b) => a.logged_at.localeCompare(b.logged_at));
    return byName;
  }, [history]);

  // Lifts you've logged come first, so the picker opens on something useful.
  const options = useMemo(() => {
    const mine = ALL_EXERCISES.filter((e) => logged.has(e.name));
    const rest = ALL_EXERCISES.filter((e) => !logged.has(e.name));
    return [...mine, ...rest];
  }, [logged]);

  const initialRows = logged.get(options[0]?.name ?? "") ?? [];
  const firstRow = initialRows[0];
  const latestRow = initialRows[initialRows.length - 1];
  const [exerciseName, setExerciseName] = useState(options[0]?.name ?? "");
  const [startWeight, setStartWeight] = useState(firstRow ? String(firstRow.weight_lb) : "");
  const [startReps, setStartReps] = useState(firstRow ? String(firstRow.reps) : "");
  const [nowWeight, setNowWeight] = useState(latestRow ? String(latestRow.weight_lb) : "");
  const [nowReps, setNowReps] = useState(latestRow ? String(latestRow.reps) : "");
  const [bodyweight, setBodyweight] = useState(defaultBodyweightLb ? String(defaultBodyweightLb) : "");

  const exercise = ALL_EXERCISES.find((e) => e.name === exerciseName) ?? options[0];

  function pickExercise(name: string) {
    setExerciseName(name);
    const rows = logged.get(name);
    if (rows && rows.length > 0) {
      const first = rows[0];
      const latest = rows[rows.length - 1];
      setStartWeight(String(first.weight_lb));
      setStartReps(String(first.reps));
      setNowWeight(String(latest.weight_lb));
      setNowReps(String(latest.reps));
    } else {
      setStartWeight("");
      setStartReps("");
      setNowWeight("");
      setNowReps("");
    }
  }

  const result = useMemo(() => {
    const sw = Number(startWeight);
    const sr = Number(startReps);
    const nw = Number(nowWeight);
    const nr = Number(nowReps);
    const bw = Number(bodyweight) > 0 ? Number(bodyweight) : 170;
    if (!exercise || [sw, sr, nw, nr].some((n) => !Number.isFinite(n) || n < 0) || sr <= 0 || nr <= 0) return null;
    const start = setStrength(exercise.name, exercise.kind, sw, sr, bw);
    const now = setStrength(exercise.name, exercise.kind, nw, nr, bw);
    if (start <= 0 || now <= 0) return null;
    const growth = now / start - 1;
    // The smallest jumps that count: one more rep, or the next plate/dumbbell.
    const step = nw < 30 ? 2.5 : 5;
    const oneMoreRep = setStrength(exercise.name, exercise.kind, nw, nr + 1, bw) / start - 1;
    const moreWeight = setStrength(exercise.name, exercise.kind, nw + step, nr, bw) / start - 1;
    return { growth, oneMoreRep, moreWeight, step };
  }, [exercise, startWeight, startReps, nowWeight, nowReps, bodyweight]);

  const pct = (n: number) => `${n >= 0 ? "+" : ""}${Math.round(n * 1000) / 10}%`;

  const field = (label: string, value: string, set: (v: string) => void, placeholder: string, mode: "decimal" | "numeric") => (
    <div>
      <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">{label}</label>
      <input
        type="number"
        inputMode={mode}
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm outline-none focus:border-emerald-500"
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-[#1f1f23] bg-[#0d0d0f] p-5 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[#f4f4f5]">Rank Calculator</h2>
          <button onClick={onClose} className="text-sm text-[#71717a]">
            Close
          </button>
        </div>
        <p className="mt-1 text-xs text-[#71717a]">
          You rank up by beating your own starting numbers, with more reps or more weight. There&apos;s no fixed weight
          you have to hit. Ranking up also takes a number of training days, so one great session won&apos;t jump you
          several tiers.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="text-[10px] font-medium uppercase tracking-wide text-[#71717a]">Exercise</label>
            <select
              value={exerciseName}
              onChange={(e) => pickExercise(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#27272a] bg-[#111113] px-2.5 py-2 text-sm text-[#f4f4f5] outline-none focus:border-emerald-500"
            >
              {options.map((e) => (
                <option key={e.name} value={e.name}>
                  {e.name}
                  {logged.has(e.name) ? " (logged)" : ""}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#a1a1aa]">When you started</p>
          <div className="grid grid-cols-2 gap-3">
            {field("Weight (lb)", startWeight, setStartWeight, "lb", "decimal")}
            {field("Reps", startReps, setStartReps, "reps", "numeric")}
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#a1a1aa]">Now</p>
          <div className="grid grid-cols-2 gap-3">
            {field("Weight (lb)", nowWeight, setNowWeight, "lb", "decimal")}
            {field("Reps", nowReps, setNowReps, "reps", "numeric")}
          </div>
          {field("Bodyweight (lb)", bodyweight, setBodyweight, "170", "decimal")}
        </div>

        {result && (
          <div className="mt-4 rounded-2xl border border-[#1f1f23] bg-[#111113] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#a1a1aa]">Growth on this lift</span>
              <span className={`text-sm font-bold ${result.growth > 0 ? "text-emerald-400" : "text-[#a1a1aa]"}`}>{pct(result.growth)}</span>
            </div>
            <p className="mt-2 text-xs text-[#71717a]">
              Next step: one more rep ({pct(result.oneMoreRep)}) or {result.step} lb more ({pct(result.moreWeight)}). Either one
              counts toward your rank.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

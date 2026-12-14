"use client";

import { useEffect, useState } from "react";
import { rankMeta, type RankTier } from "@/lib/rank";
import type { MuscleGroup } from "@/lib/trainingSplits";

type Sex = "male" | "female";

interface MaskData {
  width: number;
  height: number;
  muscles: Partial<Record<MuscleGroup, number[][][]>>;
}

const maskCache: Partial<Record<Sex, MaskData>> = {};

// Newbie has no color in rank.ts (null = default text color) — the muscle
// map needs an actual fill for it, so untrained muscles read as a neutral
// grey rather than invisible.
const NEWBIE_COLOR = "#3f3f46";

// Silver's name color is a mid grey, and under the "color" blend below any
// grey just drops the hue, so a Silver muscle looked the same as an
// untrained one. On the body chart Silver is drawn as a light grey that
// brightens the muscle instead (and Titan, which is near-white, the same way).
const LIGHTEN_TIERS: Partial<Record<RankTier, string>> = {
  silver: "#d4d4d8",
  titan: "#f8fafc",
};

/** Color a tier shows in on the body chart (also used by the chart's legend). */
export function muscleMapColor(tier: RankTier): string {
  return LIGHTEN_TIERS[tier] ?? rankMeta(tier).color ?? NEWBIE_COLOR;
}

export default function MuscleMapOverlay({
  sex,
  ranks,
  onSelect,
}: {
  sex: Sex;
  ranks: Partial<Record<MuscleGroup, RankTier>>;
  onSelect?: (muscle: MuscleGroup) => void;
}) {
  // Bumped after a fetch lands so the component re-renders and picks up the
  // newly-cached mask — the mask itself is read straight from maskCache each
  // render rather than mirrored into state, so a cache hit never needs a
  // synchronous setState from inside the effect.
  const [, setLoadTick] = useState(0);
  const mask = maskCache[sex] ?? null;

  useEffect(() => {
    if (maskCache[sex]) return;
    let cancelled = false;
    fetch(`/fitness/masks/${sex}-muscle-masks.json`)
      .then((res) => res.json())
      .then((data: MaskData) => {
        if (cancelled) return;
        maskCache[sex] = data;
        setLoadTick((t) => t + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sex]);

  return (
    <div className="lf-gradient-border relative mt-5 overflow-hidden p-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={sex === "male" ? "/fitness/male-diagram.jpg" : "/fitness/female-diagram.jpg"}
        alt={`${sex === "male" ? "Male" : "Female"} muscle group diagram, front and back, colored by your current rank per muscle`}
        className="w-full rounded-xl object-contain"
      />
      {mask && (
        <svg
          viewBox={`0 0 ${mask.width} ${mask.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="pointer-events-none absolute inset-2 h-[calc(100%-16px)] w-[calc(100%-16px)]"
        >
          {(Object.entries(mask.muscles) as [MuscleGroup, number[][][]][]).map(([muscle, polys]) => {
            const tier = ranks[muscle] ?? "newbie";
            const fill = muscleMapColor(tier);
            const lighten = tier in LIGHTEN_TIERS;
            return (
              <g key={muscle} className={onSelect ? "pointer-events-auto" : undefined}>
                {polys.map((poly, i) => (
                  <polygon
                    key={i}
                    points={poly.map((p) => p.join(",")).join(" ")}
                    fill={fill}
                    fillOpacity={lighten ? (tier === "titan" ? 0.65 : 0.55) : 1}
                    // "color" blend mode keeps the underlying artwork's own
                    // shading/highlights (luminosity) and only swaps in the
                    // rank's hue + saturation — so the muscle itself reads as
                    // tinted, not a flat colored shape sitting on top of it.
                    // Grey tiers have no hue to swap in, so they use "screen"
                    // to lighten the muscle instead.
                    style={{ mixBlendMode: lighten ? "screen" : "color", cursor: onSelect ? "pointer" : undefined }}
                    onClick={onSelect ? () => onSelect(muscle) : undefined}
                  />
                ))}
                {polys.map((poly, i) => (
                  <polygon
                    key={`glow-${i}`}
                    points={poly.map((p) => p.join(",")).join(" ")}
                    fill="none"
                    stroke={fill}
                    strokeOpacity={0.9}
                    strokeWidth={2.5}
                    style={{ mixBlendMode: "screen", pointerEvents: "none" }}
                  />
                ))}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

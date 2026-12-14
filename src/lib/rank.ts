// Rank tiers (names, colors, badges) plus a few weigh-in and photo helpers
// the Coach still uses for context. How a tier is EARNED lives in
// growthRank.ts: rank comes only from personal strength growth.

export type RankTier =
  | "newbie"
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "diamond"
  | "champion"
  | "grand_champion"
  | "titan";

export interface RankTierMeta {
  tier: RankTier;
  label: string;
  /** Name color applied when the user has no dev-assigned override. null = default text color. */
  color: string | null;
  /** Path (under /public) to this tier's badge artwork. */
  badge: string;
}

// What it takes to reach each tier lives in growthRank.ts: rank is earned
// from your own growth (more reps or more weight than when you started),
// not from fixed weights, account age or food-logging XP.
export const RANK_TIERS: RankTierMeta[] = [
  { tier: "newbie", label: "Newbie", color: null, badge: "/badges/newbie.webp" },
  { tier: "bronze", label: "Bronze", color: "#92400e", badge: "/badges/bronze.webp" },
  { tier: "silver", label: "Silver", color: "#9ca3af", badge: "/badges/silver.webp" },
  { tier: "gold", label: "Gold", color: "#eab308", badge: "/badges/gold.webp" },
  { tier: "platinum", label: "Platinum", color: "#7dd3fc", badge: "/badges/platinum.webp" },
  { tier: "diamond", label: "Diamond", color: "#1d4ed8", badge: "/badges/diamond.webp" },
  { tier: "champion", label: "Champion", color: "#9333ea", badge: "/badges/champion.webp" },
  { tier: "grand_champion", label: "Grand Champion", color: "#ec4899", badge: "/badges/grand-champion.webp" },
  { tier: "titan", label: "Titan", color: "#f8fafc", badge: "/badges/titan.webp" },
];

export function rankMeta(tier: string | null | undefined): RankTierMeta {
  return RANK_TIERS.find((t) => t.tier === tier) ?? RANK_TIERS[0];
}

export interface WeightRow {
  logged_at: string;
  weight_lb: number | null;
}

const MIN_MEASUREMENTS = 5;
const MIN_SPAN_DAYS = 30;
const MAX_PLAUSIBLE_LOSS_LB_PER_WEEK = 3;

/**
 * Validated sustained weight-loss percentage (Coach context only, not rank). Averages the first/last few
 * measurements (so one lowball or one rebound entry can't swing the number),
 * requires the history to span a real amount of time, and caps the counted
 * loss at a healthy sustainable rate so a single fabricated "before" weight
 * can't manufacture a huge percentage.
 */
export function validatedWeightLossPct(rows: WeightRow[]): number {
  const sorted = rows
    .filter((r): r is { logged_at: string; weight_lb: number } => typeof r.weight_lb === "number" && r.weight_lb > 0)
    .sort((a, b) => a.logged_at.localeCompare(b.logged_at));
  if (sorted.length < MIN_MEASUREMENTS) return 0;

  const spanDays = daysBetween(sorted[0].logged_at, sorted[sorted.length - 1].logged_at);
  if (spanDays < MIN_SPAN_DAYS) return 0;

  const edgeCount = Math.min(3, Math.floor(sorted.length / 2) || 1);
  const startAvg = average(sorted.slice(0, edgeCount).map((r) => r.weight_lb));
  const endAvg = average(sorted.slice(-edgeCount).map((r) => r.weight_lb));
  const rawLoss = startAvg - endAvg;
  if (rawLoss <= 0) return 0;

  const maxPlausibleLoss = (spanDays / 7) * MAX_PLAUSIBLE_LOSS_LB_PER_WEEK;
  const clampedLoss = Math.min(rawLoss, maxPlausibleLoss);
  return (clampedLoss / startAvg) * 100;
}

export interface PhotoLeanRow {
  taken_at: string;
  ai_leanness_score: number | null;
}

const MIN_ANALYZED_PHOTOS = 3; // fewer required than scale measurements — photos are naturally logged less often
const MIN_PHOTO_SPAN_DAYS = 30;
const MAX_PLAUSIBLE_LEAN_GAIN_PER_WEEK = 3; // score points/week, same "generous but not infinite" spirit as the weight cap

/**
 * Validated leanness gain from AI-scored progress photos, on a 0-100-ish
 * scale. Context for the Coach only; it no longer affects rank. Same
 * anti-cheat shape as the weight-loss validator: needs a
 * minimum number of analyzed photos spanning real time, averages the
 * edges so one flattering or unflattering photo can't swing it, and caps
 * the counted gain at a plausible rate.
 */
export function validatedPhotoLeanGainPct(rows: PhotoLeanRow[]): number {
  const sorted = rows
    .filter((r): r is { taken_at: string; ai_leanness_score: number } => typeof r.ai_leanness_score === "number")
    .sort((a, b) => a.taken_at.localeCompare(b.taken_at));
  if (sorted.length < MIN_ANALYZED_PHOTOS) return 0;

  const spanDays = daysBetween(sorted[0].taken_at, sorted[sorted.length - 1].taken_at);
  if (spanDays < MIN_PHOTO_SPAN_DAYS) return 0;

  const edgeCount = Math.min(2, Math.floor(sorted.length / 2) || 1);
  const startAvg = average(sorted.slice(0, edgeCount).map((r) => r.ai_leanness_score));
  const endAvg = average(sorted.slice(-edgeCount).map((r) => r.ai_leanness_score));
  const rawGain = endAvg - startAvg;
  if (rawGain <= 0) return 0;

  const maxPlausibleGain = (spanDays / 7) * MAX_PLAUSIBLE_LEAN_GAIN_PER_WEEK;
  return Math.min(rawGain, maxPlausibleGain);
}

export function daysBetween(a: string, b: string): number {
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

function average(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

// XP level from the streak. Purely cosmetic and NOT part of rank any more:
// XP comes from the food + gym streak, and food tracking is its own part of
// the app, separate from fitness rank.
const XP_PER_LEVEL = 250;

export function xpLevel(xp: number): number {
  return Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1;
}

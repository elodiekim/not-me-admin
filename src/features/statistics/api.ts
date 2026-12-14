import { supabase } from '@/lib/supabase';
import type { DateCount } from '@/types/stats';

export type StatsPeriod = 'all' | 'last7' | 'last30';

const DAY_MS = 24 * 60 * 60 * 1000;

function cutoffFor(period: StatsPeriod): string | null {
  if (period === 'all') return null;
  const days = period === 'last7' ? 7 : 30;
  return new Date(Date.now() - days * DAY_MS).toISOString();
}

// Buckets by the viewer's local calendar date, not the UTC date the ISO
// string's first 10 characters would give — same reasoning as
// MissionsScreen's toDateInputValue(), since every other screen also
// displays these dates in local time.
function toLocalDateKey(timestamp: string): string {
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function groupByDay(timestamps: string[]): DateCount[] {
  const counts = new Map<string, number>();
  for (const timestamp of timestamps) {
    const day = toLocalDateKey(timestamp);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export interface MissionStats {
  totalMissions: number;
  completionRate: number | null;
}

async function countMissions(period: StatsPeriod, status?: 'completed' | 'cancelled'): Promise<number> {
  const cutoff = cutoffFor(period);
  let query = supabase.from('missions').select('*', { count: 'exact', head: true });
  if (status) query = query.eq('status', status);
  if (cutoff) query = query.gte('created_at', cutoff);

  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

export async function fetchMissionStats(period: StatsPeriod): Promise<MissionStats> {
  const [total, completed, cancelled] = await Promise.all([
    countMissions(period),
    countMissions(period, 'completed'),
    countMissions(period, 'cancelled'),
  ]);

  const decided = completed + cancelled;

  return {
    totalMissions: total,
    completionRate: decided === 0 ? null : completed / decided,
  };
}

// Deliberately a different formula from the Dashboard's same-named KPI, not
// an inconsistency: that one reads profiles.hero_rating (each active hero's
// own running average, averaged again across heroes) because it's an
// all-time snapshot with no per-review timestamp to filter by. This one
// needs period filtering, so it averages reviews.rating directly over the
// window instead — which also means it includes reviews for heroes who've
// since gone inactive (a review is a fact about what happened during the
// period, regardless of the hero's current status), unlike the Dashboard's
// version, which excludes inactive heroes entirely (see that file).
export async function fetchAverageHeroRating(period: StatsPeriod): Promise<number | null> {
  const cutoff = cutoffFor(period);
  let query = supabase.from('reviews').select('rating');
  if (cutoff) query = query.gte('created_at', cutoff);

  const { data, error } = await query;
  if (error) throw error;
  if (!data || data.length === 0) return null;

  const sum = data.reduce((total, row) => total + row.rating, 0);
  return sum / data.length;
}

export async function fetchSignupsOverTime(period: StatsPeriod): Promise<DateCount[]> {
  const cutoff = cutoffFor(period);
  let query = supabase.from('profiles').select('created_at');
  if (cutoff) query = query.gte('created_at', cutoff);

  const { data, error } = await query;
  if (error) throw error;

  return groupByDay((data ?? []).map((row) => row.created_at));
}

export async function fetchMissionsOverTime(period: StatsPeriod): Promise<DateCount[]> {
  const cutoff = cutoffFor(period);
  let query = supabase.from('missions').select('created_at');
  if (cutoff) query = query.gte('created_at', cutoff);

  const { data, error } = await query;
  if (error) throw error;

  return groupByDay((data ?? []).map((row) => row.created_at));
}

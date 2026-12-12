/**
 * Data completeness & freshness scoring (v2, P6 reliability).
 *
 * Derived only from the report's own sections, sources, and gaps —
 * never from outside data. When a critical section is missing the
 * report is marked `provisional`: the risk score is still shown (it is
 * the sum of what could be measured) but consumers must not present it
 * as settled. Fail-safe, not fail-fake: missing data lowers completeness
 * instead of being papered over with invented figures.
 */
import type { DataGap, SourceRef } from "./types.js";

export interface SectionQuality {
  section: string;
  present: boolean;
  critical: boolean;
  /** Age of the section's source at report time, seconds (null = unknown). */
  ageSeconds: number | null;
  sample: boolean;
}

export interface DataQualityInfo {
  /** Present sections / total sections, percent (0-100, 1 decimal). */
  completenessPct: number;
  sections: SectionQuality[];
  missingCritical: string[];
  /** True when any critical section is missing — score is provisional. */
  provisional: boolean;
  /** Oldest non-sample source age, seconds (null when all sample/unknown). */
  stalestAgeSeconds: number | null;
  note: string;
}

export interface QualitySectionInput {
  section: string;
  present: boolean;
  critical: boolean;
  source: SourceRef | null;
}

export function computeDataQuality(inputs: QualitySectionInput[], generatedAt: string, gaps: DataGap[] = []): DataQualityInfo {
  const genMs = new Date(generatedAt).getTime();
  const sections: SectionQuality[] = inputs.map((i) => {
    let ageSeconds: number | null = null;
    if (i.source && Number.isFinite(genMs)) {
      const t = new Date(i.source.retrievedAt).getTime();
      if (Number.isFinite(t)) ageSeconds = Math.max(0, Math.round((genMs - t) / 1000));
    }
    return { section: i.section, present: i.present, critical: i.critical, ageSeconds, sample: i.source?.sample === true };
  });
  const present = sections.filter((s) => s.present).length;
  const completenessPct = sections.length ? Math.round((present / sections.length) * 1000) / 10 : 0;
  const missingCritical = sections.filter((s) => s.critical && !s.present).map((s) => s.section);
  const liveAges = sections.filter((s) => s.present && !s.sample && s.ageSeconds !== null).map((s) => s.ageSeconds as number);
  const stalestAgeSeconds = liveAges.length ? Math.max(...liveAges) : null;
  const provisional = missingCritical.length > 0;
  const note = provisional
    ? `PROVISIONAL: critical section(s) missing (${missingCritical.join(", ")}). The risk score sums only what could be measured; treat the verdict as unsettled until the missing data is retrieved. ${gaps.length} data gap(s) recorded.`
    : `All critical sections present. Completeness ${completenessPct}% across ${sections.length} sections${stalestAgeSeconds !== null ? `; stalest live source ${stalestAgeSeconds}s old at generation` : ""}.`;
  return { completenessPct, sections, missingCritical, provisional, stalestAgeSeconds, note };
}

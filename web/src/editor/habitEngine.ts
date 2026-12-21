export type WorkflowActionKind = 'print' | 'edit' | 'template' | 'rfid' | 'rfq';

export interface JobHabitStats {
  docId: string;
  title: string;
  width: number;
  height: number;
  printCount: number;
  editCount: number;
  totalCopies: number;
  lastUsedAt: number;
}

export interface HabitProfile {
  schemaVersion: 1;
  totalPrints: number;
  totalEdits: number;
  printerCounts: Record<string, number>;
  industryCounts: Record<string, number>;
  copyHistory: number[];
  jobs: Record<string, JobHabitStats>;
}

const STORAGE_KEY = 'activelable.habits.v1';

export function createEmptyHabitProfile(): HabitProfile {
  return {
    schemaVersion: 1,
    totalPrints: 0,
    totalEdits: 0,
    printerCounts: {},
    industryCounts: {},
    copyHistory: [],
    jobs: {},
  };
}

export function loadHabitProfile(): HabitProfile {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return createEmptyHabitProfile();
    const parsed = JSON.parse(raw) as HabitProfile;
    if (parsed && parsed.schemaVersion === 1 && parsed.jobs) return parsed;
  } catch {
    // ignore storage errors
  }
  return createEmptyHabitProfile();
}

export function saveHabitProfile(profile: HabitProfile): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // ignore storage errors
  }
}

export function resetHabitProfile(): HabitProfile {
  const empty = createEmptyHabitProfile();
  saveHabitProfile(empty);
  return empty;
}

export function recordHabitEvent(
  profile: HabitProfile,
  event: {
    kind: WorkflowActionKind;
    docId?: string;
    title?: string;
    width?: number;
    height?: number;
    copies?: number;
    printer?: string;
    industry?: string;
    now?: number;
  },
): HabitProfile {
  const next: HabitProfile = structuredClone(profile);
  const ts = event.now ?? Date.now();

  if (event.kind === 'print') {
    next.totalPrints += 1;
    if (event.printer) {
      next.printerCounts[event.printer] = (next.printerCounts[event.printer] ?? 0) + 1;
    }
    if (event.copies && event.copies > 0) {
      next.copyHistory = [event.copies, ...next.copyHistory].slice(0, 20);
    }
  } else if (event.kind === 'edit' || event.kind === 'template') {
    next.totalEdits += 1;
  }

  if (event.industry && event.industry !== 'All') {
    next.industryCounts[event.industry] = (next.industryCounts[event.industry] ?? 0) + 1;
  }

  if (event.docId && event.title && event.width && event.height) {
    const existing = next.jobs[event.docId] ?? {
      docId: event.docId,
      title: event.title,
      width: event.width,
      height: event.height,
      printCount: 0,
      editCount: 0,
      totalCopies: 0,
      lastUsedAt: ts,
    };
    existing.title = event.title;
    existing.lastUsedAt = ts;
    if (event.kind === 'print') {
      existing.printCount += 1;
      existing.totalCopies += event.copies ?? 1;
    } else {
      existing.editCount += 1;
    }
    next.jobs[event.docId] = existing;
  }

  return next;
}

export interface LearnedInsights {
  topPrinter: string | null;
  preferredCopies: number;
  topIndustry: string | null;
  topJob: JobHabitStats | null;
  dominantMode: 'print_heavy' | 'design_heavy' | 'balanced' | 'learning';
  fastestSummary: string;
}

export function deriveLearnedInsights(profile: HabitProfile): LearnedInsights {
  const topPrinter =
    Object.entries(profile.printerCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const topIndustry =
    Object.entries(profile.industryCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // Mode (most frequent copy count), falling back to 10
  let preferredCopies = 10;
  if (profile.copyHistory.length > 0) {
    const freq = new Map<number, number>();
    for (const c of profile.copyHistory) {
      freq.set(c, (freq.get(c) ?? 0) + 1);
    }
    preferredCopies = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  const topJob =
    Object.values(profile.jobs).sort(
      (a, b) => b.printCount * 3 + b.editCount - (a.printCount * 3 + a.editCount),
    )[0] ?? null;

  let dominantMode: LearnedInsights['dominantMode'] = 'learning';
  const total = profile.totalPrints + profile.totalEdits;
  if (total >= 2) {
    if (profile.totalPrints > profile.totalEdits) dominantMode = 'print_heavy';
    else if (profile.totalEdits > profile.totalPrints) dominantMode = 'design_heavy';
    else dominantMode = 'balanced';
  }

  const fastestSummary = topJob
    ? `Fastest: Print "${topJob.title}" (${preferredCopies}×${topPrinter ? ` on ${topPrinter}` : ''})`
    : 'Learning your workflow — print or open a label to unlock 1-click personalized shortcuts.';

  return {
    topPrinter,
    preferredCopies,
    topIndustry,
    topJob,
    dominantMode,
    fastestSummary,
  };
}

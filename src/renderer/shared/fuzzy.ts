/**
 * Fuzzy subsequence matcher (plan Phase 11): case-insensitive, with
 * scoring exact-prefix > word-start > substring > subsequence.
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Score a query against a target; -1 means no match. */
export function fuzzyScore(query: string, target: string): number {
  const q = normalizeText(query).trim();
  const t = normalizeText(target);
  if (q === '') return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - (t.length - q.length);

  const wordStart = t.split(/[^a-z0-9]+/).some((word) => word.startsWith(q));
  if (wordStart) return 600;

  const substringIndex = t.indexOf(q);
  if (substringIndex >= 0) return 400 - substringIndex;

  // Subsequence match.
  let qi = 0;
  let lastIndex = -1;
  let firstIndex = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] === q[qi]) {
      if (firstIndex < 0) firstIndex = ti;
      lastIndex = ti;
      qi += 1;
    }
  }
  if (qi !== q.length) return -1;
  const span = lastIndex - firstIndex + 1;
  return Math.max(1, 200 - (span - q.length) * 4 - firstIndex);
}

export interface ScoredItem<T> {
  item: T;
  score: number;
}

/** Filter + rank items by fuzzy score against their text fields. */
export function fuzzyFilter<T>(
  items: readonly T[],
  query: string,
  getTexts: (item: T) => readonly string[],
): ScoredItem<T>[] {
  if (query.trim() === '') {
    return items.map((item) => ({ item, score: 0 }));
  }
  const results: ScoredItem<T>[] = [];
  for (const item of items) {
    let best = -1;
    for (const text of getTexts(item)) {
      const score = fuzzyScore(query, text);
      if (score > best) best = score;
    }
    if (best >= 0) results.push({ item, score: best });
  }
  results.sort((a, b) => b.score - a.score);
  return results;
}

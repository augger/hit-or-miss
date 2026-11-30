/** Short stable id for a question (FNV-1a hash of its text, base 36). Used to avoid repeats. */
export function qid(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Parse a list of question ids from untrusted input. */
export function cleanSeen(raw: unknown, max = 600): string[] {
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  return arr.filter((x): x is string => typeof x === 'string' && /^[a-z0-9]{1,8}$/.test(x)).slice(-max);
}

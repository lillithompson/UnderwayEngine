/**
 * Two pieces of plain data (records, arrays, strings, numbers, booleans,
 * null — what a document's content, a design or a panel's model is made of)
 * say the same thing: whatever order their keys were written in, with a key
 * holding `undefined` the same as no key (as JSON has it), and NaN the same
 * as NaN. An array is never the same as a record, whatever their keys.
 *
 * The one deep equality of the engine and its apps. Data is built in several
 * places and its keys come in a different order from each, so neither
 * identity nor `JSON.stringify` can tell an unchanged value from a changed
 * one. Allocates nothing — it walks the keys in place rather than listing
 * them — so it is safe at drag cadence (the scene graph's leaf probe), but
 * it walks the whole of both values: it is not for a per-tick path.
 */
export function samePlainData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return a !== a && b !== b; // both NaN
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let k = 0; k < a.length; k++) if (!samePlainData(a[k], b[k])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ra = a as Record<string, unknown>, rb = b as Record<string, unknown>;
  // Every key `a` holds a value under, `b` holds the same value under (so
  // holds one); and `b` holds a value under no more keys than `a` does.
  let held = 0;
  for (const k in ra) {
    if (!Object.prototype.hasOwnProperty.call(ra, k) || ra[k] === undefined) continue;
    if (!Object.prototype.hasOwnProperty.call(rb, k) || !samePlainData(ra[k], rb[k])) return false;
    held++;
  }
  for (const k in rb) {
    if (Object.prototype.hasOwnProperty.call(rb, k) && rb[k] !== undefined && --held < 0) return false;
  }
  return held === 0;
}

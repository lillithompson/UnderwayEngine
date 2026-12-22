// A host's chip on an outline row, the note under the rows, and the rows first
// placed first (OutlineObject.chip, SceneOutlineModel.note and firstAtTop).
// SceneOutlinePanel can't be imported here (it pulls in @expo/vector-icons,
// which has no node shim), so the wiring is pinned at the source, as
// outlineRowToggle.test.ts pins the third toggle's.
import { readFileSync } from 'fs';
import { join } from 'path';

const SRC = readFileSync(join(__dirname, '..', 'components', 'SceneOutlinePanel.tsx'), 'utf8');

it('the chip is after the grab half and before the eye, in the gap’s place, and a row without one keeps the gap', () => {
  const name = SRC.indexOf('{displayName}\n');
  const chip = SRC.indexOf('{chip ? (', name);
  const gap = SRC.indexOf('<View style={styles.rowGap} />', chip);
  const eye = SRC.indexOf('model.onToggleHidden(row.id)', gap);
  expect([name, chip, gap, eye].every((at) => at > -1)).toBe(true);
  expect(SRC.slice(chip, gap)).toContain('backgroundColor: chip.color');
  expect(SRC.slice(chip, gap)).toContain('{chip.label}');
  expect(SRC.slice(chip, gap)).not.toContain('panHandlers');
});

it('a row inside a chipped group is dim, and a selected one still reads as selected', () => {
  expect(SRC).toMatch(/insideChipped\(model\.objects, row\.id\) && styles\.rowTextDim,\s*selected && styles\.rowTextSelected/);
});

it('the note is under the rows, and only where there is one', () => {
  expect(SRC).toContain('{model.note ? <Text style={styles.note}>{model.note}</Text> : null}');
});

it('the order is turned about on its way into the tree and again on its way out of a drag', () => {
  expect(SRC).toContain('computeOutlineTree(model.objects, orderForTree(model.sceneOrder, model.firstAtTop))');
  expect(SRC).toMatch(/orderForTree\(\s*reparentToSceneOrder\([^)]*\), m\.firstAtTop,\s*\)/);
});

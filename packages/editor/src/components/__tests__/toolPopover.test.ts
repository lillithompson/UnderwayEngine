/**
 * The tool sheet (ToolPopover.tsx): every toolbar submenu that rises from
 * the bottom — the colour picker, Shapes, Symmetry, Blend, Layout — and
 * its ways out. Source pins — there is no renderer here, and the component
 * cannot be imported under the stubbed react-native.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const SHEET = readFileSync(resolve(__dirname, '..', 'ToolPopover.tsx'), 'utf8');

describe('the tool sheet’s header carries a Done (DrawBots report a6c2c414)', () => {
  test('the word is Done, a button that runs the same dismissal as the backdrop', () => {
    expect(SHEET).toContain("export const TOOL_POPOVER_DONE = 'Done';");
    expect(SHEET).toMatch(
      /<Pressable\n\s*style=\{styles\.done\}\n\s*onPress=\{onDismiss\}\n\s*hitSlop=\{10\}\n\s*accessibilityRole="button"\n\s*accessibilityLabel=\{TOOL_POPOVER_DONE\}\n\s*>/,
    );
    // The backdrop keeps its own close, so a tap off the sheet still works.
    expect(SHEET.split('onPress={onDismiss}').length - 1).toBe(2);
  });

  test('it wears the header’s ink, so it reads over a painted header too', () => {
    expect(SHEET).toContain('<Text style={[styles.doneLabel, { color: headerForeground }]}>{TOOL_POPOVER_DONE}</Text>');
  });

  test('it sits in the header block, at its right end, over the grabber’s row', () => {
    const header = SHEET.slice(SHEET.indexOf('<View style={styles.header}>'), SHEET.indexOf('<ScrollView'));
    expect(header).toContain('styles.done');
    expect(SHEET).toMatch(/done: \{\n\s*position: 'absolute',\n\s*top: 4,\n\s*right: 16,/);
  });
});

import { readFileSync } from 'fs';
import { resolve } from 'path';

// The slider's dress — the color picker's Opacity slider, adopted by every
// property page: a pill track carrying a ramp of the control's color, a
// ringed round thumb, the caption OVER the track and the value box beside
// it. The components are react-native and never render in node, so the
// look is pinned at the source, the way the other panel suites do it.

const read = (f: string) =>
  readFileSync(resolve(__dirname, '..', 'components', f), 'utf8');

describe('the shared Slider', () => {
  const SRC = read('Slider.tsx');

  it('is a pill track carrying a clear→full ramp of its color', () => {
    expect(SRC).toContain("import { LinearGradient } from 'expo-linear-gradient';");
    expect(SRC).toContain('const accentRamp = useMemo(() => sliderRampColors(accent), [accent]);');
    expect(SRC).toContain('colors={ramp as readonly [string, string, ...string[]]}');
    // …unless the caller hands one over: a hue slider's track is the wheel,
    // where the value is a POSITION rather than more-or-less of one colour.
    expect(SRC).toContain('const ramp = rampOverride && rampOverride.length >= 2 ? rampOverride : accentRamp;');
    expect(SRC).toContain("end={{ x: 1, y: 0 }}");
    expect(SRC).toMatch(/track:\s*\{\s*height:\s*SLIDER_TRACK,\s*borderRadius:\s*SLIDER_TRACK \/ 2,\s*overflow:\s*'hidden'/);
    // The ramp is the whole track, not a fill that resizes per move: the
    // only per-drag style change is the thumb's `left`. (The slim dress,
    // below, is the one that fills.)
    const ramp = SRC.slice(SRC.indexOf('  if (slim) {'));
    const rampDress = ramp.slice(ramp.indexOf('\n  return ('));
    expect(rampDress).toContain('<LinearGradient');
    expect(rampDress).not.toMatch(/width:\s*thumbLeft/);
  });

  it('has a slim dress for a host’s own sheet: a thin track filled to a white, ringed thumb, on the same gesture', () => {
    expect(SRC).toContain('slim?: { ring: string; ringWidth?: number; thumbFill?: string; thumb?: number; track?: number; trackRadius?: number };');
    expect(SRC).toContain('const thumb = slim ? slim.thumb ?? SLIM_THUMB : SLIDER_THUMB;');
    const slim = SRC.slice(SRC.indexOf('  if (slim) {'), SRC.indexOf('\n  return (', SRC.indexOf('  if (slim) {')));
    expect(slim).toContain('{...pan.panHandlers}');
    expect(slim).toContain('{ width: thumbLeft + thumb / 2, backgroundColor: accent }');
    expect(slim).toContain('style={[styles.slimThumb, { left: thumbLeft, borderColor: slim.ring }');
    expect(slim).not.toContain('LinearGradient');
    expect(SRC).toMatch(/slimThumb:\s*\{[^}]*backgroundColor:\s*'#ffffff'/);
  });

  it('shows the alpha checker under the ramp only when asked (an opacity slider)', () => {
    expect(SRC).toContain('{checker ? <CheckerboardFill /> : null}');
  });

  it('marks the value with the color inside a white ring, kept inside the track', () => {
    expect(SRC).toContain('backgroundColor: accent');
    expect(SRC).toMatch(/borderWidth:\s*THUMB_RING,\s*borderColor:\s*'#ffffff'/);
    // The thumb's center runs over trackW − thumb (the brush slider's
    // mapping), so at 100% it sits flush with the track's end.
    expect(SRC).toContain('brushSliderValueFromX(x, trackWRef.current, thumbRef.current, dragRef.current)');
    expect(SRC).toContain('const thumbLeft = clamped * Math.max(0, trackW - thumb);');
    expect(SRC).toContain('export const SLIDER_THUMB = SLIDER_TRACK');
  });

  it('stands exactly the control line submenuHeight budgets for it', () => {
    expect(SRC).toContain("import { SLIDER_CONTROL } from '../logic/submenuHeight';");
    expect(SRC).toMatch(/hit:\s*\{\s*height:\s*SLIDER_CONTROL/);
  });
});

describe('the slider row', () => {
  const bar = read('effectBar.tsx');

  it('puts the caption over a full-width track, the value box on the right', () => {
    // A column: caption, gap, control line — not the old label-beside-track row.
    expect(bar).toMatch(/row:\s*\{\s*height:\s*ROW_SLIDER,\s*gap:\s*SLIDER_LABEL_GAP\s*\}/);
    expect(bar).toMatch(/rowControl:\s*\{\s*flexDirection:\s*'row',[^}]*height:\s*SLIDER_CONTROL/);
    expect(bar).toMatch(/rowLabel:\s*\{[^}]*lineHeight:\s*SLIDER_LABEL,[^}]*textTransform:\s*'uppercase'/);
  });

  it('lets a color picker pass its color, the checker, and a dark caption', () => {
    expect(bar).toContain('checker={checker}');
    expect(bar).toContain('accent={accent ?? CONTROL_ACCENT}');
    expect(bar).toContain('onDark ? styles.rowLabelDark : null');
  });

  it('drops the caption line, and its height, when a host hides it', () => {
    // A hue row floated as bare chrome (the brush's, under the toolbar)
    // asks for the track and the circle alone — and is then exactly as
    // tall as the control, not a caption's worth taller.
    expect(bar).toContain('{hideLabel ? null : <Text style={styles.rowLabel}>{label}</Text>}');
    expect(bar).toContain('style={[hideLabel ? styles.rowBare : styles.row, disabled ? styles.rowDisabled : null]}');
    expect(bar).toMatch(/rowBare:\s*\{\s*height:\s*SLIDER_CONTROL\s*\}/);
    // The name still reaches a screen reader through the trailing circle.
    expect(bar).toContain('accessibilityLabel={`${label} color, open picker`}');
  });

  it('keeps the 50pt label column for the segmented rows only', () => {
    expect(bar).toMatch(/segLabel:\s*\{\s*width:\s*50/);
    expect(bar).not.toMatch(/rowLabel:\s*\{\s*width:\s*50/);
  });
});

describe('every Opacity row', () => {
  it('shows the alpha checker under its ramp, in the property bars too', () => {
    for (const f of ['OpacityBar.tsx', 'EffectsBar.tsx', 'TintBar.tsx']) {
      const src = read(f);
      const at = src.indexOf('label="Opacity"');
      expect([f, at >= 0]).toEqual([f, true]);
      const row = src.slice(src.lastIndexOf('<SliderRow', at), src.indexOf('/>', at));
      expect([f, /\schecker\s/.test(row)]).toEqual([f, true]);
    }
    // Soften is not an opacity: no checker.
    const opacity = read('OpacityBar.tsx');
    const soften = opacity.slice(opacity.indexOf('label="Soften"'), opacity.indexOf('/>', opacity.indexOf('label="Soften"')));
    expect(soften).not.toContain('checker');
  });

  it('ramps in the color it controls where there is one', () => {
    expect(read('EffectsBar.tsx')).toContain('accent={rgbCss(withAlpha(effect.color, 1))}');
    expect(read('TintBar.tsx')).toContain("accent={shown.type === 'solid' ? rgbCss(withAlpha(shown.solid, 1)) : undefined}");
  });
});

describe('the color pickers', () => {
  it('both draw their Opacity as the shared row: the color over the checker, dark caption', () => {
    const ui = read('ColorPickerModal.tsx');
    const row = ui.slice(ui.indexOf('<SliderRow'), ui.indexOf('/>', ui.indexOf('<SliderRow')));
    expect(row).toContain('label="Opacity"');
    expect(row).toContain('accent={rgbCss(withAlpha(model.color, 1))}');
    expect(row).toContain('checker');
    expect(row).toContain('onDark');
    expect(ui).not.toContain("from './Slider'");
  });
});

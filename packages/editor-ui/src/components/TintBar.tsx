import React, { useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { VALUE_DRAG_SURFACE } from '../logic/slider';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { RGBLike, TintModel } from '../adapter';
import { isTranslucent, rgbCss, withAlpha } from '../logic/hsv';
import {
  TINT_ANGLE_MAX,
  TINT_BLENDS,
  TINT_TYPES,
  addStop,
  canRemoveStop,
  moveStop,
  nearestStopIndex,
  rampGradient,
  removeStop,
  tintBlendLabel,
} from '../logic/tint';
import { PANEL_INK, PANEL_INK_DIM, PANEL_TRACK } from '../theme';
import { CheckerboardFill, ColorSwatchFill } from './ColorSwatch';
import { ROW_PILL } from '../logic/submenuHeight';
import {
  ACCENT, BarBody, ColorSliderRow, Hint, LABEL, PILL_CHEVRON, PILL_TRACK,
  SegmentedRow, SHEET_BG, SHEET_BORDER, SHEET_LABEL, SHEET_ROW_ACTIVE,
  SHEET_TEXT, SliderRow,
} from './effectBar';

// The image Tint page (design "6a"): its contents vary by Type:
//   • Type      — segmented Solid / Linear / Radial (unless `solidOnly`, which
//                 drops the control, the gradient rows and the Blend row — the
//                 shape Fill page, where a fill is always one flat color
//                 composited normally).
//   • Stops     — a positional gradient editor with draggable stops + add /
//                 delete (gradient modes only). A gradient's colours are its
//                 stops', picked through the swatch on each handle.
//   • Angle     — the linear gradient angle (Linear only).
//   • Color     — the flat fill's own hue (`solidOnly` + `onColor`), where a
//                 gradient has its stops instead.
//   • Opacity   — the whole tint layer's opacity (always).
//   • Blend     — a pill opening the blend-mode sheet (always).
// It's a sibling of the Shadow / Border / Crop / Text pages and shares their
// row grammar (see effectBar.tsx); the sheet around it is the
// ObjectPropertiesPanel's, shared with those pages. The tint is a
// non-destructive overlay composited onto the image with the chosen blend
// mode + opacity.

// Sheet tokens are shared with the Text bar's font sheet (design 5a/6a) and
// come from effectBar.tsx — this file used to keep a private copy of all six.
// Stop-editor tokens: a stop rides ON the gradient ramp, so its ring is drawn
// against arbitrary colors, not the bar. Unselected stays white-ish (readable
// over a dark stop); selected is the panel's ink, matching the toolbar.
const STOP_BAR_BORDER = 'rgba(42,42,42,0.18)';
const BTN_TRACK = PANEL_TRACK;
const STOP_SELECTED = PANEL_INK;
const STOP_UNSELECTED = 'rgba(255,255,255,0.85)';

/** The stop bar's gradient fill (expo LinearGradient): a left→right ramp,
 *  the positional view the stops are dragged along. (Its 135° form was the
 *  aside swatch's, which the Color page replaced.) */
function Ramp({ tint }: { tint: TintModel }) {
  if (tint.type === 'solid') {
    return <ColorSwatchFill color={tint.solid} />;
  }
  const { colors, locations } = rampGradient(tint.stops);
  return (
    <>
      {/* rampGradient emits rgba() for any stop the picker gave an opacity, so
          a partly-transparent ramp needs the checker behind it to read as
          transparent rather than as a muddier gradient. */}
      {tint.stops.some((s) => isTranslucent(s.color)) ? <CheckerboardFill /> : null}
      <LinearGradient
        colors={colors as [string, string, ...string[]]}
        locations={locations as [number, number, ...number[]]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
    </>
  );
}

/** The Stops row: a positional gradient editor (always a left→right ramp) with
 *  draggable stop handles, plus + (add) and trash (delete) buttons. */
function StopBar({ tint, onChange, onCommit, onAdd, onRemove, onDragActiveChange }: {
  tint: TintModel;
  onChange: (t: TintModel) => void;
  onCommit: (t: TintModel) => void;
  onAdd: () => void;
  onRemove: () => void;
  /** Fires true on touch-down and false on release so the panel can suspend its
   *  carousel-swipe / swipe-to-dismiss while a stop is being dragged. */
  onDragActiveChange?: (active: boolean) => void;
}) {
  const [barWidth, setBarWidth] = useState(0);
  // The PanResponder is created once; refs feed it the latest tint / geometry,
  // the stop it grabbed on touch-down, and the current callbacks.
  const tintRef = useRef(tint);
  tintRef.current = tint;
  const widthRef = useRef(0);
  widthRef.current = barWidth;
  const activeIdx = useRef(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onDragActiveRef = useRef(onDragActiveChange);
  onDragActiveRef.current = onDragActiveChange;

  const posFor = (locationX: number): number => {
    const w = widthRef.current || 1;
    return Math.max(0, Math.min(1, locationX / w));
  };

  const endDrag = () => {
    onCommitRef.current(tintRef.current);
    onDragActiveRef.current?.(false);
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the drag: don't let the panel's carousel / dismiss pan steal it
      // mid-gesture (a horizontal / downward stop drag isn't a menu swipe).
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        // Touch-down selects the nearest stop and jumps it to the touch point.
        // Signal the panel to stand its swipe gestures down for the drag.
        onDragActiveRef.current?.(true);
        const pos = posFor(e.nativeEvent.locationX);
        activeIdx.current = nearestStopIndex(tintRef.current, pos);
        onChangeRef.current(moveStop(tintRef.current, activeIdx.current, pos));
      },
      onPanResponderMove: (e) => {
        onChangeRef.current(moveStop(tintRef.current, activeIdx.current, posFor(e.nativeEvent.locationX)));
      },
      // One coalesced undo entry per continuous drag.
      onPanResponderRelease: endDrag,
      onPanResponderTerminate: endDrag,
    }),
  ).current;

  const onLayout = (e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width);

  return (
    <View style={styles.stopRow}>
      <Text style={styles.rowLabel}>Stops</Text>
      {/* The bar owns the drag; its hit area extends the full row height (≥44pt)
          so a stop is easy to grab. */}
      <View style={styles.stopBarHit} {...pan.panHandlers}>
        <View style={styles.stopBar} onLayout={onLayout}>
          {/* Clip the ramp fill to the rounded bar; handles sit above and
              overflow it (the outer bar is overflow-visible). */}
          <View style={styles.stopBarClip}>
            <Ramp tint={tint} />
          </View>
          {tint.stops.map((s, i) => (
            <View
              key={i}
              pointerEvents="none"
              style={[
                styles.stopHandle,
                {
                  left: s.position * barWidth - STOP_HANDLE / 2,
                  borderWidth: i === tint.selectedStop ? 3 : 1.5,
                  borderColor: i === tint.selectedStop ? STOP_SELECTED : STOP_UNSELECTED,
                },
              ]}
            >
              {/* Inner clip layer, not `overflow: hidden` on the handle: that
                  would clip the handle's own drop shadow away too. */}
              <View style={styles.stopHandleClip}>
                <ColorSwatchFill color={s.color} />
              </View>
            </View>
          ))}
        </View>
      </View>
      <Pressable style={styles.stopBtn} onPress={onAdd} accessibilityRole="button" accessibilityLabel="Add stop">
        <MaterialCommunityIcons name="plus" size={17} color={PANEL_INK} />
      </Pressable>
      <Pressable
        style={[styles.stopBtn, !canRemoveStop(tint) && styles.stopBtnDisabled]}
        onPress={canRemoveStop(tint) ? onRemove : undefined}
        disabled={!canRemoveStop(tint)}
        accessibilityRole="button"
        accessibilityLabel="Delete stop"
        accessibilityState={{ disabled: !canRemoveStop(tint) }}
      >
        <MaterialCommunityIcons name="trash-can-outline" size={17} color={PANEL_INK_DIM} />
      </Pressable>
    </View>
  );
}

/** The Blend row: a pill showing the current mode, tapping it opens the sheet. */
function BlendRow({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <View style={styles.pillRow}>
      <Text style={styles.rowLabel}>Blend</Text>
      <Pressable style={styles.pill} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Blend: ${label}`}>
        <Text style={styles.pillText} numberOfLines={1}>{label}</Text>
        <MaterialCommunityIcons name="chevron-down" size={16} color={PILL_CHEVRON} />
      </Pressable>
    </View>
  );
}

/** The blend sheet: presented over the bar; a scrollable list of modes with a
 *  checkmark on the current one, and Done. (Same pattern as the font sheet.) */
function BlendSheet({ current, onPick, onClose }: {
  current: TintModel['blend'];
  onPick: (blend: TintModel['blend']) => void;
  onClose: () => void;
}) {
  return (
    <View style={styles.sheet}>
      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>BLEND MODE</Text>
        <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Done">
          <Text style={styles.sheetDone}>Done</Text>
        </Pressable>
      </View>
      <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
        {TINT_BLENDS.map((b) => {
          const active = b.value === current;
          return (
            <Pressable
              key={b.value}
              onPress={() => onPick(b.value)}
              style={[styles.sheetRow, active && styles.sheetRowActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={b.label}
            >
              <Text style={styles.sheetRowLabel} numberOfLines={1}>{b.label}</Text>
              {active ? <MaterialCommunityIcons name="check" size={18} color={ACCENT} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function TintBar({
  tint, solidOnly, onChange, onCommit, onColor, colorNote, onPickColor, onAddStop, onSheetOpenChange,
}: {
  /** Solid color only: the Type segmented control, the gradient rows and the
   *  Blend row are dropped, and every edit writes `type: 'solid'` and
   *  `blend: 'normal'` — the shape Fill page, where a fill is always one flat
   *  color composited normally. A legacy gradient or blended fill renders
   *  until its first edit here, which flattens it. */
  solidOnly?: boolean;
  tint: TintModel;
  /** Live preview (stop / slider drag, stop selection). */
  onChange: (t: TintModel) => void;
  /** Commit as one undo step (release, Type / blend pick, stop add / delete). */
  onCommit: (t: TintModel) => void;
  /** The solid fill's own colour, live while the hue row drags and once on
   *  release. Given (with `solidOnly`) it renders that row above Opacity; the
   *  fill IS a colour, so its page is where that colour reads. Absent leaves
   *  the page its Opacity slider alone — a host with no fill colour to write.
   *
   *  The colour shown comes from `tint.solid`, i.e. off the MODEL rather than
   *  the panel's draft: the picker below changes it externally, and a row that
   *  read its own writes back would stand still while the object recoloured. */
  onColor?: (color: RGBLike, committed: boolean) => void;
  /** Why the host colours the fill itself (with `solidOnly`): the Color row
   *  is drawn DISABLED, showing the fill's colour, with this line under
   *  it, and writes nothing — `onColor` is not read. */
  colorNote?: string;
  /** Open the full colour picker — the hue row's trailing circle (saturation,
   *  brightness and alpha live there), and the gradient stop editor's swatch. */
  onPickColor: () => void;
  /** Add a stop (commits) then open the color picker on it — the app sequences
   *  the picker so a fresh stop is never a dead end. */
  onAddStop: () => void;
  /** Fires when the blend sheet opens / closes so the panel can suspend its
   *  swipe-to-dismiss gesture (same as the Text bar's font sheet). */
  onSheetOpenChange?: (open: boolean) => void;
}) {
  const [sheetOpen, setSheetOpenState] = useState(false);
  const setSheetOpen = (open: boolean) => {
    setSheetOpenState(open);
    onSheetOpenChange?.(open);
  };
  // Solid-only: the bar reads AND writes the tint as a solid at Normal blend,
  // so the first committed edit flattens a legacy gradient or blended fill
  // (the model's retained `solid` color) rather than silently keeping an
  // uneditable ramp or blend alive.
  const shown = solidOnly ? { ...tint, type: 'solid' as const, blend: 'normal' as const } : tint;
  const set = (patch: Partial<TintModel>, committed: boolean) =>
    (committed ? onCommit : onChange)({ ...shown, ...patch });

  const isGradient = shown.type !== 'solid';

  return (
    <View>
      <BarBody>
        {!solidOnly && (
          <SegmentedRow
            label="Type"
            options={TINT_TYPES}
            value={shown.type}
            onChange={(type) => set({ type }, true)}
          />
        )}
        {isGradient ? (
          <StopBar
            tint={shown}
            onChange={(t) => onChange(t)}
            onCommit={(t) => onCommit(t)}
            onAdd={onAddStop}
            onRemove={() => onCommit(removeStop(shown))}
            // Suspend the panel's carousel-swipe / dismiss while dragging a stop
            // (reuses the same stand-down flag the blend sheet raises).
            onDragActiveChange={onSheetOpenChange}
          />
        ) : null}
        {shown.type === 'linear' ? (
          <SliderRow
            label="Angle"
            value={shown.angle / TINT_ANGLE_MAX}
            apply={(t, c) => set({ angle: Math.round(t * TINT_ANGLE_MAX) }, c)}
            readout={{
              text: `${Math.round(shown.angle)}°`,
              commit: (n) => set({ angle: Math.round(Math.min(Math.max(n, 0), TINT_ANGLE_MAX)) }, true),
            }}
          />
        ) : null}
        {/* …the fill's own colour, on the slider's own proportions: the hue
            wheel along the track, the colour under the thumb, and the circle
            at the end opening the full picker. It sits HERE, on the page of
            the thing it colours, where it was a row of a shared Color page a
            tab away — a page called Fill that could not set the fill colour. */}
        {solidOnly && colorNote ? (
          <>
            <ColorSliderRow label="Color" color={shown.solid} disabled onColor={noColor} onOpenPicker={noPicker} />
            <Hint>{colorNote}</Hint>
          </>
        ) : solidOnly && onColor ? (
          <ColorSliderRow
            label="Color"
            color={shown.solid}
            onColor={onColor}
            onOpenPicker={onPickColor}
          />
        ) : null}
        {/* The tint ramping up over the alpha checker: a solid tint's own
            color, a gradient's the control accent (no one color to ramp). */}
        <SliderRow
          label="Opacity"
          value={shown.opacity}
          accent={shown.type === 'solid' ? rgbCss(withAlpha(shown.solid, 1)) : undefined}
          checker
          apply={(t, c) => set({ opacity: t }, c)}
        />
        {!solidOnly && (
          <BlendRow label={tintBlendLabel(shown.blend)} onOpen={() => setSheetOpen(true)} />
        )}
      </BarBody>
      {sheetOpen ? (
        <BlendSheet
          current={shown.blend}
          onPick={(blend) => { set({ blend }, true); setSheetOpen(false); }}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </View>
  );
}

/** A disabled Color row's handlers: it writes nothing. */
const noColor = (): void => {};
const noPicker = (): void => {};

// The stop handle diameter (design: 20pt).
const STOP_HANDLE = 20;

const styles = StyleSheet.create({
  rowLabel: { width: 50, color: LABEL, fontSize: 12 },
  // Stops row: label + gradient bar (fills) + the two 28pt buttons.
  stopRow: { flexDirection: 'row', alignItems: 'center', height: ROW_PILL, gap: 10 },
  // The drag hit area fills the row height (≥44pt effective) around the 28pt bar.
  stopBarHit: { flex: 1, height: ROW_PILL, justifyContent: 'center', ...VALUE_DRAG_SURFACE },
  stopBar: {
    height: 28, borderRadius: 8, borderWidth: 1, borderColor: STOP_BAR_BORDER, overflow: 'visible',
  },
  // Inner clip carrying the gradient fill (rounded to match the bar).
  stopBarClip: { ...StyleSheet.absoluteFillObject, borderRadius: 8, overflow: 'hidden', backgroundColor: PANEL_TRACK },
  stopHandle: {
    position: 'absolute', top: (28 - STOP_HANDLE) / 2, width: STOP_HANDLE, height: STOP_HANDLE,
    borderRadius: STOP_HANDLE / 2,
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },
  // The stop's color is a ColorSwatchFill child (so a translucent stop shows
  // its checkerboard), clipped to the handle's circle inside its border.
  stopHandleClip: { ...StyleSheet.absoluteFillObject, borderRadius: STOP_HANDLE / 2, overflow: 'hidden' },
  stopBtn: {
    width: 28, height: 28, borderRadius: 8, backgroundColor: BTN_TRACK,
    alignItems: 'center', justifyContent: 'center',
  },
  stopBtnDisabled: { opacity: 0.4 },
  // Blend pill row.
  pillRow: { flexDirection: 'row', alignItems: 'center', height: ROW_PILL },
  pill: {
    flex: 1, height: 32, flexDirection: 'row', alignItems: 'center',
    backgroundColor: PILL_TRACK, borderRadius: 9, paddingHorizontal: 12,
  },
  pillText: { flex: 1, color: SHEET_TEXT, fontSize: 13.5 },
  // Blend sheet — presented over the page, rising from its foot.
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: 320,
    backgroundColor: SHEET_BG, borderWidth: 1, borderColor: SHEET_BORDER,
    borderRadius: 14, padding: 8,
    // Half the dark scheme's shadow opacity: over a light bar this only has to
    // read as a layer above, not as a hole punched through it.
    shadowColor: '#000', shadowOpacity: 0.32, shadowRadius: 34, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, paddingTop: 4, paddingBottom: 8 },
  sheetTitle: { color: SHEET_LABEL, fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  sheetDone: { color: ACCENT, fontSize: 13 },
  sheetList: { flexGrow: 0 },
  sheetRow: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 9, paddingHorizontal: 12 },
  sheetRowActive: { backgroundColor: SHEET_ROW_ACTIVE },
  sheetRowLabel: { flex: 1, color: SHEET_TEXT, fontSize: 15 },
});

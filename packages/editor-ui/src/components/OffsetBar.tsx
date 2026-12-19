import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { OffsetCopiesSpec, OpacityModel, RGBLike } from '../adapter';
import {
  EffectButton, FadeSliderRow, GroupedBody, NoteRow, RowGroup, SECTION_TABS_GROUP_RADIUS,
  SectionTabs, SegmentedRow, SliderRow,
} from './effectBar';
import {
  RINGS_MAX, RINGS_MIN, RING_GAP_MAX, RING_GAP_MIN, offsetFor, offsetSeededFrom, ringGap, ringsFitNote,
} from '../logic/offset';
import type { StickyOffset } from '../logic/offset';
import { GROUP_PAD, ROW_SLIDER } from '../logic/submenuHeight';

// The Offset page, on every vector shape and line (report db7f56dd): rings
// that stand a fixed distance off the object's edge, each as far past the
// one before. A closed shape's go outside it or inside it; an open line's
// surround it.
//
// It is the Copies page (TransformBar.tsx) with another question asked, and
// works as that does: the settings are the page's own draft, reported live
// so the host can ghost what a press would lay down, remembered a level up
// but for the count, and spent by Create. One tabbed box of three faces, all
// the same height, so the page never resizes under a tab press.

/** The page's three faces: how many rings, where they stand, and how much
 *  of the object's ink the last one keeps. */
export type OffsetSection = 'copies' | 'offset' | 'color';

const SECTIONS = [
  { value: 'copies' as const, label: 'Copies' },
  { value: 'offset' as const, label: 'Offset' },
  { value: 'color' as const, label: 'Color' },
];

const SIDES = [
  { value: 'outside' as const, label: 'Outside' },
  { value: 'inside' as const, label: 'Inside' },
];

const gapToT = (cells: number) => (cells - RING_GAP_MIN) / (RING_GAP_MAX - RING_GAP_MIN);
const tToGap = (t: number) => ringGap(RING_GAP_MIN + t * (RING_GAP_MAX - RING_GAP_MIN));

export function OffsetBar({
  onCreate, onPreview, section, onSection, sticky, onSticky, encloses, fit, ink, fadeColor,
  fadeInk, onOpenFadePicker,
}: {
  onCreate: (spec: OffsetCopiesSpec) => void;
  /** The live draft: every change while the page is up, null on the way out. */
  onPreview?: (spec: OffsetCopiesSpec | null) => void;
  section: OffsetSection;
  onSection: (section: OffsetSection) => void;
  /** What the page remembers, and each patch a control writes to it. */
  sticky?: StickyOffset;
  onSticky?: (patch: Partial<OffsetCopiesSpec>) => void;
  /** Whether the object has an inside to offset into; without one the side
   *  is not asked. */
  encloses: boolean;
  /** How many of the draft's rings there is room for, where the host has
   *  said: an inside runs out. */
  fit?: number;
  /** The object's own ink, its fade target and the picker that sets it: the
   *  Copies page's Color face, for the same reasons (TransformBar.tsx). */
  ink?: Pick<OpacityModel, 'opacity' | 'fade'>;
  fadeColor?: RGBLike;
  fadeInk?: RGBLike;
  onOpenFadePicker?: () => void;
}) {
  const [draft, setDraft] = useState<OffsetCopiesSpec>(() => offsetSeededFrom(ink, sticky));
  const stickyRef = useRef(onSticky);
  stickyRef.current = onSticky;
  const set = (patch: Partial<OffsetCopiesSpec>) => {
    stickyRef.current?.(patch);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  useEffect(() => { previewRef.current?.(offsetFor(draft, encloses)); }, [draft, encloses]);
  useEffect(() => () => { previewRef.current?.(null); }, []);
  const note = ringsFitNote(draft.count, fit);
  return (
    <GroupedBody>
      <RowGroup>
        <SectionTabs
          options={SECTIONS}
          value={section}
          onChange={onSection}
          pad={GROUP_PAD}
          radius={SECTION_TABS_GROUP_RADIUS}
        />
        {section === 'copies' ? (
          <>
            <SliderRow
              label="Copies"
              value={(draft.count - RINGS_MIN) / (RINGS_MAX - RINGS_MIN)}
              apply={(t) => set({ count: Math.round(RINGS_MIN + t * (RINGS_MAX - RINGS_MIN)) })}
              readout={{
                text: String(draft.count),
                commit: (n) => set({ count: Math.round(Math.min(RINGS_MAX, Math.max(RINGS_MIN, n))) }),
              }}
            />
            {/* The second row's place, held whether or not there is a word
                to say in it, so the faces stand the same height. */}
            <View style={{ height: ROW_SLIDER, justifyContent: 'center' }}>
              {note ? <NoteRow text={note} /> : null}
            </View>
          </>
        ) : section === 'offset' ? (
          <>
            <SliderRow
              label="Distance"
              value={gapToT(draft.distance)}
              apply={(t) => set({ distance: tToGap(t) })}
              readout={{ text: String(draft.distance), commit: (n) => set({ distance: ringGap(n) }) }}
            />
            <View style={{ height: ROW_SLIDER, justifyContent: 'center' }}>
              {encloses ? (
                <SegmentedRow
                  label="Side"
                  options={SIDES}
                  value={draft.side}
                  onChange={(side) => set({ side })}
                />
              ) : null}
            </View>
          </>
        ) : (
          <>
            {onOpenFadePicker && fadeColor ? (
              <FadeSliderRow
                label="Fade"
                value={draft.finalFade}
                color={fadeColor}
                from={fadeInk}
                apply={(t) => set({ finalFade: Math.round(t * 100) / 100 })}
                onOpenPicker={onOpenFadePicker}
              />
            ) : null}
            <SliderRow
              label="Opacity"
              value={draft.finalOpacity}
              checker
              apply={(t) => set({ finalOpacity: Math.round(t * 100) / 100 })}
            />
          </>
        )}
      </RowGroup>
      <EffectButton label="Create" onPress={() => onCreate(offsetFor(draft, encloses))} />
    </GroupedBody>
  );
}

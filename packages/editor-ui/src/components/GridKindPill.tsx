import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { GridKindName } from '../adapter';
import { STATE_ACTIVE } from '../theme';
import {
  FLOATING_CAPSULE_BG, FLOATING_CAPSULE_DIVIDER, FLOATING_CAPSULE_FONT_SIZE, FLOATING_CAPSULE_HEIGHT,
  FLOATING_CAPSULE_INK,
} from '@/editor/components/floatingCapsuleStyle';

// The kinds of grid a format offers, as the grid-snap capsule shows them
// beside itself while it is held (GridQuickActionPanel): one segment a kind,
// its mark and its name, the page's own lit. It wears the floating capsules'
// look (floatingCapsuleStyle), a radio pill like the mode capsule under the
// toolbar, a size down from the column's round buttons it stands next to.

type MCIName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** What each kind is called, and the mark it is shown by. */
export const GRID_KIND_FACE: Record<GridKindName, { label: string; icon: string }> = {
  squares: { label: 'Squares', icon: 'square-outline' },
  triangles: { label: 'Triangles', icon: 'triangle-outline' },
};

export function GridKindPill({ kinds, current, onPick }: {
  kinds: readonly GridKindName[];
  current: GridKindName;
  onPick: (kind: GridKindName) => void;
}) {
  return (
    <View style={styles.pill} accessibilityRole="radiogroup">
      {kinds.map((kind, i) => {
        const on = kind === current;
        const { label, icon } = GRID_KIND_FACE[kind];
        return (
          <React.Fragment key={kind}>
            {i > 0 ? <View style={styles.divider} /> : null}
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={`${label} grid`}
              accessibilityState={{ checked: on }}
              onPress={() => onPick(kind)}
              style={[styles.segment, on ? styles.lit : null]}
            >
              <MaterialCommunityIcons name={icon as MCIName} size={14} color={FLOATING_CAPSULE_INK} />
              <Text style={styles.word}>{label}</Text>
            </Pressable>
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    height: FLOATING_CAPSULE_HEIGHT + 4,
    borderRadius: (FLOATING_CAPSULE_HEIGHT + 4) / 2,
    borderWidth: 2,
    borderColor: FLOATING_CAPSULE_INK,
    backgroundColor: FLOATING_CAPSULE_BG,
    overflow: 'hidden',
  },
  divider: { width: 1, backgroundColor: FLOATING_CAPSULE_DIVIDER },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: FLOATING_CAPSULE_HEIGHT,
  },
  lit: { backgroundColor: STATE_ACTIVE },
  word: { color: FLOATING_CAPSULE_INK, fontSize: FLOATING_CAPSULE_FONT_SIZE, fontWeight: '600' },
});

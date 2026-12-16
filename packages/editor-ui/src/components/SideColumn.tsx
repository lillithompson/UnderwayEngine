import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

// A column of capsules down one side of the canvas, centred in its height
// (GridQuickActionPanel, UndoRedoPanel). `clearBottom` is what an app has
// standing at the foot of the canvas, in px off it: the column stays centred
// while it fits over that, and rides up only as far as it must on a screen
// too short for both. The slack over and under the capsules does it, so
// nothing measures the screen.

export function SideColumn({ style, clearBottom = 0, children }: {
  style: StyleProp<ViewStyle>;
  clearBottom?: number;
  children: React.ReactNode;
}) {
  return (
    <View style={style} pointerEvents="box-none">
      <View style={styles.slack} pointerEvents="none" />
      {children}
      <View style={[styles.slack, { minHeight: clearBottom }]} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  slack: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
});

// Public surface of @underway/editor-ui.
//
// Adapter types + theme + logic are pure (no react-native) and safe to
// import from anywhere; they are unit-tested in a node environment.
// Components are React Native (react-native-web on the web target) and are
// added per phase — import them only from UI code.

export * from './adapter';
export * from './theme';
export * from './logic/outlineTree';
export * from './logic/dragReorder';
export * from './logic/rename';
export * from './logic/toolbarBehavior';
export * from './logic/hsv';
export * from './logic/eyedropper';
export * from './logic/imageEdit';
export * from './logic/svgEdit';
export * from './logic/patternEdit';
export * from './logic/recentList';
export * from './logic/layout';
export * from './logic/multiOptions';
export * from './logic/tint';
export * from './logic/secondTap';
export * from './logic/lineStyle';
export * from './logic/offset';

// Components (React Native).
export { SceneOutlinePanel } from './components/SceneOutlinePanel';
export { RenameModal } from './components/RenameModal';
export { CapsuleButton } from './components/CapsuleButton';
export { TopBar } from './components/TopBar';
export { UndoRedoPanel } from './components/UndoRedoPanel';
export {
  BrushControlsPanel, FLOATING_SLIDER_BOTTOM, FloatingSliderRow,
} from './components/BrushControlsPanel';
export { GridQuickActionPanel } from './components/GridQuickActionPanel';
export { ObjectPropertiesPanel } from './components/ObjectPropertiesPanel';
// The Tiles takeover on its own: hosts can open the full tile-choosing
// sheet from chrome outside the Tiles bar (the tile radial's '…').
export { PatternTileModal } from './components/PatternTileModal';
export { ColorPickerModal } from './components/ColorPickerModal';
// Exported so a host painting its own preview of a picked color (a canvas
// overlay, a custom swatch) shows opacity the same way the package does.
export { CheckerboardFill, ColorSwatchFill } from './components/ColorSwatch';
export { EyedropperOverlay } from './components/EyedropperOverlay';
export { EndpointsBar } from './components/EndpointsBar';
export { LineStyleBar } from './components/LineStyleBar';
export { LayoutBar } from './components/LayoutBar';
// A HOST page of the Edit sheet, and its rows, for a host that draws one
// of its own pages somewhere else too (a making flow's step): the same
// grammar the panel draws them in.
export { CardSlotsRow, HostPageBar, HostRow } from './components/HostPageBar';
export { SwatchStateRow } from './components/SwatchStateRow';

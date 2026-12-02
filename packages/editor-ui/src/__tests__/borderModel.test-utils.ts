import type { BorderModel, RGBLike } from '../adapter';

// The Border and Stroke pages' model as a suite builds it, in the engine or
// in an app (DrawBots report 4013cb9b): one builder, so a change to
// `BorderModel` is made here and not in each suite that drags a stroke.

/** The ink the panel suites draw in. */
export const INK: RGBLike = { r: 40, g: 40, b: 40 };

/** A centred stroke `width` cells wide, `dash` its dash density (0 solid). */
export const stroke = (width: number, dash = 0, color: RGBLike = INK): BorderModel => ({
  width, position: 'center', dash, color,
});

// All target geometry is in millimetres. Origin is the bullseye centre, +x right, +y down.
// target.html prints from these numbers and scoring reads them, so they always agree.

export const PAPER = { width: 215.9, height: 279.4 }; // US Letter

export const ANCHOR_SIZE = 20;

// Anchor square centres, in the order the user taps them during calibration.
export const ANCHORS = [[-80, -110], [80, -110], [80, 110], [-80, 110]];
export const ANCHOR_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

// Scoring rings, innermost first. 10 ring is 22 mm across, each ring adds 11 mm of radius.
export const RINGS = [10, 9, 8, 7, 6, 5].map((score, i) => ({ score, radius: 11 * (i + 1) }));
export const OUTER_RADIUS = RINGS[RINGS.length - 1].radius;

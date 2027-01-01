/** One for each player, dark enough for white letters on them. */
const COLORS = ["#2563eb", "#c2410c", "#15803d", "#a21caf", "#0e7490", "#be123c"];

export const playerColor = (color: number) => COLORS[color % COLORS.length];

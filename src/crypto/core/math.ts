/** Step rounding without binary floating point dust. */

export function decimalsOf(step: number): number {
  if (!(step > 0) || !Number.isFinite(step)) return 8;
  const fixed = step.toFixed(12).replace(/0+$/, "");
  const dot = fixed.indexOf(".");
  return dot < 0 ? 0 : fixed.length - dot - 1;
}

export function roundToStep(value: number, step: number, mode: "nearest" | "down" = "nearest"): number {
  if (!(step > 0)) return value;
  const units = value / step;
  // The epsilon keeps 0.3 / 0.1 = 2.9999999999999996 from rounding down to 2.
  const whole = mode === "down" ? Math.floor(units + 1e-7) : Math.round(units);
  return Number((whole * step).toFixed(decimalsOf(step)));
}

/** Internal money precision; the UI rounds further. */
export const money = (value: number): number => Math.round(value * 1e8) / 1e8;

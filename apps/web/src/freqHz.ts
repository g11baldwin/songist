/** 3D waterfall Hz ceiling chips. 1 kHz spreads bass/low mids across the floor. */
export const FREQ_VIEW_PRESETS_HZ = [1000, 4000, 8000, 12000] as const;

export function hzViewPresets(nyquistHz: number): number[] {
  if (!(nyquistHz > 0)) return [];
  return FREQ_VIEW_PRESETS_HZ.filter((hz) => hz < nyquistHz * 0.92);
}

export function hzChipLabel(hz: number): string {
  if (hz >= 1000) {
    const k = hz / 1000;
    return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

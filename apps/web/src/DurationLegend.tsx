/** Flag colors match StemStaff 8th / 16th / 32nd flags. */
export default function DurationLegend({ className }: { className?: string }) {
  return (
    <p className={className ?? "tab-flag-legend"} aria-label="Note values">
      <span>1/4</span>
      <span className="flag-swatch eighth" />
      <span>1/8</span>
      <span className="flag-swatch sixteenth" />
      <span>1/16</span>
      <span className="flag-swatch thirty" />
      <span>1/32</span>
      <span className="duration-dot">dot = +½</span>
    </p>
  );
}

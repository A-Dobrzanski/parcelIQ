import type { Cents } from "../../../../packages/engine/src/engine/index.ts";
import { whole } from "./format.ts";

const LEFT = 64, RIGHT = 630, TOP = 10, BOTTOM = 160;

/** Cash on hand at the end of each month, with the reserve as a dashed line. */
export function CashChart({ cash, reserve }: { cash: readonly Cents[]; reserve: Cents }) {
  const lowest = Math.min(...cash);
  const top = Math.max(...cash, reserve, 1) * 1.05;
  const x = (month: number) => LEFT + (month / Math.max(cash.length - 1, 1)) * (RIGHT - LEFT);
  const y = (value: Cents) => BOTTOM - (Math.max(value, 0) / top) * (BOTTOM - TOP);
  return (
    <svg viewBox="0 0 640 190" role="img" style={{ width: "100%", maxWidth: "56rem", height: "auto", display: "block" }}
      aria-label={`Cash starts at ${whole(cash[0]!)}, is lowest at ${whole(lowest)} in month ${cash.indexOf(lowest)}, and ends at ${whole(cash.at(-1)!)}`}>
      <path d={`M${LEFT} ${TOP}V${BOTTOM}H${RIGHT}`} fill="none" stroke="var(--field)" />
      {reserve > 0 && <path d={`M${LEFT} ${y(reserve)}H${RIGHT}`} fill="none" stroke="var(--warn)" strokeDasharray="4 4" />}
      <polyline points={cash.map((v, m) => `${x(m).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
      <g fontSize="11" fill="var(--muted)">
        <text x={LEFT - 8} y={TOP + 4} textAnchor="end">{whole(top)}</text>
        <text x={LEFT - 8} y={BOTTOM + 4} textAnchor="end">$0</text>
        <text x={LEFT} y="180">Month 0</text>
        <text x={RIGHT} y="180" textAnchor="end">Month {cash.length - 1}</text>
        {reserve > 0 && <text x={(LEFT + RIGHT) / 2} y="180" textAnchor="middle" fill="var(--warn)">Dashed line: reserve {whole(reserve)}</text>}
      </g>
    </svg>
  );
}

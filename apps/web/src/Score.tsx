import type { ScoreParts } from "../../../packages/shared/src/index";
import styles from "./App.module.css";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

type Props = { parts: ScoreParts; land: boolean };

// Why a score came out as it did.
export function ScoreReasons({ parts, land }: Props) {
  const { price, age, lot } = parts;
  const unit = land ? "per acre" : "per sq ft";
  const gap = Math.round((price.unit_price / price.median - 1) * 100);
  return (
    <ul>
      <li>
        Price {price.points}/{price.max}: {money.format(price.unit_price)} {unit}, {gap === 0 ? "at" : `${Math.abs(gap)}% ${gap < 0 ? "below" : "above"}`} the
        median of {price.comps} sales within 1 mile in {price.months} months
      </li>
      {age && <li>Age {age.points}/{age.max}: built {age.year_built}</li>}
      {lot && <li>Lot {lot.points}/{lot.max}: {lot.ratio} times the zoning minimum</li>}
    </ul>
  );
}

// The number, with the working behind it one click away.
export function Score({ score, parts, land }: Props & { score: number }) {
  return (
    <details className={styles.breakdown}>
      <summary aria-label={`Score ${score}, show why`}>{score}</summary>
      <ScoreReasons parts={parts} land={land} />
    </details>
  );
}

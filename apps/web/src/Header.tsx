import type { ComponentProps } from "react";
import styles from "./App.module.css";
import { Nav } from "./Nav";

export function Header({ current }: ComponentProps<typeof Nav>) {
  return (
    <header className={styles.header}>
      <h1>
        {/* Lot lines from a plat map, with one lot flagged. */}
        <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M20.200 5 28 4.200 27.700 15.300 19.800 15.800z" fill="var(--flag)" stroke="none" />
          <path d="M3 6 29 3.500 28 29 4.500 27.500zM3.600 17.500 28.500 16M20 4l-.6 12.500M13 17v11" strokeLinejoin="round" />
        </svg>
        ParcelIQ
      </h1>
      <Nav current={current} />
    </header>
  );
}

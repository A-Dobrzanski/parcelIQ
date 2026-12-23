import type { ComponentProps } from "react";
import styles from "./App.module.css";
import { Nav } from "./Nav";

export function Header({ current }: ComponentProps<typeof Nav>) {
  return (
    <header className={styles.header}>
      <h1>ParcelIQ</h1>
      <Nav current={current} />
    </header>
  );
}

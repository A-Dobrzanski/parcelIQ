import styles from "./App.module.css";

export function Nav({ current }: { current: "search" | "pipeline" }) {
  return (
    <nav className={styles.nav} aria-label="Sections">
      <a href="/" aria-current={current === "search" ? "page" : undefined}>Search</a>
      <a href="/?view=pipeline" aria-current={current === "pipeline" ? "page" : undefined}>Pipeline</a>
    </nav>
  );
}

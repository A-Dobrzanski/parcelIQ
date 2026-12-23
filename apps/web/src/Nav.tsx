import styles from "./App.module.css";

export function Nav({ current }: { current: "search" | "pipeline" | "import" | "add" }) {
  return (
    <nav className={styles.nav} aria-label="Sections">
      <a href="/" aria-current={current === "search" ? "page" : undefined}>Search</a>
      <a href="/?view=pipeline" aria-current={current === "pipeline" ? "page" : undefined}>Pipeline</a>
      <a href="/?view=import" aria-current={current === "import" ? "page" : undefined}>Import</a>
      <a href="/?view=add" aria-current={current === "add" ? "page" : undefined}>Add property</a>
    </nav>
  );
}

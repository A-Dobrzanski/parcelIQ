import { Component, lazy, type ComponentProps, type ReactNode, Suspense } from "react";
import styles from "./App.module.css";
import type { MapView } from "./MapView";

// The map library is most of the app's code, so the table does not wait for it.
const Loaded = lazy(() => import("./MapView").then((m) => ({ default: m.MapView })));

// If the map cannot be loaded, the rest of the search page keeps working.
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p role="alert">The map could not be loaded. Reload the page to try again.</p>
      : this.props.children;
  }
}

export function LazyMap(props: ComponentProps<typeof MapView>) {
  return (
    <Boundary>
      <Suspense fallback={<div className={styles.map}><p role="status">Loading map…</p></div>}>
        <Loaded {...props} />
      </Suspense>
    </Boundary>
  );
}

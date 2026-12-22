import { useState } from "react";
import { type DealType, STAGE_LABELS, type Stage } from "../../../packages/shared/src/index";
import { saveProperty } from "./api";
import styles from "./App.module.css";

export function SaveButton({ id, address, stage, deal }: { id: number; address: string; stage: Stage | null; deal: DealType }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  if (stage || state === "saved") return <a href="/?view=pipeline">{STAGE_LABELS[stage ?? "watching"]}</a>;
  return (
    <button className={styles.secondary} disabled={state === "saving"} aria-label={`Save ${address}`}
      onClick={() => {
        setState("saving");
        saveProperty(id, deal).then(() => setState("saved"), () => setState("failed"));
      }}>
      {state === "failed" ? "Retry" : "Save"}
    </button>
  );
}

import styled from "styled-components";

// The planner's own pieces. Colors and type come from the app's variables, so dark mode follows along.
export const Page = styled.main`
  max-width: 71rem; margin: 0 auto; padding: 1.5rem 1.25rem 3rem;
  h2 { margin: 0.25rem 0 0.25rem; font-size: 2rem; }
  h3 { margin: 0 0 0.75rem; font-family: var(--serif); font-size: 1.25rem; }
  a { color: var(--accent); }
`;
export const Quiet = styled.p`margin: 0 0 1.25rem; color: var(--muted);`;
export const Box = styled.section`
  margin-bottom: 1.25rem; padding: 1.25rem 1.5rem; background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
  @media (max-width: 720px) { padding: 1rem; }
`;
export const Grid = styled.div`align-items: end; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(11rem, 100%), 1fr)); gap: 0.9rem;`;
export const Field = styled.label`
  display: grid; gap: 0.25rem; font-size: 0.9rem; font-weight: 600;
  input, select { width: 100%; min-width: 0; min-height: 2.35rem; padding: 0.4rem 0.6rem; font: inherit; font-weight: 400; color: var(--ink); background: var(--surface); border: 1px solid var(--field); border-radius: 5px; }
`;
export const Check = styled.label`
  display: flex; gap: 0.5rem; align-items: center; font-size: 0.92rem;
  input { width: 1rem; height: 1rem; margin: 0; accent-color: var(--accent); }
`;
export const Row = styled.div`display: flex; flex-wrap: wrap; gap: 0.75rem 1.25rem; align-items: center; margin-top: 1rem;`;
export const Button = styled.button<{ $quiet?: boolean }>`
  min-height: 2.75rem; padding: 0.4rem 1.1rem; font: inherit; font-weight: 600; border-radius: 5px; cursor: pointer;
  border: 1px solid ${(p) => (p.$quiet ? "var(--field)" : "var(--accent)")};
  background: ${(p) => (p.$quiet ? "var(--surface)" : "var(--accent)")};
  color: ${(p) => (p.$quiet ? "var(--accent)" : "var(--on-accent)")};
`;
export const Tabs = styled.div`
  display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem;
  button { min-height: 2.75rem; padding: 0.4rem 1rem; font: inherit; font-weight: 600; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 8px; cursor: pointer; }
  button[aria-pressed="true"] { color: var(--on-brand); background: var(--brand); border-color: var(--brand); }
  @media screen and (prefers-color-scheme: dark) {
    button[aria-pressed="true"] { color: var(--on-accent); background: var(--accent); border-color: var(--accent); }
  }
`;
export const Choice = styled(Tabs)`margin-bottom: 0.9rem;`;
export const Totals = styled.dl`
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr)); gap: 1.25rem; margin: 0 0 1.25rem;
  div { padding: 1rem 1.25rem; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
  dd { margin: 0; font-family: var(--serif); font-size: 1.6rem; font-weight: 700; font-variant-numeric: tabular-nums; }
`;
export const Scroll = styled.div`
  overflow-x: auto; margin-bottom: 0.5rem;
  table { width: 100%; border-collapse: collapse; white-space: nowrap; font-variant-numeric: tabular-nums; }
  th, td { padding: 0.5rem 0.7rem; text-align: left; border-bottom: 1px solid var(--line); }
  thead th { font-size: 0.85rem; color: var(--muted); background: var(--tint); }
  .n { text-align: right; }
  tr[data-best="true"] td { background: var(--tint); font-weight: 700; }
  small { display: block; font-size: 0.82rem; font-weight: 400; color: var(--muted); }
  input[type="checkbox"] { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); }
  tbody th { font-weight: 400; }
  input:not([type="checkbox"]) { width: 7.5rem; min-height: 2.1rem; padding: 0.3rem 0.5rem; font: inherit; color: var(--ink); background: var(--surface); border: 1px solid var(--field); border-radius: 5px; }
`;
export const Problem = styled.p`color: var(--warn); font-weight: 600;`;

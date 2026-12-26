import { useFetcher } from "react-router";
import { BASES, isBasis, type Basis } from "~/lib/basis";
import styles from "./BasisToggle.module.css";

const LABEL: Record<Basis, string> = { estimated: "Estimated", actual: "Actual" };

/** The saved basis, switching immediately while the new choice is saved. */
export function useBasis(saved: Basis): [Basis, (next: Basis) => void] {
  const fetcher = useFetcher();
  const pending = fetcher.formData?.get("basis");
  return [
    isBasis(pending) ? pending : saved,
    (next) => void fetcher.submit({ basis: next }, { method: "post", action: "/basis" }),
  ];
}

/** Report estimated maxes or actual singles as the primary numbers. */
export function BasisToggle({ basis, onChange }: { basis: Basis; onChange: (next: Basis) => void }) {
  return (
    <div className={styles.segmented} role="radiogroup" aria-label="Report estimated or actual lifts">
      {BASES.map((b) => (
        <button
          key={b}
          type="button"
          role="radio"
          aria-checked={basis === b}
          className={styles.segment}
          onClick={() => b !== basis && onChange(b)}
        >
          {LABEL[b]}
        </button>
      ))}
    </div>
  );
}

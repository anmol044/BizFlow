import { useState } from "react";
import { counted, units } from "./count";
import { inr } from "./AccountTable";
export default function CashCount({
  onChange,
}: {
  onChange: (value: string) => void;
}) {
  const [values, set] = useState<Record<string, string>>({});
  const result = counted(values, values.extra || "");
  return (
    <fieldset className="cash-count">
      <legend>Count notes and coins</legend>
      <div className="cash-units">
        {[...units.map(String), "extra"].map((unit) => (
          <label key={unit}>
            {unit === "extra" ? "Paise (0–99)" : "₹" + unit + " ×"}
            <input
              inputMode="numeric"
              placeholder="0"
              maxLength={unit === "extra" ? 2 : 7}
              value={values[unit] || ""}
              onChange={(e) => {
                const updated = { ...values, [unit]: e.target.value };
                set(updated);
                onChange(counted(updated, updated.extra || "") ?? "");
              }}
            />
          </label>
        ))}
      </div>
      <output>
        {result === null
          ? "Enter whole counts and 0–99 paise."
          : "Total " + inr(result)}
      </output>
      <button
        type="button"
        onClick={() => {
          set({});
          onChange("");
        }}
      >
        Clear counts
      </button>
    </fieldset>
  );
}

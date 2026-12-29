import { useRef, useState, useCallback } from "react";
import { Camera } from "../inventory/Barcode";
import { api } from "../inventory/api";
import type { Item } from "./draft";

export function Scanner({
  id,
  addItem,
  busy,
}: {
  id: string;
  addItem: (item: Item) => void;
  busy: (pending: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const queue = useRef(Promise.resolve());
  const count = useRef(0);
  const scan = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      if (input.current) input.current.value = "";
      count.current++;
      busy(true);
      queue.current = queue.current.then(async () => {
        try {
          const data = await api<{ items: Item[] }>(
            "/businesses/" +
              id +
              "/inventory/products?barcode=" +
              encodeURIComponent(code),
          );
          const product = data.items[0];
          if (!product) throw Error("No active product for " + code);
          addItem(product);
          setMessage("Added " + product.name);
          setError("");
        } catch (e) {
          setMessage("");
          setError(e instanceof Error ? e.message : "Scan failed");
        } finally {
          if (--count.current === 0) busy(false);
        }
      });
    },
    [id, addItem, busy],
  );
  return (
    <div className="scanner">
      <form
        className="catalog-search"
        onSubmit={(e) => {
          e.preventDefault();
          scan(input.current?.value ?? "");
          input.current?.focus();
        }}
      >
        <input
          ref={input}
          id="pos-barcode"
          aria-label="Scan barcode"
          maxLength={100}
          placeholder="Scan or enter barcode"
          autoComplete="off"
          required
        />
        <button>Add by code</button>
      </form>
      <Camera onRead={scan} />
      {message && <small role="status">{message}</small>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

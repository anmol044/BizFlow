import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./api";
import Workspace from "./Workspace";
import Products from "./Products";
import { download, parseProducts, type CsvRow } from "./csv";
export default function Inventory() {
  return <Workspace>{(id) => <Catalog id={id} />}</Workspace>;
}
function Catalog({ id }: { id: string }) {
  const categories = useQuery({
    queryKey: ["inventory", id, "categories"],
    queryFn: () =>
      api<{ id: string; name: string }[]>(
        "/businesses/" + id + "/inventory/categories",
      ),
    retry: false,
    gcTime: 0,
  });
  const cache = useQueryClient();
  const importer = useMutation({
    mutationFn: (batch: CsvRow[]) =>
      api<{ count: number }>(
        "/businesses/" + id + "/inventory/import",
        "POST",
        batch,
      ),
    onSuccess: () => {
      setRows([]);
      void cache.invalidateQueries({ queryKey: ["inventory", id] });
    },
  });
  const [rows, setRows] = useState<CsvRow[]>([]),
    [error, setError] = useState("");
  return (
    <>
      {categories.error && <p role="alert">{categories.error.message}</p>}
      <Products id={id} categories={categories.data ?? []}>
        <section>
          <div className="row">
            <h2>Import product CSV</h2>
            <button onClick={() => download([])}>Download template</button>
          </div>
          <p className="mb-3">
            Review up to 25 rows. Previewing a file does not save products.
          </p>
          <label>
            Choose CSV
            <input
              type="file"
              disabled={importer.isPending}
              accept=".csv,text/csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                importer.reset();
                setRows([]);
                setError("");
                if (!file) return;
                try {
                  if (file.size > 100000)
                    throw Error("Choose a CSV under 100 KB.");
                  setRows(parseProducts(await file.text()));
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "Cannot read file",
                  );
                }
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          {rows.length > 0 && (
            <div
              className="overflow-auto mt-3 inventory-scroll"
              tabIndex={0}
              role="region"
              aria-label="Product CSV preview"
            >
              <p className="scroll-note">Scroll sideways for more columns →</p>
              <table>
                <thead>
                  <tr>
                    {Object.keys(rows[0]).map((k) => (
                      <th scope="col" key={k}>
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.sku}>
                      {Object.entries(row).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 0 && (
            <button
              className="primary mt-3"
              disabled={importer.isPending}
              onClick={() => importer.mutate(rows)}
            >
              Import {rows.length} products
            </button>
          )}
          {importer.error && (
            <p role="alert">
              Import failed · {importer.error.message}. Check duplicate codes,
              required fields and decimals.
            </p>
          )}
          {importer.data && (
            <p role="status">{importer.data.count} products imported.</p>
          )}
        </section>
      </Products>
    </>
  );
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
export type Contact = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  leadDays?: number;
};
export type Customers = { manage: boolean; rows: Contact[] };
export function useRead<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: ["operations", path],
    queryFn: () => api<T>(path),
    enabled,
    retry: false,
    gcTime: 0,
  });
}
export function useSave(path: string, done: () => void, method = "POST") {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (data: unknown) => api(path, method, data),
    onSuccess: () => {
      done();
      for (const name of [
        "operations",
        "collections",
        "inventory",
        "sales",
        "activity",
        "analytics",
        "financial",
      ])
        void cache.invalidateQueries({ queryKey: [name] });
    },
  });
}
export function person(c: Contact) {
  return c.name + " · " + (c.phone || c.email || c.id.slice(0, 8));
}
export function Pager({
  page,
  count,
  go,
  size = 20,
}: {
  page: number;
  count: number;
  go: (n: number) => void;
  size?: number;
}) {
  return count > size ? (
    <div className="row mt-4">
      <button disabled={page <= 1} onClick={() => go(page - 1)}>
        Previous
      </button>
      Page {page}
      <button disabled={page * size >= count} onClick={() => go(page + 1)}>
        Next
      </button>
    </div>
  ) : null;
}
export function ContactForm({
  base,
  current,
  close,
  supplier = false,
}: {
  base: string;
  current?: Contact;
  close: () => void;
  supplier?: boolean;
}) {
  const save = useSave(
    base + (current ? "/" + current.id : ""),
    close,
    current ? "PATCH" : "POST",
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save.mutate({
          name: data.get("name"),
          email: data.get("email") || null,
          phone: data.get("phone") || null,
          address: data.get("address") || null,
          ...(supplier
            ? {
                leadDays: data.get("leadDays")
                  ? Number(data.get("leadDays"))
                  : null,
              }
            : {}),
        });
      }}
    >
      <div className="fields">
        <label>
          Name
          <input
            required
            name="name"
            maxLength={120}
            defaultValue={current?.name}
          />
        </label>
        <label>
          Phone
          <input
            type="tel"
            name="phone"
            placeholder="7–15 digits"
            defaultValue={current?.phone ?? ""}
          />
        </label>
        <label>
          Email
          <input
            type="email"
            name="email"
            defaultValue={current?.email ?? ""}
          />
        </label>
        <label>
          Address
          <input
            name="address"
            maxLength={500}
            defaultValue={current?.address ?? ""}
          />
        </label>
        {supplier && (
          <label>
            Delivery lead time (days)
            <input
              name="leadDays"
              type="number"
              min="0"
              max="3650"
              defaultValue={current?.leadDays ?? ""}
            />
          </label>
        )}
      </div>
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="flex gap-3">
        <button className="primary" disabled={save.isPending}>
          Save {supplier ? "supplier" : "customer"}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}

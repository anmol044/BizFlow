const base =
  (import.meta.env.VITE_API_URL ?? "http://localhost:4000") + "/api/v1";
let refreshing: Promise<Response> | undefined;
export class ApiError extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code.replaceAll("_", " ").toLowerCase());
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  retry = true,
): Promise<T> {
  const response = await fetch(base + path, {
    credentials: "include",
    method,
    ...(data === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  });
  if (response.status === 401 && retry && !path.startsWith("/auth/")) {
    refreshing ??= fetch(base + "/auth/refresh", {
      method: "POST",
      credentials: "include",
    }).finally(() => {
      refreshing = undefined;
    });
    if ((await refreshing).ok) return api<T>(path, method, data, false);
  }
  const body = await response.json();
  if (!response.ok)
    throw new ApiError(response.status, body.error?.code ?? "Request failed");
  return body.data;
}

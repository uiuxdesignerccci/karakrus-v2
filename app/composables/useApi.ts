import type { FetchError, $Fetch } from "ofetch";
import type { ApiError, Portal } from "#shared/types/game";
interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: object;
  responseType?: "blob";
}
export function useApi(portal: Portal = "player") {
  const request = useRequestFetch() as $Fetch;
  return async function api<T = { ok: boolean }>(
    path: string,
    options: ApiOptions = {},
  ): Promise<T> {
    try {
      return (await request<T, "json" | "blob">("/api" + path, {
        ...options,
        headers: { "X-KK-Portal": portal },
        retry: 0,
      })) as T;
    } catch (error) {
      const problem = error as FetchError<ApiError | Blob>;
      let data = problem.data;
      if (data instanceof Blob) {
        try {
          data = JSON.parse(await data.text()) as ApiError;
        } catch {
          data = undefined;
        }
      }
      throw Object.assign(
        new Error(data?.error || problem.message || "Request failed."),
        data,
      );
    }
  };
}

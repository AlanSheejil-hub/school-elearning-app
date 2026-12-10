export type Source = {
  id: number;
  book_id: string;
  title: string;
  page: number | null;
  passage: number;
  text: string;
};

export function locationLabel(source: Source) {
  return source.page === null ? `Passage ${source.passage}` : `Page ${source.page}`;
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, options);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const message = typeof detail === "string" ? detail : detail?.[0]?.msg;
    throw new Error(message || "The request could not be completed. Please try again.");
  }
  return body as T;
}

interface Page<T> { data: T[] | null; error: { message: string } | null; count: number | null }

/** Reads a counted query to the end. The API caps the rows in one response, and the cap is a project setting. */
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<Page<T>>, size = 1000):
  Promise<{ data: T[]; error: { message: string } | null }> {
  const data: T[] = [];
  for (;;) {
    const result = await page(data.length, data.length + size - 1);
    if (result.error || !result.data) return { data, error: result.error ?? { message: "No data returned" } };
    data.push(...result.data);
    // An empty page means rows went away while reading.
    if (!result.data.length || data.length >= (result.count ?? 0)) return { data, error: null };
  }
}

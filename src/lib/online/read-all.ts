/**
 * Reads every matching row. The Data API caps each response (1,000 rows by default, possibly
 * lower), so the next page starts after the rows actually received and reading stops at an empty page.
 */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  max = 200_000,
): Promise<T[]> {
  const out: T[] = [];
  while (out.length < max) {
    const { data, error } = await page(out.length, out.length + 999);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data);
  }
  return out;
}

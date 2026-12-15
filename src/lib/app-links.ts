/**
 * Store listings for Mr. B Ludo. An empty address makes the download page say
 * "coming soon" for that store instead of linking nowhere.
 * Yatzy keeps the same shape in its own app-links module (read-only reference).
 */
export const APP_STORE_URL = "https://apps.apple.com/us/app/mr-b-ludo/id6830115957";
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.simonpetersson.mrbludo";

export type StoreLink = { store: "apple" | "google"; url: string };

export function storeLinks(): StoreLink[] {
  const links: StoreLink[] = [];
  if (APP_STORE_URL) links.push({ store: "apple", url: APP_STORE_URL });
  if (PLAY_STORE_URL) links.push({ store: "google", url: PLAY_STORE_URL });
  return links;
}

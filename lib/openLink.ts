import { getLegacySection } from "@/constants/legacy-structure";
import { getSection as getVaultSection } from "@/constants/vault-structure";
import { getWishesSection } from "@/constants/wishes-structure";

/**
 * Stable "open" links for email buttons, such as
 * https://app.mylegacymade.com/open/backup-contacts?c=welcome-1.
 *
 * - Emails stay in inboxes for months and app routes get renamed, so an email
 *   names a destination and this table maps it to the current route.
 * - Adding a destination is one line here, shipped as an OTA update.
 */
const OPEN_DESTINATIONS = new Map<string, string>([
  ["home", "/home"],
  ["contacts", "/vault/contacts"],
  ["primary-contacts", "/vault/contacts/primary"],
  ["backup-contacts", "/vault/contacts/backup"],
  ["information", "/information"],
  ["wishes", "/wishes"],
  ["legacy", "/legacy"],
  ["family", "/family"],
  ["add-trusted-person", "/family/contacts/new"],
  ["upgrade", "/paywall"],
  ["reminders", "/settings/reminders"],
  ["account-recovery", "/settings/key-backup"],
]);

/** Pillars whose sections open by ID, as `/open/<pillar>/<sectionId>`. */
const SECTION_LINKS = new Map([
  ["information", { route: "/vault", getSection: getVaultSection }],
  ["wishes", { route: "/wishes", getSection: getWishesSection }],
  ["legacy", { route: "/legacy", getSection: getLegacySection }],
]);

/**
 * Rewrites an incoming `/open/<destination>` link to the app route it names.
 *
 * - Handles https links and the custom-scheme form `legacymade://open/<destination>`,
 *   where the URL parser reads `open` as the host.
 * - `/open/<pillar>/<sectionId>` opens that section; an unknown ID opens the
 *   pillar's tab.
 * - An unknown or missing destination opens Home.
 * - The query string (the `?c=` campaign tag) is dropped: it's for store
 *   attribution on the web fallback, and no screen reads it.
 *
 * @param url the URL Expo Router passes to `redirectSystemPath`
 * @returns the route to open, or `url` unchanged when it isn't an `/open` link
 */
export function resolveOpenLink(url: string): string {
  const { protocol, host, pathname } = new URL(url, "legacymade:///");
  const path =
    protocol.startsWith("http") || !host ? pathname : `/${host}${pathname}`;
  const [, namespace, destination = "", sectionId] = path.split("/");
  if (namespace !== "open") return url;
  const pillar = SECTION_LINKS.get(destination);
  if (sectionId && pillar?.getSection(sectionId)) {
    return `${pillar.route}/${sectionId}`;
  }
  return OPEN_DESTINATIONS.get(destination) ?? "/home";
}

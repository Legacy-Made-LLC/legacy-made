import { logger } from "@/lib/logger";
import { resolveOpenLink } from "@/lib/openLink";

/**
 * Expo Router hook for every incoming deep link (cold start and while open).
 * Rewrites email `/open/<destination>` links; every other link passes through.
 */
export function redirectSystemPath({ path }: { path: string }): string {
  try {
    return resolveOpenLink(path);
  } catch {
    // Only `new URL` throws here, and its message repeats the URL, which can
    // hold an invitation token, so log neither.
    logger.warn("Unparsable incoming link");
    return path;
  }
}

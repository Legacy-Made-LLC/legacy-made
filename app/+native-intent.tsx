import { logger } from "@/lib/logger";
import { resolveOpenLink } from "@/lib/openLink";

/**
 * Expo Router hook for every incoming deep link (cold start and while open).
 * Rewrites email `/open/<destination>` links; every other link passes through.
 */
export function redirectSystemPath({ path }: { path: string }): string {
  try {
    return resolveOpenLink(path);
  } catch (error) {
    // No path in the log: it can hold an invitation token
    logger.error("Failed to resolve incoming link", error);
    return path;
  }
}

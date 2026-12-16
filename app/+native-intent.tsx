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
    logger.error("Failed to resolve incoming link", { path, error });
    return path;
  }
}

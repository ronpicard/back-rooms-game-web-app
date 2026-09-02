/** Text for the always-visible objective overlay, one consistent casing across states. */
export function objectiveOverlayText(
  hasKey: boolean,
  exitDoorLockedDiscovered: boolean,
): string {
  if (hasKey) return "Escape";
  if (exitDoorLockedDiscovered) return "Find the key";
  return "Find the exit";
}

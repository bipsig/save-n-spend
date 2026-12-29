/** "Sagnik Das" → "SD"; an email or one word gives one letter; nothing gives "?". */
export const initialsOf = (name: string | null | undefined): string =>
  (name ?? "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("") || "?";

/** Parts read one after another as sentences, for an accessibility label: each ends with a
 *  full stop unless it already ends with one (or ? or !), so a server body ending "saved."
 *  doesn't read "saved.." (gaps row 225). Empty parts are dropped. */
export const sentences = (...parts: (string | null | undefined)[]): string =>
  parts
    .map((p) => p?.trim())
    .filter((p): p is string => !!p)
    .map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`))
    .join(" ");

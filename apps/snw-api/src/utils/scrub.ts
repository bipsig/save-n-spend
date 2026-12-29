/**
 * An app error can quote the value that broke it ("reading 'paneer tikka'"), in its message and
 * again on its stack's first line, so every quoted run becomes "·" before a report is logged or
 * stored. The app scrubs too; this covers builds that sent the stack as it was. iOS types curly
 * quotes, so those count too. An apostrophe inside a word ("can't", "can’t") neither opens nor
 * closes a quote. A quote may span lines: an unpaired one hides up to the next quote, which errs
 * on the side of hiding. The app's lib/errorReporting.ts keeps the same rules.
 */
export const scrubQuotes = (text: string): string =>
    text
        .replace(/"[^"]*"/g, '"·"')
        .replace(/`[^`]*`/g, '"·"')
        .replace(/(^|[^A-Za-z])'[^']*'/g, '$1"·"')
        .replace(/“[^”]*”/g, '"·"')
        .replace(/‘(?:[^’]|’(?=[A-Za-z]))*’/g, '"·"');

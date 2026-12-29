/**
 * An app error can quote the value that broke it ("reading 'paneer tikka'"), in its message and
 * again on its stack's first line, so every quoted run becomes "·" before a report is logged or
 * stored. The app scrubs too; this covers builds that sent the stack as it was. An apostrophe
 * inside a word ("can't") doesn't open a quote.
 */
export const scrubQuotes = (text: string): string =>
    text
        .replace(/"[^"\n]*"/g, '"·"')
        .replace(/`[^`\n]*`/g, '"·"')
        .replace(/(^|[^A-Za-z])'[^'\n]*'/g, '$1"·"');

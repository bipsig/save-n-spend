import { randomBytes } from "crypto";

// Six characters a person can read back: no 0/O, 1/I/L.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const REQUEST_ID_LENGTH = 6;

export const makeRequestId = (): string => {
    let id = "";
    for (const b of randomBytes(REQUEST_ID_LENGTH)) id += ALPHABET[b % ALPHABET.length];
    return id;
};

/** A phone's id is only trusted in exactly this shape, so a header can't write text into the log. */
export const isRequestId = (value: unknown): value is string =>
    typeof value === "string" && new RegExp(`^[${ALPHABET}]{${REQUEST_ID_LENGTH}}$`).test(value);

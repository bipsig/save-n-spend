// The phone's half of a request reference: the same alphabet and length as snw-api's
// utils/requestId, which only trusts an incoming id of exactly this shape. No 0/O, 1/I/L, so
// "Ref 7K2QXB" can be read back over a message.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

export const makeRequestId = (): string => {
  let id = ''
  for (let i = 0; i < 6; i++) id += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  return id
}

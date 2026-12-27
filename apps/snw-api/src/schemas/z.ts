import * as z from "zod/v4";
import { messageFor } from "./errorMap";

// The one zod entry for snw-api schemas: import `z` from here, never from "zod" or "zod/v4".
//
// zod's v4 API (the package is 3.25, as in Save n Spend). Unlike Save n Spend, this file does
// NOT call `z.config` or `setErrorMap`: those are global to the one zod copy both apps load
// when hosted together, so setting them here would change Save n Spend's messages. The map is
// passed per parse instead (`parseOptions`), which zod ranks above any global map.
export const parseOptions = { error: messageFor } as const;

export { z };

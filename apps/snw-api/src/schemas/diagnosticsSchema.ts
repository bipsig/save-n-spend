import { z } from "./z";
import { isRequestId } from "../utils/requestId";

// An error the phone hit: what, where, which build. The app sends the screen's route pattern
// (`/food-entry`, `/whats-new/[version]`), so the character set leaves out spaces, `?` and `=`:
// a path with a dish search or a query can't be written into the log through this field.
export const clientErrorSchemas = {
    body: z.object({
        message: z.string().min(1).max(500),
        stack: z.string().max(4000).optional(),
        screen: z.string().max(120).regex(/^[\w/\-[\]():.]*$/, "That screen name isn't valid").optional(),
        requestId: z.string().refine(isRequestId, "That reference isn't valid").optional(),
        appVersion: z.string().max(20).optional(),
    }),
};

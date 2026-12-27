import { z } from "./z";
import { CURRENT_NOTICE_VERSION } from "../constants";
import { anyPassword, email, newPassword, personName, timeZone } from "./fields";

/** The two ticks and the version of the notice the person read. Shared with PUT /consent. */
export const consentInput = z.object({
    noticeVersion: z.number().int().refine((v) => v === CURRENT_NOTICE_VERSION, "The notice has changed. Read it again and agree"),
    adult: z.literal(true, "Tick that you're 18 or older"),
    agree: z.literal(true, "Tick that you agree to the notice"),
}).strict();

const registerBody = z.object({
    email,
    password: newPassword,
    name: personName.optional(),
    timeZone,
    consent: consentInput,
});

const loginBody = z.object({ email, password: anyPassword });

const refreshBody = z.object({ refreshToken: z.string().min(1).max(200) });

export const registerSchemas = { body: registerBody };
export const loginSchemas = { body: loginBody };
export const refreshSchemas = { body: refreshBody };
export const logoutSchemas = { body: refreshBody };

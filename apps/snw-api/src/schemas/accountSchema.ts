import { z } from "./z";
import { consentInput } from "./authSchema";
import { anyPassword, newPassword, personName, timeZone } from "./fields";

const mePatchBody = z.object({
    name: personName.nullable().optional(),
    timeZone: timeZone.optional(),
    useModel: z.boolean().optional(),
});

const changePasswordBody = z.object({
    currentPassword: z.string().min(1, "Enter your current password").max(1024),
    newPassword,
});

const deleteMeBody = z.object({ password: anyPassword });

export const mePatchSchemas = { body: mePatchBody };
export const consentSchemas = { body: consentInput };
export const changePasswordSchemas = { body: changePasswordBody };
export const deleteMeSchemas = { body: deleteMeBody };

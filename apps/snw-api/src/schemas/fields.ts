import { z } from "./z";
import { isValidZone } from "../utils/timezone";

export const email = z.string().trim().toLowerCase().max(254, "That email is too long").pipe(z.email("That email doesn't look right"));
export const newPassword = z.string().min(8, "Password needs at least 8 characters").max(128, "Password can be at most 128 characters");
/** No length rule at sign-in: a wrong password of any length is the same 401. */
export const anyPassword = z.string().min(1, "Enter your password").max(1024, "Enter your password");
export const timeZone = z.string().max(64).refine(isValidZone, "That time zone isn't recognised");
export const personName = z.string().trim().min(1, "Name is required").max(60, "Name can be at most 60 characters");
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i);

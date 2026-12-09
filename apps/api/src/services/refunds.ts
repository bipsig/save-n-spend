import type { ClientSession } from "mongoose";
import Category from "../models/Category";

export const REFUNDS_CATEGORY = { name: "Refunds", kind: "income", icon: "undo", color: "success" } as const;

/** The user's Refunds income category: the live top-level one with that name, else a new one
 *  (an account made before 2.9.0, or one that archived it). */
export const refundsCategory = async (userId: string, session: ClientSession) => {
    const found = await Category.findOne({ userId, kind: "income", name: REFUNDS_CATEGORY.name, parent: null, isArchived: false }).session(session);
    if (found) return found._id;
    const [made] = await Category.create([{ userId, ...REFUNDS_CATEGORY, parent: null }], { session });
    return made._id;
};

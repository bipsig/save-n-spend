import { z } from "./z";
import { NAME_MAX, NAME_MIN, objectId, positiveMoney } from "./fields";

const incomeId = z.object({ id: objectId("Expected income") });

// `oneOffs=0` leaves bigger one-off purchases out of everyday spending (CF-2). Absent: counted.
export const cashFlowSchemas = { query: z.object({ oneOffs: z.enum(["0", "1"]).optional() }) };

const fields = {
    name: z.string().trim().min(NAME_MIN).max(NAME_MAX),
    amount: positiveMoney,
    anchorDay: z.number().int().min(1).max(31),
    account: objectId("The account it goes to", "accounts").nullable(),
};

export const createIncomeSchemas = {
    body: z.object({
        ...fields,
        account: fields.account.optional(),
        patternKey: z.string().min(1).max(200).optional(),
    }).strict(),
};

export const updateIncomeSchemas = {
    params: incomeId,
    body: z.object({
        name: fields.name.optional(),
        amount: fields.amount.optional(),
        anchorDay: fields.anchorDay.optional(),
        account: fields.account.optional(),
    }).strict().refine((b) => Object.keys(b).length > 0, { path: ["name"], message: "Send something to change" }),
};

export const incomeIdSchemas = { params: incomeId };

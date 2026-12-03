import { Request, Response } from "express";
import Goal, { LIVE_GOAL } from "../models/Goal";
import GoalContributionLog from "../models/GoalContributionLog";
import type { Valid } from "../middleware/validate";
import { createGoalSchemas, updateGoalSchemas, goalIdSchemas, contributeGoalSchemas } from "../schemas/goalSchema";
import { checkGoalMilestone } from "../services/goalAlertService";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { notFound } from "../utils/messages";
import { toDTO, toDTOs } from "../utils/dto";
import * as reply from "../utils/response";
import { changedSince, ifMatch, unchangedFilter } from "../utils/precondition";
import { resolveZone } from "../utils/userZone";
import { GOAL_DAY, deadlineFields, withDeadlineDay } from "../utils/calendarDays";
import { storeMissingDays } from "../services/storedDays";
import type { IGoal } from "../models/Goal";

/** A body with its target date as stored (utils/calendarDays). */
const withStoredDeadline = <T extends { deadline?: string | Date | null }>(body: T, zone: string) =>
    body.deadline === undefined ? body : { ...body, ...deadlineFields(body.deadline, zone) };

const goalReply = (goal: IGoal, zone: string) => toDTO(withDeadlineDay(goal.toObject(), zone));

export const listGoals = async (req: Request, res: Response): Promise<void> => {
    const goals = (await Goal.find({ userId: req.user?.userId, ...LIVE_GOAL }).sort({ createdAt: 1 })).map((g) => g.toObject());
    const zone = await resolveZone(req);
    await storeMissingDays(Goal, GOAL_DAY, goals, zone);
    reply.ok(res, toDTOs(goals.map((g) => withDeadlineDay(g, zone))), "Goals fetched");
}

export const createGoal = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createGoalSchemas>;
    const zone = await resolveZone(req);

    // In a transaction so a sent Idempotency-Key is recorded with the goal (utils/inTransaction).
    const [goal] = await inTransaction((session) => Goal.create([{
        userId: req.user?.userId,
        ...withStoredDeadline(body, zone)
    }], { session }));

    reply.created(res, goalReply(goal, zone), "Goal created");
}

export const updateGoal = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body } = req.valid as Valid<typeof updateGoalSchemas>;
    const since = ifMatch(req);
    const mine = { _id: id, userId: req.user?.userId, ...LIVE_GOAL };
    const zone = await resolveZone(req);

    const goal = await Goal.findOneAndUpdate({ ...mine, ...unchangedFilter(since) }, withStoredDeadline(body, zone), { new: true });

    if (!goal) {
        if (since && await Goal.exists(mine)) throw changedSince();
        throw AppError.notFound(notFound("goal"));
    }

    reply.ok(res, goalReply(goal, zone), "Goal updated");
}

export const deleteGoal = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof goalIdSchemas>;

    // Archived, not erased: Review still names the goal its contributions went to.
    const goal = await Goal.findOneAndUpdate(
        { _id: id, userId: req.user?.userId, ...LIVE_GOAL },
        { $set: { isArchived: true } },
    );

    if (!goal) {
        throw AppError.notFound(notFound("goal"));
    }

    reply.ok(res, null, "Goal deleted");
}

export const contributeGoal = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body: { amount } } = req.valid as Valid<typeof contributeGoalSchemas>;
    const userId = req.user!.userId;

    const { goal, savedBefore } = await inTransaction(async (session) => {
        // One atomic update, so parallel contributions add up instead of overwriting each
        // other. It returns the goal as it was: the milestone check and the log both need
        // what THIS contribution changed, not merely the total now.
        const before = await Goal.findOneAndUpdate(
            { _id: id, userId, ...LIVE_GOAL },
            [{ $set: { saved: { $min: ["$target", { $add: ["$saved", amount] }] } } }],
            { session, new: false },
        ).lean();

        if (!before) {
            throw AppError.notFound(notFound("goal"));
        }

        const saved = Math.min(before.target, before.saved + amount);

        // The only record of WHEN money went into a goal (Goal.saved is a running total).
        // Logged as the amount actually applied (clamped at target), in the same transaction,
        // so Review's "saved this period" always matches the goal. Never below zero: a target
        // lowered under what's saved clamps `saved` down to it, and that is not a contribution.
        await GoalContributionLog.create([{ userId, goalId: before._id, amount: Math.max(0, saved - before.saved) }], { session });

        const after = await Goal.findOne({ _id: id, userId }).session(session);
        return { goal: after!, savedBefore: before.saved };
    });

    // After the commit: a notification never decides whether money landed.
    await checkGoalMilestone(goal, savedBefore);

    reply.ok(res, goalReply(goal, await resolveZone(req)), "Contribution added");
}

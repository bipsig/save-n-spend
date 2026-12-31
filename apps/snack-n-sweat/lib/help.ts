// Help's questions. Each answer states the rule the code follows, and every number in one comes
// from the constant the code uses, so the text can't drift from the app. The figures come first:
// they're what people ask about.
import type { IconName } from '@/lib/icons'
import { ANSWER_DAYS } from '@/lib/notice'
import { MAX_ITEMS } from '@/lib/outboxPolicy'
import type { ChipTint } from '@/theme/gradients'
import { PEEK_MS } from '@/store/settings'

export type HelpItem = { icon: IconName; tint: ChipTint; question: string; answer: string }

/** Calories in the food table are per this many grams. */
export const KCAL_BASIS_GRAMS = 100
/** The Compendium edition the burned estimate uses. */
export const COMPENDIUM_YEAR = 2024

export const HELP_ITEMS: HelpItem[] = [
  {
    icon: 'meal', tint: 'orange', question: 'How are calories worked out?',
    answer: `Snack n Sweat splits what you type into items and matches each to its food table: USDA FoodData Central, plus our own recipe estimates for dishes USDA doesn't have. Calories are the grams times the food's calories per ${KCAL_BASIS_GRAMS} g. Every figure is an estimate, and you can change any item.`,
  },
  {
    icon: 'info', tint: 'amber', question: 'What do "Recipe estimate" and "Your figure" mean?',
    answer: 'Recipe estimate: we worked it out from a typical home recipe. Your figure: you corrected that dish before and chose to use your number next time.',
  },
  {
    icon: 'list', tint: 'teal', question: 'What do "at least" and "not tracked" mean for nutrients?',
    answer: "Nutrients come from the same food table as calories. A rough guess, or an item whose calories you typed by hand, has calories only, so it isn't tracked. A total with an item like that reads at least, because the missing part can only add to it. Meals saved before nutrients were added aren't tracked until you save them again. A recipe's vitamins can read high, because they're worked out from raw ingredients.",
  },
  {
    icon: 'goals', tint: 'green', question: 'What do Reach and Limit mean on a nutrient target?',
    answer: "A Reach target is an amount you want to get to in a day. Today shows how much is left to reach it, then that it's reached. A Limit is an amount you want to stay at or under. Today shows how much is left before it, then how far over. You pick which one when you set the target, and you can change it any time. Snack n Sweat doesn't suggest amounts.",
  },
  {
    icon: 'burned', tint: 'red', question: 'How is "burned" estimated?',
    answer: `Minutes of the workout times a value for that activity from the ${COMPENDIUM_YEAR} Adult Compendium, times your latest weight on or before that day. Without a weight there is no estimate. It can be off by a quarter to a half, so it's shown beside what you ate and never taken off your daily target.`,
  },
  {
    icon: 'workout', tint: 'violet', question: 'How are sets counted?',
    answer: "Each exercise is counted one way: reps (push-ups), reps and weight (bench press), or time (plank). Weight is in kg; for dumbbells and kettlebells it's the weight of one, shown as kg each, and volume uses it as typed. Best set is the heaviest weight (a tie goes to more reps), the most reps, or the longest time. Weight added to a bodyweight set, like a vest, is shown but left out of the best. Your own exercise keeps the way it's counted; you can rename it.",
  },
  {
    icon: 'burned', tint: 'orange', question: 'Do sets change calories?',
    answer: "No. The estimate comes from the workout's minutes, its effort and your weight, as for any workout. A Gym workout where every exercise is bodyweight, like push-ups and planks, uses the Compendium's value for calisthenics; with any weights or machines in it, the value for gym weight training. Sets and reps never change it.",
  },
  {
    icon: 'streak', tint: 'amber', question: 'How does the streak count?',
    answer: "Days in a row with at least one meal logged, in your account's time zone. Today counts as soon as you log something; until then the streak runs to yesterday.",
  },
  {
    icon: 'review', tint: 'violet', question: 'How is the weekly review worked out?',
    answer: "From Monday, Today shows the week just ended, Monday to Sunday in your account's time zone, until you close it. The daily average counts only the days with a meal logged, and says how many: a day with nothing logged is left out, not counted as zero. Weight compares the week's last weigh-in with the last one before the week, looking back up to four weeks. Your goals are compared as they are now, and editing an entry from that week changes its review.",
  },
  {
    icon: 'globe', tint: 'blue', question: 'When does my day start?',
    answer: "At midnight in your account's time zone. Change the zone under More > Account > Time zone.",
  },
  {
    icon: 'privacy', tint: 'violet', question: 'What does privacy mode hide?',
    answer: `Every figure on this phone, until you tap one to peek for ${PEEK_MS / 1000} seconds. Files you export show every figure.`,
  },
  {
    icon: 'offline', tint: 'teal', question: 'Can I use it offline?',
    answer: `Screens you've opened show their last copy. A new meal or workout, and your weight or water for a day, wait on this phone and sync on their own when you're back; Today counts them meanwhile. Up to ${MAX_ITEMS} can wait. Changing or deleting an entry needs a connection.`,
  },
  {
    icon: 'warning', tint: 'amber', question: 'What does "Snack n Sweat is paused" mean?',
    answer: 'The server is switched off for a while. Your entries are safe. Saving waits until it is back, and the strip goes by itself.',
  },
  {
    icon: 'phone', tint: 'pink', question: 'Is anything shared with Save n Spend?',
    answer: 'No. A different account and a different database, with nothing linked. The two only run on the same server.',
  },
  {
    icon: 'delete', tint: 'red', question: 'What happens if I delete my account?',
    answer: "You're signed out on every phone and the account closes. Nothing is erased: sign in again to reopen it. To have it erased, write to us.",
  },
  {
    icon: 'export', tint: 'teal', question: 'How do I get a copy of my data?',
    answer: `More > Export my data sends a JSON or CSV file to your share sheet. For anything else, write to us: we answer within ${ANSWER_DAYS} days.`,
  },
]

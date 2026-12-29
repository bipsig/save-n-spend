// What a release note's link opens, in words, for its accessibility label. Pure, so a
// test can check every link in the bundled notes has a name.

const DESTINATIONS: Record<string, string> = {
  "/": "Home",
  "/activity": "Activity",
  "/bills": "Bills",
  "/bills?suggestions=1": "Bills, with the recurring payments it found",
  "/budget": "Budget",
  "/cash-flow": "Cash flow",
  "/feedback": "Report a problem",
  "/health": "your health score",
  "/help": "Help & FAQ",
  "/insights": "Insights",
  "/insights?export=1": "the Insights export",
  "/investments": "Investments",
  "/investments?export=1": "the Investments export",
  "/investments?tab=trends": "Investments, on Trends",
  "/manage-accounts": "Accounts",
  "/review-history": "your reviews",
  "/trips": "Trips",
  "/warranties": "Warranties & returns",
  "/whats-new": "What's new",
};

export const linkDestination = (href: string): string | undefined => DESTINATIONS[href];

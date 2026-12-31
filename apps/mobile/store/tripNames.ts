import { useEffect } from "react";
import { get } from "@/lib/api";
import type { TripsPayload } from "@save-n-spend/types";
import { create } from "zustand";
import { sessionGeneration } from "@/store/session";

type TripName = { name: string; emoji: string; startDate: string; endDate: string };

interface TripNameState {
  byId: Record<string, TripName>;
  loaded: boolean;
  load: () => Promise<void>;
  reset: () => void;
}

// Every trip's name and days, for tagging rows elsewhere (Activity, the Trips list in Insights
// and Review) that carry only a tripId. Loaded on first use rather than at sign-in — most
// sessions never show a trip row.
let inFlight: Promise<void> | null = null;
/** Ids missing from a loaded list that were asked for again this session. */
const asked = new Set<string>();

export const useTripNameStore = create<TripNameState>((set) => ({
  byId: {},
  loaded: false,

  load: () => {
    if (inFlight) return inFlight;
    const started = sessionGeneration();
    const run: Promise<void> = get<TripsPayload>("/trips")
      .then(({ trips }) => {
        if (started !== sessionGeneration()) return;
        set({ byId: Object.fromEntries(trips.map((t) => [t._id, { name: t.name, emoji: t.emoji, startDate: t.startDate, endDate: t.endDate }])), loaded: true });
      })
      .finally(() => { if (inFlight === run) inFlight = null; });
    inFlight = run;
    return run;
  },

  // A load still on its way for the previous session is not joined by the next one.
  reset: () => {
    inFlight = null;
    asked.clear();
    set({ byId: {}, loaded: false });
  },
}));

/** A trip's name and emoji by id, loading the list the first time one is asked for. */
export const useTripName = (id: string | null | undefined): TripName | null => {
  const trip = useTripNameStore((s) => (id ? s.byId[id] : undefined));
  const loaded = useTripNameStore((s) => s.loaded);
  const known = !!trip;
  useEffect(() => {
    if (!id || known) return;
    // A trip made since the list loaded (on another phone) is asked for once, not on every render.
    if (loaded && asked.has(id)) return;
    if (loaded) asked.add(id);
    void useTripNameStore.getState().load().catch(() => {});
  }, [id, loaded, known]);
  return trip ?? null;
};

import { createContext } from "svelte";

import type { ScreenMemory } from "#lib/navigation/scroll-memory.ts";

import type { HistorySeries } from "./history-series.ts";

export type OpenGroups = readonly HistorySeries["key"][];

export const [getOpenGroupsMemory, setOpenGroupsMemory] =
  createContext<ScreenMemory<OpenGroups>>();

// The last events this tab loaded, so going back to the list or opening one of
// them shows something at once while the page asks for the current state.
import type { api } from "zanahoria-shared";
import { http } from "./api";

let known: api.EventDto[] | null = null;

export async function loadEvents(): Promise<api.EventDto[]> {
  known = await http.events();
  return known;
}
export const knownEvents = () => known;
export const knownEvent = (policy: string) => known?.find((e) => e.eventPolicy === policy) ?? null;

import { create } from "zustand";

/** A newer version for computers. */
interface AvailableUpdate {
  version: string;
  installing?: boolean;
}

export const useAvailableUpdate = create<{ update: AvailableUpdate | null }>(() => ({ update: null }));
export const setAvailableUpdate = (update: AvailableUpdate | null) => useAvailableUpdate.setState({ update });

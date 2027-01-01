import { usesTestData } from "@/lib/dev/devState";
import { isDemoMode } from "@/lib/runtime";

/** Whether nothing of someone's own can be lost. */
export const mayChangeData = () => usesTestData() || isDemoMode();

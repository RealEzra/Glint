import { useEffect, useState } from "react";
import { DevTools } from "@/dev/DevTools";
import { remoteSource } from "@/dev/source";

/** The dev tools in a window of their own. Everything they show and do is in Glint's main window. */
export function DevWindow() {
  const [source] = useState(remoteSource);
  useEffect(() => {
    document.title = "Glint dev tools";
  }, []);
  return <DevTools source={source} />;
}

import { useRef } from "react";
import { useMet } from "@/components/party/Met";
import { usePartyStore } from "@/lib/party/partyStore";
import { cn } from "@/lib/utils";

/** A quiet line under the title in the Ambient player, when there's something true to say about this song. */
export function SongNote({ song, className }: { song: string | undefined; className?: string }) {
  const note = usePartyStore((s) => (s.note?.song === song ? s.note?.text : undefined));
  useMet("note", Boolean(note));
  // It fades out with its song's title, after the next song has already started
  const said = useRef(note);
  if (note) said.current = note;
  const text = note ?? said.current;
  return text ? <p className={cn("party-note truncate", className)}>{text}</p> : null;
}

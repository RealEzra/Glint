import { useEffect, useRef, useState } from "react";
import { ListMusic, Loader2, PartyPopper, ShieldCheck, Users } from "lucide-react";
import { JamKeepCard } from "@/components/jam/JamKeep";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ShowCodeButton } from "@/components/jam/JamCode";
import { Input } from "@/components/ui/input";
import { MAX_ACCOUNT_LINK } from "@/lib/jam/guestServer";
import { cleanName, MAX_NAME, showCode } from "@/lib/jam/protocol";
import { isAndroidRuntime } from "@/lib/runtime";
import { isDemoJam, useJamStore } from "@/store/jamStore";

const FACTS = [
  { icon: Users, title: "Same song, same moment", text: "Everyone hears the same second of the same song, so you can talk about it on a call." },
  { icon: ListMusic, title: "Everyone plays their own copy", text: "The Jam never sends your music. Glint looks for each song in your library, on your music server, on one that a friend shares, or on Spotify through Soloist." },
  { icon: ShieldCheck, title: "What others see", text: "Your name, the songs you add, and whether you have the one that plays. No files, folders or covers from them." },
];

/** Before a Jam: your name, and then start one or join a friend's. */
export function JamStart() {
  const { name: savedName, phase, problem, lost, before, invited, invite, setName, start, join, leave, playBefore, dismissProblem, codeShown } = useJamStore();
  const [name, setTyped] = useState(savedName);
  const [code, setCode] = useState(lost ? showCode(lost) : "");
  const [asked, setAsked] = useState(false);
  const nameField = useRef<HTMLInputElement | null>(null);
  const joining = phase === "joining";

  useEffect(() => () => dismissProblem(), [dismissProblem]);
  useEffect(() => {
    if (invited) setCode(showCode(invited));
  }, [invited]);

  /** Nobody has to know who "Anonymous" is, so a name is needed first. */
  const withName = (work: () => void) => {
    if (!cleanName(name)) {
      setAsked(true);
      nameField.current?.focus();
      return;
    }
    setName(name);
    work();
  };

  if (joining) {
    return (
      <Card className="flex flex-col items-center gap-4 px-6 py-16 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
        <p role="status" className="text-sm">Joining the Jam…</p>
        <Button variant="outline" size="sm" onClick={leave}>Cancel</Button>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {problem && <p role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm">{problem}</p>}
      {invited && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/50 bg-primary/10 px-4 py-3 text-sm">
          <span className="min-w-0">The link you opened is an invitation to a Jam.</span>
          <span className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => { invite(null); setCode(""); }}>No, thanks</Button>
            <Button size="sm" onClick={() => withName(() => join(invited))}>Join</Button>
          </span>
        </div>
      )}
      <JamKeepCard />
      {before && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm">
          <span className="min-w-0">Before the Jam, you were playing “{before[0].title}”{before.length > 1 && ` and ${before.length - 1} more`}.</span>
          <Button variant="outline" size="sm" onClick={playBefore}>Play it again</Button>
        </div>
      )}
      <Card className="divide-y">
        <div className="space-y-2 p-5 sm:p-6">
          <label htmlFor="jam-name" className="block text-sm font-medium">Your name in the Jam</label>
          <Input
            id="jam-name"
            ref={nameField}
            value={name}
            maxLength={MAX_NAME}
            autoComplete="off"
            placeholder="What your friends call you"
            aria-invalid={asked && !cleanName(name)}
            aria-describedby="jam-name-hint"
            className="max-w-xs"
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => cleanName(name) && setName(name)}
          />
          <p id="jam-name-hint" className={asked && !cleanName(name) ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
            {asked && !cleanName(name) ? "Enter a name first, so your friends know who you are." : "Glint remembers it on this device."}
          </p>
        </div>
        <div className="grid sm:grid-cols-2 sm:divide-x max-sm:divide-y">
          <div className="flex flex-col items-start gap-3 p-5 sm:p-6">
            <h2 className="font-semibold">Start a Jam</h2>
            <p className="flex-1 text-sm text-muted-foreground">You get a code and a link to send to your friends. The song you're playing now becomes the first one.</p>
            <Button onClick={() => withName(() => void start())}><PartyPopper /> Start a Jam</Button>
          </div>
          <form
            className="flex flex-col items-start gap-3 p-5 sm:p-6"
            onSubmit={(e) => {
              e.preventDefault();
              withName(() => join(code));
            }}
          >
            <h2 className="font-semibold">Join a friend</h2>
            <label htmlFor="jam-code" className="flex-1 text-sm text-muted-foreground">Paste their link or type the code.</label>
            <div className="flex w-full gap-2">
              <Input id="jam-code" value={code} maxLength={MAX_ACCOUNT_LINK} autoComplete="off" spellCheck={false} placeholder="ABCD-2345" className={codeShown ? "font-mono" : "jam-code-hidden font-mono"} onChange={(e) => setCode(e.target.value)} />
              {code && <ShowCodeButton />}
              <Button type="submit" variant="secondary" disabled={!code.trim()}>Join</Button>
            </div>
          </form>
        </div>
      </Card>
      <ul className="grid gap-4 sm:grid-cols-3">
        {FACTS.map(({ icon: Icon, title, text }) => (
          <li key={title} className="space-y-1 px-1">
            <h3 className="flex items-center gap-2 text-sm font-medium"><Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden /> {title}</h3>
            <p className="text-xs text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>
      {isAndroidRuntime() && <p className="px-1 text-xs text-muted-foreground">You can turn the screen off or use other apps during a Jam. Swiping Glint away also leaves the Jam.</p>}
      {isDemoJam() && <p className="px-1 text-xs text-muted-foreground">This is a demo, so either button opens a Jam with made-up friends.</p>}
    </div>
  );
}

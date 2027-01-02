import { useState } from "react";
import { Loader2, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { hostOf, onlyAtHome, packAccount } from "@/lib/jam/guestServer";
import { toServerError } from "@/lib/server/request";
import { useJamStore } from "@/store/jamStore";
import { canUseServer, useServerStore } from "@/store/serverStore";

/** The host's side: a guest account on their server goes into the link, so friends hear songs that they don't have. */
export function ShareServer() {
  const shared = useJamStore((s) => s.shared);
  const share = useJamStore((s) => s.share);
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">Share your music server</p>
          <p className="text-xs text-muted-foreground wrap-anywhere">
            {shared
              ? `The link now brings along “${shared.username}” on ${hostOf(shared.address)}. Copy it again and send it, also to friends who are here already.`
              : "Friends who don't have a song hear it from there."}
          </p>
        </div>
        {shared
          ? <Button variant="outline" size="sm" onClick={() => share(null)}>Stop</Button>
          : <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Cancel" : "Set up"}</Button>}
      </div>
      {shared && (
        <p className="text-xs text-muted-foreground">
          {onlyAtHome(shared.address) && "This address only works for friends in your own network. "}
          Whoever has the link can sign in as this guest, also after the Jam. To end that, change the guest's password on your server.
        </p>
      )}
      {!shared && open && <GuestForm onDone={() => setOpen(false)} />}
    </div>
  );
}

function GuestForm({ onDone }: { onDone: () => void }) {
  const own = useServerStore((s) => s.server);
  const [address, setAddress] = useState(own?.address ?? "");
  const [username, setUsername] = useState("");
  const [secret, setSecret] = useState("");
  const [testing, setTesting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const complete = Boolean(address.trim() && username.trim() && secret);

  const run = async () => {
    if (!complete || testing) return;
    if (own && hostOf(own.address) === hostOf(address) && own.username.toLowerCase() === username.trim().toLowerCase()) {
      return setProblem("That's your own account. Make another one for guests on your server, so nobody gets your password.");
    }
    setTesting(true);
    setProblem(null);
    const { code } = useJamStore.getState();
    try {
      const { address: checked } = await useServerStore.getState().test({ address, username, secret, apiKey: false });
      const account = { address: checked, username: username.trim(), secret };
      if (!packAccount(account)) throw new Error("This account doesn't fit in a link. Use a shorter password.");
      // The Jam may be over by now
      if (useJamStore.getState().code === code) useJamStore.getState().share(account);
      onDone();
    } catch (err) {
      setProblem(toServerError(err).message);
      setTesting(false);
    }
  };

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <p className="text-xs text-muted-foreground">Make an account for guests on your server first, one that can only listen. Its password is in the link, so never use your own.</p>
      <Input aria-label="Server address" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="https://music.example.com" value={address} onChange={(e) => setAddress(e.target.value)} className="font-mono text-xs" />
      <Input aria-label="Guest's username" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="Guest's username" value={username} onChange={(e) => setUsername(e.target.value)} className="text-xs" />
      <Input type="password" autoComplete="off" aria-label="Guest's password" placeholder="Guest's password" value={secret} onChange={(e) => setSecret(e.target.value)} className="text-xs" />
      {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      <Button type="submit" size="sm" disabled={!complete || testing}>{testing && <Loader2 className="animate-spin motion-reduce:animate-none" />} Add to the link</Button>
    </form>
  );
}

/** The friend's side. The address is from a link, so Glint only goes there when they say yes. */
export function OfferedServer() {
  const offered = useJamStore((s) => s.offered);
  const guest = useServerStore((s) => s.guest);
  const { takeOffer, refuseOffer } = useJamStore.getState();
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const address = guest?.address ?? offered?.address;
  if (!address) return null;

  const connect = async () => {
    setConnecting(true);
    setProblem(null);
    try {
      await takeOffer();
    } catch (err) {
      setProblem(toServerError(err).message);
    }
    setConnecting(false);
  };

  const usable = canUseServer();
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Server className="h-4 w-4 shrink-0 text-primary" aria-hidden /> A friend's music server</h2>
      <p role="status" className="text-sm text-muted-foreground wrap-anywhere">
        {guest ? (
          <>Songs you don't have come from <span className="font-mono text-foreground">{hostOf(address)}</span> until the Jam is over.</>
        ) : usable ? (
          <>The link lets you hear songs you don't have from <span className="font-mono text-foreground">{hostOf(address)}</span>. Only connect if you know whose it is. They can see your internet address and what you play from there.</>
        ) : (
          "The link also brings along your friend's music server, but Glint can only use it on a computer."
        )}
      </p>
      {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        {guest || !usable ? (
          <Button variant="outline" size="sm" onClick={refuseOffer}>{guest ? "Disconnect" : "OK"}</Button>
        ) : (
          <>
            <Button size="sm" disabled={connecting} onClick={() => void connect()}>{connecting && <Loader2 className="animate-spin motion-reduce:animate-none" />} Connect</Button>
            <Button variant="ghost" size="sm" onClick={refuseOffer}>No, thanks</Button>
          </>
        )}
      </div>
    </Card>
  );
}

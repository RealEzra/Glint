import { useState } from "react";
import { Languages, Loader2 } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LANGUAGES, readServer, testTranslator } from "@/lib/lyrics/translate";
import { useTranslationStore } from "@/store/translationStore";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Translated lyrics need a server that the person picks. Glint has none of its own. */
export function TranslationCard() {
  const { on, server, apiKey, target, change } = useTranslationStore();
  const [typedServer, setTypedServer] = useState(server);
  const [typedKey, setTypedKey] = useState(apiKey);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);
  const unsaved = typedServer.trim() !== server || typedKey.trim() !== apiKey;

  const save = async () => {
    if (busy) return;
    setResult(null);
    try {
      const address = readServer(typedServer);
      setBusy(true);
      // A short test, so mistakes show up here and not in the middle of a song
      const test = await testTranslator({ server: address, apiKey: typedKey.trim(), target });
      change({ server: address, apiKey: typedKey.trim() });
      setTypedServer(address);
      setResult({ text: `It works: “${test}”`, failed: false });
    } catch (err) {
      setResult({ text: messageOf(err), failed: true });
    } finally {
      setBusy(false);
    }
  };
  const forget = () => {
    change({ server: "", apiKey: "" });
    setTypedServer("");
    setTypedKey("");
    setResult(null);
  };

  return (
    <SettingsCard icon={Languages} title="Translation">
      <SwitchRow
        id="setting-translate-lyrics"
        label="Translate lyrics"
        desc="Shows a translation below each line, except in the single lyric line. Glint sends the lyrics you open to the server you enter here, so pick one you trust."
        checked={on}
        onChange={(next) => change({ on: next })}
      />
      {on && (
        <>
          <SettingRow id="setting-translation-language" label="Translate into">
            <select
              aria-label="Translate into"
              value={target}
              onChange={(e) => change({ target: e.target.value })}
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs"
            >
              {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </SettingRow>
          <SettingRow
            stacked
            id="setting-translation-server"
            label="Translation server"
            desc="The address of a LibreTranslate server, either your own or one you have access to. Some need an API key. Both are saved on this device only and aren't in backups."
          >
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <Input aria-label="Server address" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="https://translate.example.com" value={typedServer} onChange={(e) => setTypedServer(e.target.value)} className="font-mono text-xs" />
              <div className="flex flex-wrap gap-2">
                <Input type="password" autoComplete="off" aria-label="API key" placeholder="API key, if the server needs one" value={typedKey} onChange={(e) => setTypedKey(e.target.value)} className="min-w-40 flex-1 font-mono text-xs" />
                <Button type="submit" disabled={!typedServer.trim() || busy}>{busy && <Loader2 className="animate-spin" />} {unsaved ? "Test and save" : "Test"}</Button>
                {server && <Button type="button" variant="outline" disabled={busy} onClick={forget}>Remove</Button>}
              </div>
            </form>
            <p role="status" className={result?.failed ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
              {result?.text ?? (server ? `Lyrics are sent to ${server}` : "Nothing is sent until you save a server.")}
            </p>
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openExternalUrl } from "@/lib/runtime";

/** An address with buttons to copy it and, for pages, to open it. */
export function AddressRow({ label, url, canOpen }: { label: string; url: string; canOpen?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1 rounded-xl border bg-muted/40 py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 break-all font-mono text-xs">{url}</code>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? "Copied" : `Copy ${label}`}
        title="Copy"
        onClick={() => {
          void navigator.clipboard.writeText(url).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          }, () => {});
        }}
      >
        {copied ? <Check className="text-primary" /> : <Copy />}
      </Button>
      {canOpen && (
        <Button variant="ghost" size="icon-sm" aria-label={`Open ${label}`} title="Open in the browser" onClick={() => openExternalUrl(url)}><ExternalLink /></Button>
      )}
    </div>
  );
}

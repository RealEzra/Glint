import { useState } from "react";
import { FileText, LifeBuoy, Loader2, Save } from "lucide-react";
import { SettingRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { invoke } from "@/lib/native";
import { saveFile } from "@/lib/saveFile";

/** Shows the report before it's saved, so nobody shares something they haven't seen. */
export function ProblemReportCard() {
  const [report, setReport] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const open = async () => {
    setStatus(null);
    try {
      setReport(await invoke<string>("get_problem_report"));
    } catch {
      setStatus("Glint couldn't read the report. Restart Glint and try again.");
    }
  };

  return (
    <SettingsCard icon={LifeBuoy} title="Problem report">
      <SettingRow
        id="setting-problem-report"
        label="Save problem report"
        desc={<span role="status">{status ?? "Something doesn't work? Glint notes errors in a small file on this device, without songs, files, names, keys or addresses. Save it to add it to a bug report. Glint never sends it."}</span>}
      >
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => void open()}><FileText /> Show report</Button>
      </SettingRow>
      {report !== null && <ReportDialog report={report} onClose={() => setReport(null)} onSaved={() => { setReport(null); setStatus("Report saved."); }} />}
    </SettingsCard>
  );
}

function ReportDialog({ report, onClose, onSaved }: { report: string; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      if (await saveFile("glint-problem-report.txt", report)) onSaved();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] rounded-xl">
        <DialogHeader>
          <DialogTitle>Problem report</DialogTitle>
          <DialogDescription>This is all that gets saved. Read it before you share it.</DialogDescription>
        </DialogHeader>
        <pre tabIndex={0} role="region" aria-label="Report" className="min-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-muted/40 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">{report}</pre>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {failed && <p role="alert" className="mr-auto text-xs text-destructive">The report wasn't saved. Try another folder.</p>}
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
          <Button size="sm" onClick={() => void save()} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

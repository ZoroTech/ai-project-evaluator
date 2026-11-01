import { useState } from "react";
import { api } from "../../lib/api";
import { DEMO_MODE } from "../../lib/demo/config";
import { Btn, Card, Field, Input, Page, useToast } from "../../components/ui";

interface ImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export default function BulkImport() {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const downloadTemplate = () => {
    const csv = "email,full_name,role,year,branch,division,batch\nstudent1@pvppcoe.ac.in,Example Student,student,TE,Computer Engineering,A,B1\n";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "roster-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    if (DEMO_MODE && !file.name.toLowerCase().endsWith(".csv")) {
      toast("CSV rosters only — use the CSV template below", "error");
      return;
    }
    const form = new FormData();
    form.append("file", file);
    setBusy(true);
    try {
      // Shared api() client: Demo Mode parses the CSV locally, live mode
      // sends it to the backend. Both return the same normalized result.
      const raw = await api<Record<string, unknown>>("/roster/import", { method: "POST", form });
      const errors = (raw.errors as unknown[]) || [];
      const data: ImportResult = {
        inserted: (raw.inserted as number) ?? (raw.created as number) ?? 0,
        updated: (raw.updated as number) ?? 0,
        skipped: (raw.skipped as number) ?? 0,
        errors: errors.map((x) =>
          typeof x === "string" ? x : `Row ${(x as { row: number }).row}: ${(x as { detail: string }).detail}`,
        ),
      };
      setResult(data);
      toast(`Import done: ${data.inserted} inserted, ${data.updated} updated, ${data.skipped} skipped`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Import failed", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Bulk Student Import"
      subtitle="Import the department roster from CSV or XLSX. Import creates roster entries only — it never creates user accounts. Accounts are created when rostered people sign in."
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card title="Upload roster file">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field label="Roster file (.csv or .xlsx)" hint="Required column: email. Optional: full_name, role (student/teacher), year, branch, division, batch.">
              <Input type="file" accept=".csv,.xlsx,.xls" required onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Btn type="submit" disabled={busy || !file}>{busy ? "Importing…" : "Import roster"}</Btn>
              <Btn variant="ghost" onClick={downloadTemplate}>Download CSV template</Btn>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Re-importing the same file updates existing entries instead of duplicating them.
              Students on the roster can then create accounts via Google sign-in; password
              registration is open to institutional domains.
            </p>
          </form>
        </Card>

        <Card title="Import result">
          {!result ? (
            <p className="text-sm text-slate-500">
              Results appear here after an import: how many entries were inserted, updated, or skipped,
              plus per-row errors for the first problem rows.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-emerald-700">{result.inserted}</p>
                  <p className="text-xs text-slate-500">Inserted</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-blue-700">{result.updated}</p>
                  <p className="text-xs text-slate-500">Updated</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-amber-700">{result.skipped}</p>
                  <p className="text-xs text-slate-500">Skipped</p>
                </div>
              </div>
              {result.errors.length > 0 && (
                <ul className="mt-4 space-y-1">
                  {result.errors.map((err, i) => (
                    <li key={i} className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">{err}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}

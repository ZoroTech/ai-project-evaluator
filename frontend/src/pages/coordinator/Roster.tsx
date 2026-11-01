import { useState } from "react";
import { del, get } from "../../lib/api";
import { Btn, Card, Empty, Input, LoadingOrError, Page, Select, tdCls, thCls, trCls, useApi, useToast } from "../../components/ui";
import { useAuth } from "../../lib/auth";

interface RosterEntry {
  id: number;
  email: string;
  full_name?: string | null;
  role: string;
  year?: string | null;
  branch?: string | null;
  division?: string | null;
  batch?: string | null;
}

export default function Roster() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [role, setRole] = useState("");
  const [batch, setBatch] = useState("");
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApi(
    () => get<RosterEntry[]>(`/roster${role ? `?role=${role}` : ""}${batch ? `${role ? "&" : "?"}batch=${encodeURIComponent(batch)}` : ""}`),
    [role, batch],
  );

  const rows = (data || []).filter((r) =>
    !search || r.email.toLowerCase().includes(search.toLowerCase())
    || (r.full_name || "").toLowerCase().includes(search.toLowerCase()),
  );

  const remove = async (id: number, email: string) => {
    if (!confirm(`Remove ${email} from the roster? This does not delete any user account.`)) return;
    try {
      await del(`/roster/${id}`);
      toast("Roster entry removed", "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Delete failed", "error");
    }
  };

  return (
    <Page
      title="Student Roster"
      subtitle="Pre-approved students and faculty. Only rostered students can create accounts via Google sign-in — importing the roster is what unlocks self-registration."
    >
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_180px_160px]">
        <Input placeholder="Search by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          <option value="student">Students</option>
          <option value="teacher">Faculty</option>
        </Select>
        <Input placeholder="Filter batch…" value={batch} onChange={(e) => setBatch(e.target.value)} />
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {rows.length === 0 ? (
          <Empty title="No roster entries match" hint="Import a roster CSV or XLSX from the admin Bulk Import page. Roster import never creates user accounts — accounts are created when rostered people sign in." />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <thead>
                  <tr>
                    <th className={thCls}>Email</th>
                    <th className={thCls}>Name</th>
                    <th className={thCls}>Role</th>
                    <th className={thCls}>Year / Branch</th>
                    <th className={thCls}>Div / Batch</th>
                    {user?.role === "admin" && <th className={thCls}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={trCls}>
                      <td className={tdCls}>{r.email}</td>
                      <td className={tdCls}>{r.full_name || "—"}</td>
                      <td className={tdCls}>{r.role}</td>
                      <td className={tdCls}>{r.year || "—"} / {r.branch || "—"}</td>
                      <td className={tdCls}>{r.division || "—"} / {r.batch || "—"}</td>
                      {user?.role === "admin" && (
                        <td className={tdCls}>
                          <Btn variant="danger" onClick={() => remove(r.id, r.email)}>Remove</Btn>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate-500">{rows.length} entries shown.</p>
          </Card>
        )}
      </LoadingOrError>
    </Page>
  );
}

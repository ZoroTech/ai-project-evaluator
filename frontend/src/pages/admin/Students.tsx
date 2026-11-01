import { useState } from "react";
import { get, post, type StudentProfile } from "../../lib/api";
import { Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, tdCls, thCls, trCls, useApi, useToast } from "../../components/ui";

export default function AdminStudents() {
  const { toast } = useToast();
  const [year, setYear] = useState("");
  const [branch, setBranch] = useState("");
  const [batch, setBatch] = useState("");
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApi(() => {
    const params = new URLSearchParams();
    if (year) params.set("year", year);
    if (branch) params.set("branch", branch);
    if (batch) params.set("batch", batch);
    if (search) params.set("search", search);
    const qs = params.toString();
    return get<StudentProfile[]>(`/students${qs ? `?${qs}` : ""}`);
  }, [year, branch, batch, search]);

  // Student self-registration is disabled, so the admin creates student
  // accounts here (or via bulk import + provisioning). The student logs
  // in with these credentials.
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", password: "", roll_number: "", branch: "", year: "", division: "", batch: "" });
  const createStudent = async () => {
    if (!form.full_name.trim() || !form.email.trim() || form.password.length < 8) {
      toast("Name, email and a password of at least 8 characters are required", "error");
      return;
    }
    try {
      await post("/admin/users", { ...form, role: "student" });
      toast("Student account created", "success");
      setForm({ full_name: "", email: "", password: "", roll_number: "", branch: "", year: "", division: "", batch: "" });
      setShowCreate(false);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create student account", "error");
    }
  };

  return (
    <Page title="Student Directory" subtitle="Every registered student, filterable by year, branch, batch, or name/email/roll number." actions={<Btn onClick={() => setShowCreate(!showCreate)}>{showCreate ? "Close form" : "+ Create student account"}</Btn>}>
      {showCreate && (
        <Card title="Create a student account" subtitle="Students cannot register themselves — give them these credentials.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name"><Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
            <Field label="Email"><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Password (min 8 characters)"><Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <Field label="Roll number"><Input value={form.roll_number} onChange={(e) => setForm({ ...form, roll_number: e.target.value })} /></Field>
            <Field label="Branch"><Input value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} placeholder="Computer Engineering" /></Field>
            <Field label="Year"><Select value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}><option value="">Select…</option><option>FE</option><option>SE</option><option>TE</option><option>BE</option></Select></Field>
            <Field label="Division"><Input value={form.division} onChange={(e) => setForm({ ...form, division: e.target.value })} /></Field>
            <Field label="Batch"><Input value={form.batch} onChange={(e) => setForm({ ...form, batch: e.target.value })} /></Field>
          </div>
          <Btn className="mt-4" onClick={createStudent}>Create account</Btn>
        </Card>
      )}
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Input placeholder="Search name, email, roll…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>
          <option value="FE">FE</option><option value="SE">SE</option>
          <option value="TE">TE</option><option value="BE">BE</option>
        </Select>
        <Input placeholder="Branch…" value={branch} onChange={(e) => setBranch(e.target.value)} />
        <Input placeholder="Batch…" value={batch} onChange={(e) => setBatch(e.target.value)} />
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.length === 0 ? (
          <Empty title="No students match" hint="Students appear here once the admin creates their account. Pre-approved roster entries live on the coordinator Roster page until an account exists." />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead>
                  <tr>
                    <th className={thCls}>Name</th>
                    <th className={thCls}>Email</th>
                    <th className={thCls}>Roll</th>
                    <th className={thCls}>Year / Branch</th>
                    <th className={thCls}>Div / Batch</th>
                    <th className={thCls}>Skills</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((s) => (
                    <tr key={s.id} className={trCls}>
                      <td className={tdCls}>{s.user.full_name}</td>
                      <td className={tdCls}>{s.user.email}</td>
                      <td className={tdCls}>{s.roll_number || "—"}</td>
                      <td className={tdCls}>{s.year || "—"} / {s.branch || "—"}</td>
                      <td className={tdCls}>{s.division || "—"} / {s.batch || "—"}</td>
                      <td className={tdCls}>{s.skills.slice(0, 4).join(", ")}{s.skills.length > 4 ? "…" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate-500">{data.length} students shown.</p>
          </Card>
        ))}
      </LoadingOrError>
    </Page>
  );
}

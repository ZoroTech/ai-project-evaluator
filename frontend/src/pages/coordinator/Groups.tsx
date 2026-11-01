import { useState } from "react";
import { del, get, post, put, type Group, type StudentProfile, type Teacher } from "../../lib/api";
import {
  Badge, Btn, Card, Empty, Field, Input, LoadingOrError, Modal, Page, Select, Textarea, useApi, useToast,
} from "../../components/ui";
import { useAuth } from "../../lib/auth";

export default function CoordinatorGroups() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [status, setStatus] = useState("");
  const [batch, setBatch] = useState("");
  const { data, loading, error, reload } = useApi(async () => {
    const [groups, teachers, ungrouped] = await Promise.all([
      get<Group[]>(`/groups${status ? `?status=${status}` : ""}${batch ? `${status ? "&" : "?"}batch=${encodeURIComponent(batch)}` : ""}`),
      get<Teacher[]>("/teachers"),
      get<StudentProfile[]>("/students/ungrouped").catch(() => [] as StudentProfile[]),
    ]);
    return { groups, teachers, ungrouped };
  }, [status, batch]);

  const [exception, setException] = useState<Group | null>(null);
  const [exceptionReason, setExceptionReason] = useState("");
  const [mentorTarget, setMentorTarget] = useState<Group | null>(null);
  const [mentorId, setMentorId] = useState("");
  const [memberTarget, setMemberTarget] = useState<Group | null>(null);
  const [newMember, setNewMember] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", batch: "", division: "", academic_year: "", mentor_id: "" });

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg, "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Action failed", "error");
    }
  };

  return (
    <Page
      title="Group Management"
      subtitle="Publish groups, approve exceptions for incomplete groups, assign mentors, and adjust membership — all under the server-enforced rules."
      actions={<Btn onClick={() => setCreateOpen(true)}>Create group manually</Btn>}
    >
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="needs_review">Needs review</option>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
        </Select>
        <Input placeholder="Filter by batch…" value={batch} onChange={(e) => setBatch(e.target.value)} />
      </div>

      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.groups.length === 0 ? (
          <Empty title="No groups match" hint="Generate groups from the roster, or create one manually." />
        ) : (
          <div className="grid gap-4">
            {data.groups.map((g) => (
              <Card key={g.id} title={g.name} subtitle={`Batch ${g.batch}${g.division ? ` · Division ${g.division}` : ""}`}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Badge value={g.status} />
                  {g.exception_approved && <span className="text-xs text-emerald-700">Exception approved</span>}
                  <span className="text-sm text-slate-500">{g.members.length}/4 members</span>
                </div>
                <p className="text-sm text-slate-500">
                  {g.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "No members yet"}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {g.status !== "active" && g.status !== "archived" && (
                    <Btn variant="outline" onClick={() => act(() => post(`/groups/${g.id}/publish`), "Group published")}>Publish</Btn>
                  )}
                  {g.status === "needs_review" && (
                    <Btn variant="ghost" onClick={() => { setException(g); setExceptionReason(g.exception_reason || ""); }}>
                      {g.exception_approved ? "Edit exception" : "Approve exception"}
                    </Btn>
                  )}
                  <Btn variant="ghost" onClick={() => { setMentorTarget(g); setMentorId(g.mentor_id ? String(g.mentor_id) : ""); }}>Assign mentor</Btn>
                  <Btn variant="ghost" onClick={() => setMemberTarget(g)}>Manage members</Btn>
                  {user?.role === "admin" && g.status !== "archived" && (
                    <Btn variant="danger" onClick={() => act(() => del(`/groups/${g.id}`), "Group archived")}>Archive</Btn>
                  )}
                </div>
              </Card>
            ))}
          </div>
        ))}
      </LoadingOrError>

      {exception && (
        <Modal title={`Exception approval: ${exception.name}`} onClose={() => setException(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-500">
              Incomplete groups ({exception.members.length} of 4) can only go active with your explicit
              exception approval. Record the reason — it's stored with the group.
            </p>
            <Field label="Reason">
              <Textarea value={exceptionReason} onChange={(e) => setExceptionReason(e.target.value)} placeholder="e.g. Only 3 students in this batch; approved as an exception" />
            </Field>
            <div className="flex gap-2">
              <Btn onClick={() => act(async () => {
                await put(`/groups/${exception.id}/exception`, { approved: true, reason: exceptionReason || null });
                setException(null);
              }, "Exception approved")}>
                Approve exception
              </Btn>
              <Btn variant="ghost" onClick={() => act(async () => {
                await put(`/groups/${exception.id}/exception`, { approved: false, reason: null });
                setException(null);
              }, "Exception revoked")}>
                Revoke
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {mentorTarget && (
        <Modal title={`Assign mentor: ${mentorTarget.name}`} onClose={() => setMentorTarget(null)}>
          <div className="flex flex-col gap-4">
            <Field label="Mentor">
              <Select value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
                <option value="">Select a mentor…</option>
                {(data?.teachers || []).map((t) => (
                  <option key={t.id} value={t.id}>{t.user.full_name}{t.department ? ` · ${t.department}` : ""}</option>
                ))}
              </Select>
            </Field>
            <Btn disabled={!mentorId} onClick={() => act(async () => {
              await put(`/groups/${mentorTarget.id}/mentor`, { mentor_id: Number(mentorId) });
              setMentorTarget(null);
            }, "Mentor assigned")}>
              Assign mentor
            </Btn>
            <p className="text-xs text-slate-500">One mentor can supervise many groups — there's no cap on groups per mentor.</p>
          </div>
        </Modal>
      )}

      {memberTarget && (
        <Modal title={`Members: ${memberTarget.name}`} onClose={() => setMemberTarget(null)}>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              {memberTarget.members.map((m) => (
                <div key={m.student_id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
                  <span className="text-sm text-slate-900">
                    {m.student_name || `#${m.student_id}`}
                    {m.is_leader && <span className="ml-2 text-xs text-blue-700">(leader)</span>}
                  </span>
                  <span className="flex gap-2">
                    {!m.is_leader && (
                      <Btn variant="outline" onClick={() => act(() => put(`/groups/${memberTarget.id}/leader`, { student_id: m.student_id }), "Group leader assigned")}>
                        Make leader
                      </Btn>
                    )}
                    <Btn variant="danger" onClick={() => act(() => del(`/groups/${memberTarget.id}/members/${m.student_id}`), "Member removed")}>
                      Remove
                    </Btn>
                  </span>
                </div>
              ))}
            </div>
            <Field label="Add a student (not on a team yet)">
              <Select value={newMember} onChange={(e) => setNewMember(e.target.value)}>
                <option value="">Select a student…</option>
                {(data?.ungrouped || []).map((s) => (
                  <option key={s.id} value={s.id}>{s.user.full_name}{s.batch ? ` · Batch ${s.batch}` : ""}</option>
                ))}
              </Select>
            </Field>
            <Btn disabled={!newMember} onClick={() => act(async () => {
              await post(`/groups/${memberTarget.id}/members`, { student_id: Number(newMember) });
              setNewMember("");
            }, "Member added")}>
              Add member
            </Btn>
            <p className="text-xs text-slate-500">Adding beyond 4 members or across batches is rejected by the server.</p>
          </div>
        </Modal>
      )}

      {createOpen && (
        <Modal title="Create group manually" onClose={() => setCreateOpen(false)}>
          <form className="flex flex-col gap-4" onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              await post("/groups", {
                name: createForm.name, batch: createForm.batch,
                division: createForm.division || undefined,
                academic_year: createForm.academic_year || undefined,
                mentor_id: createForm.mentor_id ? Number(createForm.mentor_id) : undefined,
                member_student_ids: [],
              });
              setCreateOpen(false);
            }, "Group created");
          }}>
            <Field label="Group name"><Input required value={createForm.name} onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))} /></Field>
            <Field label="Batch (required)"><Input required value={createForm.batch} onChange={(e) => setCreateForm((f) => ({ ...f, batch: e.target.value }))} /></Field>
            <Field label="Division"><Input value={createForm.division} onChange={(e) => setCreateForm((f) => ({ ...f, division: e.target.value }))} /></Field>
            <Field label="Academic year"><Input value={createForm.academic_year} onChange={(e) => setCreateForm((f) => ({ ...f, academic_year: e.target.value }))} /></Field>
            <Field label="Mentor (optional)">
              <Select value={createForm.mentor_id} onChange={(e) => setCreateForm((f) => ({ ...f, mentor_id: e.target.value }))}>
                <option value="">No mentor yet</option>
                {(data?.teachers || []).map((t) => (
                  <option key={t.id} value={t.id}>{t.user.full_name}</option>
                ))}
              </Select>
            </Field>
            <Btn type="submit">Create group</Btn>
          </form>
        </Modal>
      )}
    </Page>
  );
}

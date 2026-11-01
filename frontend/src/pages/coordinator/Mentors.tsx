import { useState } from "react";
import { get, put, type Group, type Teacher } from "../../lib/api";
import { Btn, Card, Empty, Field, LoadingOrError, Modal, Page, Select, useApi, useToast } from "../../components/ui";

export default function CoordinatorMentors() {
  const { toast } = useToast();
  const { data, loading, error, reload } = useApi(async () => {
    const [teachers, groups] = await Promise.all([
      get<Teacher[]>("/teachers"),
      get<Group[]>("/groups"),
    ]);
    return { teachers, groups };
  }, []);
  const [assign, setAssign] = useState<Teacher | null>(null);
  const [groupId, setGroupId] = useState("");

  const groupsFor = (teacherId: number) => (data?.groups || []).filter((g) => g.mentor_id === teacherId);

  return (
    <Page title="Mentor Assignment" subtitle="Assign mentors to groups. One mentor can supervise many groups — the counts below are live, not targets.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.teachers.length === 0 ? (
          <Empty title="No faculty accounts yet" hint="Admins create faculty accounts from Faculty Management. Once created, mentors appear here for assignment." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {data.teachers.map((t) => {
              const mine = groupsFor(t.id);
              return (
                <Card key={t.id} title={t.user.full_name} subtitle={t.department || "No department listed"}>
                  <p className="text-sm text-slate-500">
                    {mine.length} group{mine.length === 1 ? "" : "s"} ·{" "}
                    {mine.reduce((n, g) => n + g.members.length, 0)} students
                  </p>
                  {mine.length > 0 && (
                    <p className="mt-2 text-sm text-slate-500">{mine.map((g) => g.name).join(", ")}</p>
                  )}
                  <div className="mt-4">
                    <Btn variant="ghost" onClick={() => { setAssign(t); setGroupId(""); }}>Assign to a group</Btn>
                  </div>
                </Card>
              );
            })}
          </div>
        ))}
      </LoadingOrError>

      {assign && (
        <Modal title={`Assign ${assign.user.full_name} to a group`} onClose={() => setAssign(null)}>
          <div className="flex flex-col gap-4">
            <Field label="Group">
              <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                <option value="">Select a group…</option>
                {(data?.groups || []).map((g) => (
                  <option key={g.id} value={g.id}>{g.name} · Batch {g.batch} ({g.members.length}/4)</option>
                ))}
              </Select>
            </Field>
            <Btn disabled={!groupId} onClick={async () => {
              try {
                await put(`/groups/${groupId}/mentor`, { mentor_id: assign.id });
                toast("Mentor assigned", "success");
                setAssign(null);
                reload();
              } catch (err) {
                toast(err instanceof Error ? err.message : "Assignment failed", "error");
              }
            }}>
              Assign mentor
            </Btn>
          </div>
        </Modal>
      )}
    </Page>
  );
}

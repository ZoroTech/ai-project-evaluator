import { useState } from "react";
import { post, type Project } from "../lib/api";
import { Btn, Field, Modal, Select, Textarea, useToast } from "./ui";

/** Mentor/admin review dialog: mark under review, approve, decline (resubmittable), or reject. */
export default function ReviewModal({
  project, onClose, onDone,
}: {
  project: Project;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [status, setStatus] = useState("approved");
  const [feedback, setFeedback] = useState(project.feedback || "");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post(`/projects/${project.id}/review`, { status, feedback: feedback || null });
      toast(`Project ${status}`, "success");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Review failed", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Review: ${project.title}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-slate-500">{project.description}</p>
        <p className="text-xs text-slate-500">
          Team: {project.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "—"}
        </p>
        <Field label="Decision">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="under_review">Mark under review</option>
            <option value="approved">Approve — creates milestones & rubric</option>
            <option value="declined">Decline — students can edit & resubmit</option>
            <option value="rejected">Reject — final</option>
          </Select>
        </Field>
        <Field label="Feedback" hint="Students see this on their proposal page">
          <Textarea required value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Be specific: what works, what must change, and why." />
        </Field>
        <Btn type="submit" disabled={busy} className="self-start">
          {busy ? "Saving…" : "Submit review"}
        </Btn>
      </form>
    </Modal>
  );
}

import { useState } from "react";
import { post, type Project } from "../lib/api";
import { Btn, Field, Modal, Select, Textarea, useToast } from "./ui";

/**
 * Mentor/admin review dialog: mark under review, approve, decline
 * (resubmittable), or reject (final). Rules enforced here and on the
 * backend: decline and reject REQUIRE feedback — the student needs to
 * know what to fix, and a rejection permanently closes the proposal.
 * Approve and under-review feedback is optional.
 *
 * Approve and reject are final, visible-to-students decisions, so they
 * get a confirmation step naming exactly what happens (approve links the
 * project to the existing group and closes the group's other proposals as
 * Not Selected; reject permanently blocks resubmission).
 */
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
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const feedbackRequired = status === "declined" || status === "rejected";
  const needsConfirmation = status === "approved" || status === "rejected";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (needsConfirmation && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await post(`/projects/${project.id}/review`, { status, feedback: feedback.trim() || null });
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
          <Select
            value={status}
            onChange={(e) => { setStatus(e.target.value); setConfirming(false); }}
          >
            <option value="under_review">Mark under review</option>
            <option value="approved">Approve — links to the existing group</option>
            <option value="declined">Decline — students can edit & resubmit</option>
            <option value="rejected">Reject — final, no resubmission</option>
          </Select>
        </Field>
        <Field
          label="Feedback"
          hint={feedbackRequired
            ? "Required: students see this and, for a decline, edit against it before resubmitting."
            : "Optional. Students see this on their proposal page."}
        >
          <Textarea
            required={feedbackRequired}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Be specific: what works, what must change, and why."
          />
        </Field>
        {confirming && status === "approved" && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Approving links “{project.title}” to this group — no new group is created — and
            closes the group’s other pending proposals as Not Selected. Students will see
            this decision immediately.
          </p>
        )}
        {confirming && status === "rejected" && (
          <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            Rejecting permanently blocks resubmission of this proposal. The decision and
            your reason are kept on the record. Are you sure?
          </p>
        )}
        <div className="flex gap-2">
          {confirming && (
            <Btn type="button" variant="ghost" onClick={() => setConfirming(false)}>
              Go back
            </Btn>
          )}
          <Btn type="submit" disabled={busy} className="self-start">
            {busy ? "Saving…" : confirming ? `Confirm ${status === "approved" ? "approval" : "rejection"}` : needsConfirmation ? `Continue to confirm ${status}` : "Submit review"}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}

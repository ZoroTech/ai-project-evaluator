import { get, type Project } from "../lib/api";
import { Field, Select, useApi } from "./ui";

/** Shared project picker: loads the viewer's own projects (role-scoped by the API). */
export default function ProjectSelect({
  value, onChange, label = "Project",
}: {
  value: number | null;
  onChange: (project: Project | null) => void;
  label?: string;
}) {
  const { data, loading } = useApi(() => get<Project[]>("/projects"), []);
  const projects = data || [];
  return (
    <Field label={label}>
      <Select
        value={value ?? ""}
        disabled={loading}
        onChange={(e) => {
          const id = Number(e.target.value);
          onChange(projects.find((p) => p.id === id) || null);
        }}
      >
        <option value="">{loading ? "Loading projects…" : projects.length === 0 ? "No projects yet" : "Select a project…"}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>{p.title} ({p.status})</option>
        ))}
      </Select>
    </Field>
  );
}

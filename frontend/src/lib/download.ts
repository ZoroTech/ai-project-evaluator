import { API_BASE, getToken, type Project, type Upload } from "./api";
import { DEMO_MODE } from "./demo/config";

/** Download one uploaded document. In Demo Mode no archive is stored, so
 * the download is an honest manifest summary instead of a fake ZIP. */
export async function downloadUpload(project: Project, u: Upload): Promise<void> {
  if (DEMO_MODE) {
    const text = [
      `Download — ${project.title} (version ${u.version_number})`,
      `Original file: ${u.original_filename}`,
      `Files in manifest: ${u.file_manifest.map((f) => f.name).join(", ") || "none recorded"}`,
      `Notes: ${u.notes || "—"}`,
      "Sample data: no real archive is stored for this record.",
    ].join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.title.replace(/[^a-z0-9 _-]/gi, "")}_v${u.version_number}_manifest.txt`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  const res = await fetch(`${API_BASE}/projects/${project.id}/uploads/${u.id}/download`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!res.ok) throw new Error("Download failed");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = u.original_filename;
  a.click();
  URL.revokeObjectURL(url);
}

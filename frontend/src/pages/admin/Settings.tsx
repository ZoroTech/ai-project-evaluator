import { get } from "../../lib/api";
import { Card, LoadingOrError, Page, useApi } from "../../components/ui";

interface Settings {
  institutional_email_domain: string;
  admin_emails_count: number;
  coordinator_emails_count: number;
  max_team_size: number;
  frontend_origins: string[];
  storage: { bucket: string; configured: boolean };
  ai: { provider: string; llm_configured: boolean; embeddings_configured: boolean; embedding_dim: number };
  email: { smtp_configured: boolean };
}

function Row({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
      <span className="text-sm text-slate-500">{label}</span>
      <span className={`text-sm font-medium ${ok === undefined ? "text-slate-900" : ok ? "text-emerald-700" : "text-amber-700"}`}>
        {value}
      </span>
    </div>
  );
}

export default function Settings() {
  const { data, loading, error, reload } = useApi(() => get<Settings>("/admin/settings"), []);

  return (
    <Page
      title="System Settings"
      subtitle="What the backend is actually configured with. Secrets are never returned by this endpoint — values here are safe to display. To change a setting, edit the backend's .env and restart it."
    >
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            <Card title="Access">
              <div className="flex flex-col gap-2">
                <Row label="Institutional email domain" value={data.institutional_email_domain} />
                <Row label="Admin allowlist entries" value={String(data.admin_emails_count)} />
                <Row label="Coordinator allowlist entries" value={String(data.coordinator_emails_count)} />
                <Row label="Maximum team size" value={String(data.max_team_size)} />
                <Row label="Allowed frontend origins" value={data.frontend_origins.join(", ")} />
              </div>
            </Card>
            <Card title="Storage">
              <div className="flex flex-col gap-2">
                <Row label="Supabase bucket" value={data.storage.bucket} />
                <Row label="Storage configured" value={data.storage.configured ? "Yes" : "No — uploads will be refused until configured"} ok={data.storage.configured} />
              </div>
            </Card>
            <Card title="AI">
              <div className="flex flex-col gap-2">
                <Row label="AI provider" value={data.ai.provider} />
                <Row label="LLM configured" value={data.ai.llm_configured ? "Yes" : "No — rule-based estimates are used"} ok={data.ai.llm_configured} />
                <Row label="Embeddings configured" value={data.ai.embeddings_configured ? "Yes" : "No — TF-IDF similarity is used"} ok={data.ai.embeddings_configured} />
                <Row label="Embedding dimension" value={String(data.ai.embedding_dim)} />
              </div>
            </Card>
            <Card title="Email">
              <div className="flex flex-col gap-2">
                <Row label="SMTP configured" value={data.email.smtp_configured ? "Yes" : "No — reset/verification emails are skipped"} ok={data.email.smtp_configured} />
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Without SMTP, password-reset and verification links are only printed to the backend
                console when ALLOW_DEV_EMAIL_PRINT is explicitly enabled — never on a shared host.
              </p>
            </Card>
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}

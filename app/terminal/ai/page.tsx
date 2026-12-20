import type { Metadata } from "next";
import Link from "next/link";
import { Notice, PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { checkEntitlement } from "@/lib/entitlements/check";
import { isAdminClientConfigured } from "@/lib/supabase/admin";
import { AssistantForm } from "./assistant-form";

export const metadata: Metadata = { title: "AI Intelligence" };

export default async function AiPage() {
  const user = await requireTerminalUser();
  const entitled = user.mode === "authenticated" && await checkEntitlement("ai_assistant");
  const auditReady = isAdminClientConfigured();
  const enabled = entitled && auditReady;
  const providerEnabled = process.env.SFI_AI_ENABLED === "true";
  const statusMessage = !entitled
    ? "The research assistant is not included in this account."
    : !auditReady
      ? "The server-side audit store is not configured. The assistant is disabled until its protected audit database key is set."
    : providerEnabled
      ? "Evidence retrieval is available. Model generation remains unavailable until an approved provider adapter is installed."
      : "Evidence retrieval is available. No AI provider is connected, so no question or source content is sent outside SFI.";
  const examples = [
    "What were the reported total assets for [company] in FY2025?",
    "Find approved announcements about [company] and summarize their dates.",
    "Which source pages support the FY2024 financial statement for [company]?",
  ];

  return <>
    <PageHeader code="AI" title="AI Intelligence" description="A research assistant grounded in approved SFI records with traceable source references." />
    <PanelGrid>
      <Panel title="Research assistant" span={8}>
        <AssistantForm enabled={enabled} statusMessage={statusMessage} />
        <h3 className="subhead">Example questions</h3>
        <ul className="example-list">{examples.map((question) => <li key={question}>{question}</li>)}</ul>
        <Notice tone="caution">Explain-only scope. No personalized recommendations, price targets or predictions. Generated answers require human review before publication.</Notice>
        <p><Link href="/terminal/ai/events">View the sourced event-impact map</Link></p>
      </Panel>
      <Panel title="Evidence and controls" span={4}>
        <ol className="steps">
          <li>Only approved records with an active licence that permits AI processing can enter retrieval.</li>
          <li>Each result carries its source, period, page where available, and retrieval time.</li>
          <li>Missing evidence is reported as missing; figures are not estimated.</li>
          <li>External model use stays disabled until a provider and its terms are approved.</li>
          <li>Questions, outcomes and citations are recorded for audit; feedback is append-only.</li>
        </ol>
      </Panel>
    </PanelGrid>
  </>;
}

import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { isStaffMfaRequired } from "@/lib/auth/staff-mfa";
import { StaffMfaSetup } from "@/components/auth/staff-mfa-setup";
import { PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";

export const metadata = { title: "Staff MFA | Samuel Financial Intelligence" };

export default async function StaffMfaPage({ searchParams }: { searchParams: Promise<{ required?: string }> }) {
  const user = await requireTerminalUser();
  const { required } = await searchParams;
  return <>
    <PageHeader code="SEC" title="Authenticator security" description="Use a TOTP authenticator app to protect SFI review and publishing tools." />
    <PanelGrid><Panel title="Staff MFA" span={8}>
      <p>Signed in as {user.email || user.name}.</p>
      <StaffMfaSetup required={required === "1" && isStaffMfaRequired()} />
    </Panel></PanelGrid>
  </>;
}

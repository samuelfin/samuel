import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";
import { getUserProfile } from "@/lib/data/profile";
import { updateProfile } from "./actions";

export const metadata: Metadata = { title: "Account profile" };

export default async function ProfilePage() {
  const profile = await getUserProfile();
  return <><PageHeader code="ACCT" title="Account profile" description="Manage the name and display preferences attached to your free SFI account." /><PanelGrid><Panel title="Your profile" span={8}><form action={updateProfile} className="workspace-form"><label>Display name<input name="displayName" maxLength={120} required defaultValue={profile.displayName} /></label><label>Avatar URL (optional)<input name="avatarUrl" type="url" maxLength={500} defaultValue={profile.avatarUrl ?? ""} placeholder="https://…" /></label><label className="workspace-checkbox"><input type="checkbox" name="lowData" defaultChecked={profile.lowData} /> Prefer a low data experience</label><button type="submit">Save profile</button></form><p><Link href="/terminal/security/mfa">Authenticator security →</Link></p></Panel><Panel title="Account tier" span={4}><p>Free access is active. Payment features are not configured.</p></Panel></PanelGrid></>;
}

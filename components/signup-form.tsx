"use client";

import { type SubmitEvent, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function SignupForm({ configured }: { configured: boolean }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured) return;
    setBusy(true); setMessage("");
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signUp({
        email, password, options: { data: { full_name: name.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback?next=/terminal` },
      });
      if (error) throw error;
      setMessage("If registration is available for this address, check your email for a confirmation link.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start registration. Please try again.");
    } finally { setBusy(false); }
  }
  return <main className="auth-page"><section className="auth-brand"><Link className="brand" href="/" aria-label="Samuel Financial Intelligence"><span className="brand-mark">S<span>•</span></span><span className="brand-copy"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link></section><section className="auth-content"><div className="auth-card"><div className="auth-eyebrow">FREE SFI ACCOUNT</div><h1>Create your account<span>.</span></h1><p className="auth-intro">Registration is free. Your account unlocks watchlists and alerts.</p><form className="auth-form" onSubmit={submit}><label>Name<input autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} required /></label><label>Email address<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label><label>Password<input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></label><button className="auth-submit" disabled={busy || !configured}>{busy ? "Creating account…" : "Create free account"}<span>→</span></button></form>{message && <p className="auth-message" role="status">{message}</p>}<p className="auth-legal"><Link href="/login">Already have an account? Sign in</Link></p></div></section></main>;
}

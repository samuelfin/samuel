"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type SetupMode = "loading" | "enroll" | "verify" | "complete" | "error";

export function StaffMfaSetup({ required }: { required: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<SetupMode>("loading");
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function prepare() {
      try {
        const supabase = createClient();
        const [assurance, factors] = await Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]);
        if (assurance.error || factors.error) throw new Error("MFA status could not be checked.");
        if (assurance.data.currentLevel === "aal2") {
          if (required) router.replace("/terminal");
          else if (active) {
            setMode("complete");
            setMessage("This account already has an active second factor.");
          }
          return;
        }

        const verified = factors.data.totp[0];
        if (verified) {
          if (!active) return;
          setFactorId(verified.id);
          setMode("verify");
          return;
        }

        const pending = factors.data.all.find((factor) => factor.factor_type === "totp" && factor.status === "unverified");
        if (pending) {
          if (!active) return;
          setFactorId(pending.id);
          setMode("verify");
          setMessage("Finish verifying the authenticator app you started setting up.");
          return;
        }

        const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "SFI staff authenticator", issuer: "Samuel Financial Intelligence" });
        if (enrolled.error || enrolled.data.type !== "totp") throw new Error("Authenticator setup could not be started. Check that TOTP is enabled in Supabase Auth.");
        if (!active) return;
        setFactorId(enrolled.data.id);
        setQrCode(`data:image/svg+xml;utf-8,${encodeURIComponent(enrolled.data.totp.qr_code)}`);
        setSecret(enrolled.data.totp.secret);
        setMode("enroll");
      } catch {
        if (!active) return;
        setMode("error");
        setMessage("MFA setup could not be loaded. Try again or contact the platform administrator.");
      }
    }
    void prepare();
    return () => { active = false; };
  }, [required, router]);

  async function verify(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setMessage("");
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
      if (error) throw error;
      // A document navigation sends the newly-upgraded session to the first request.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- auth cookies must accompany the first protected request
      window.location.assign("/terminal");
    } catch {
      setMessage("That code could not be verified. Check the authenticator clock and try the current code.");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "loading") return <p role="status">Checking your authentication factors…</p>;
  return <div className="staff-mfa-setup">
    {mode === "enroll" ? <>
      <p>Scan this QR code with an authenticator app, then enter the six-digit code it shows.</p>
      {qrCode ? <Image src={qrCode} alt="TOTP enrollment QR code" width={220} height={220} unoptimized /> : null}
      <details><summary>Can’t scan the code?</summary><p>Enter this secret manually: <code>{secret}</code></p></details>
    </> : null}
    {mode === "verify" ? <p>Enter the current six-digit code from your authenticator app.</p> : null}
    {mode === "verify" || mode === "enroll" ? <form className="auth-form" onSubmit={verify}>
      <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" minLength={6} maxLength={8} required value={code} onChange={(event) => setCode(event.target.value)} /></label>
      <button className="auth-submit" disabled={busy || !factorId}>{busy ? "Verifying…" : "Verify and continue"}<span>→</span></button>
    </form> : null}
    {message ? <p className="auth-message" role="status">{message}</p> : null}
    {required ? <p className="panel-note">Staff workspace access requires a verified authenticator factor.</p> : null}
  </div>;
}

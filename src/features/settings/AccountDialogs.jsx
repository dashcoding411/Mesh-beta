import { useState } from "react";
import { Download } from "lucide-react";

import { clearTime } from "@/lib/timeMeter";
import { auth } from "@/firebase";
import { changePassword, resetPassword, reauthenticateAndDelete, authMessage, verifyEmail } from "@/lib/auth";
import { clearAllDrafts } from "@/lib/drafts";
import { exportMyData, deleteMyAccountData, setMyBirthYear } from "@/data";
import { validBirthYear, passwordProblem } from "@/lib/validate";
import { navigate } from "@/lib/router";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import { Field, Input, Checkbox } from "@/components/ui/Field";
import { InlineMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";

import { Row } from "./SettingsLayout";

export function VerifyEmailButton({ email }) {
  const toast = useToast();
  const [state, setState] = useState("idle"); // idle | busy | sent
  return (
    <Button size="sm" loading={state === "busy"} disabled={state === "sent"} onClick={async () => {
      setState("busy");
      try {
        await verifyEmail();
        setState("sent");
        toast({ title: "Check your email", body: `We sent a link to ${email}. Open it on any device.` });
      } catch (err) { setState("idle"); toast({ tone: "error", title: authMessage(err) }); }
    }}>{state === "sent" ? "Sent" : "Verify"}</Button>
  );
}

export function SetPasswordButton({ email }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button size="sm" loading={busy} onClick={async () => {
      setBusy(true);
      try { await resetPassword(email); toast({ title: "Check your email", body: `We sent a link to ${email} to set a password.` }); }
      catch (err) { toast({ tone: "error", title: authMessage(err) }); }
      finally { setBusy(false); }
    }}>Set one</Button>
  );
}

export function DataExportRow() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const data = await exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mesh-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Your data is downloading", body: "A JSON file with your profile, posts, comments and more." });
    } catch (err) {
      console.error(err);
      toast({ tone: "error", title: "Couldn't build your export", body: "Try again in a moment." });
    } finally { setBusy(false); }
  };
  return (
    <Row id="export" icon={Download} label="Download your data"
      action={<Button size="sm" loading={busy} onClick={run}>Download</Button>} />
  );
}

export function PasswordDialog({ onClose }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!current) errs.current = "Enter your current password.";
    const weak = passwordProblem(next, { email: auth.currentUser?.email || "" });
    if (weak) errs.next = weak;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await changePassword(current, next);
      toast({ title: "Password changed" });
      onClose();
    } catch (err) {
      setErrors({ submit: authMessage(err) });
      setBusy(false);
    }
  };

  return (
    <Dialog title="Change password" onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Current password" error={errors.current}>
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password" hint="At least 8 characters." error={errors.next}>
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <div aria-live="polite"><InlineMessage>{errors.submit}</InlineMessage></div>
        <Button type="submit" variant="primary" full loading={busy}>Change password</Button>
      </form>
    </Dialog>
  );
}

export function BirthYearDialog({ onClose, onSaved, title = "Set your birth year", dismissible = true }) {
  const [year, setYear] = useState("");
  const [turned16, setTurned16] = useState(null);
  const [truthful, setTruthful] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!truthful) return setError("Confirm that this is your real birth year.");
    const v = validBirthYear(year);
    if (v.error) return setError(v.error);
    if (v.borderline && turned16 === null) return setError("Say whether you've had your birthday this year.");
    if (v.borderline && turned16 === false) return setError("Mesh is for people 16 and over.");
    setBusy(true);
    try {
      await setMyBirthYear(v.year);
      onSaved(v.year);
    } catch {
      setError("Couldn't save that. It can only be set once. If it's already set, contact us to correct it.");
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onClose} size="sm" dismissible={dismissible}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-callout text-fg-muted">
          Use your real birth year. Australian law sets a minimum age for social media, it can only be set once, and accounts with a
          false age are closed. It's never shown to anyone.
        </p>
        <Field label="Your birth year" error={error}>
          <Input inputMode="numeric" autoComplete="bday-year" value={year} maxLength={4}
            onChange={(e) => { setYear(e.target.value.replace(/\D/g, "")); setTurned16(null); setError(""); }} placeholder="YYYY" />
        </Field>
        {validBirthYear(year).borderline && (
          <fieldset>
            <legend className="mb-1.5 text-callout font-medium">Have you had your birthday yet this year?</legend>
            <div role="radiogroup" className="grid grid-cols-2 gap-2">
              {[[true, "Yes"], [false, "Not yet"]].map(([v, label]) => (
                <button key={label} type="button" role="radio" aria-checked={turned16 === v} onClick={() => setTurned16(v)}
                  className={`press min-h-11 rounded-control border px-3 text-callout font-semibold ${turned16 === v ? "border-accent bg-accent-soft text-fg" : "border-field bg-surface-2 text-fg-muted hover:text-fg"}`}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <Checkbox checked={truthful} onChange={setTruthful}>This is my real birth year. I understand my account will be closed if it isn&apos;t.</Checkbox>
        <Button type="submit" variant="primary" full loading={busy}>Save birth year</Button>
      </form>
    </Dialog>
  );
}

export function DeleteDialog({ hasPassword, onClose }) {
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (confirmText !== "DELETE") return setError("Type DELETE in capitals to confirm.");
    if (hasPassword && !password) return setError("Enter your password to confirm it's you.");
    setBusy(true);
    try {
      const uid = auth.currentUser?.uid;
      await deleteMyAccountData();
      await reauthenticateAndDelete(hasPassword ? password : null);
      clearAllDrafts();
      clearTime(uid);
      navigate("/", { replace: true });
    } catch (err) {
      setError(authMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Delete your account?" onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-callout text-fg-muted">
          This permanently removes your profile, posts, reposts and handle. Messages you've sent stay visible to the
          people you sent them to. <strong className="text-fg">This can't be undone.</strong>
        </p>
        <p className="text-caption text-fg-subtle">Want a copy first? Download your data from Settings before you go.</p>
        {hasPassword && (
          <Field label="Your password">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        <Field label={<>Type <span className="font-mono">DELETE</span> to confirm</>}>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" autoComplete="off" />
        </Field>
        <div aria-live="polite"><InlineMessage>{error}</InlineMessage></div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose}>Keep my account</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={confirmText !== "DELETE"}>Delete account permanently</Button>
        </div>
      </form>
    </Dialog>
  );
}

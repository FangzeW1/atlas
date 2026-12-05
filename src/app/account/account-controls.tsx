"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { accountLimits } from "@/lib/auth/policy";

import { getUser, isSignInRequired, notifySessionChange, watchSession, withSessionLock, type User } from "./session";
type Action = "sign-up/email" | "sign-in/email" | "update-user" | "sign-out";

function failureMessage(action: Action, response: Response) {
  if (response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"));
    return seconds > 0 ? `Too many requests. Try again in ${seconds} seconds.` : "Too many requests. Try again shortly.";
  }
  if (response.status >= 500) return "The account service is unavailable. Try again shortly.";
  if (action === "sign-in/email") return "Couldn’t sign in. Check your email and password.";
  if (action === "update-user") return "Couldn’t update your display name. Check your session and try again.";
  if (action === "sign-out") return "Couldn’t sign out. Try again.";
  return "Couldn’t register. Check the form and try again.";
}

export function AccountControls() {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [register, setRegister] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const userId = useRef<string | null>(null);
  const version = useRef(0);
  const submitting = useRef(false);
  const checkingSession = useRef(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      if (submitting.current) return;
      const request = ++version.current;
      checkingSession.current = true;
      setRevalidating(true);
      try {
        const current = await getUser();
        if (!active || request !== version.current) return;
        if ((current?.id ?? null) !== userId.current) {
          setMessage("");
          setRegister(false);
        }
        userId.current = current?.id ?? null;
        setUser(current);
        setStatus("ready");
      } catch {
        if (!active || request !== version.current) return;
        userId.current = null;
        setUser(null);
        setRegister(false);
        setMessage("");
        setStatus("unavailable");
      } finally {
        if (active && request === version.current) {
          checkingSession.current = false;
          setRevalidating(false);
        }
      }
    }

    const stopWatching = watchSession(refresh);
    void refresh();
    return () => {
      active = false;
      stopWatching();
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>, action: Action) {
    event.preventDefault();
    if (submitting.current || checkingSession.current) return;
    if (action === "update-user" && (!user || user.id !== userId.current)) return;
    submitting.current = true;
    version.current++;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (action === "update-user" && user) body.expectedUserId = user.id;
    setPending(true);
    setMessage("");

    try {
      const send = () => fetch(`/api/auth/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const response = await (action === "sign-in/email" || action === "sign-out"
        ? withSessionLock(send)
        : send());
      if (!response.ok) {
        if (response.status === 409 && (action === "update-user" || action === "sign-in/email")) {
          const current = await getUser();
          userId.current = current?.id ?? null;
          form.reset();
          setUser(current);
          setRegister(false);
          setMessage(action === "sign-in/email"
            ? "An account is already signed in. Sign out before switching accounts."
            : "Your account changed. The display name wasn’t updated.");
          return;
        }
        if (user && await isSignInRequired(response)) {
          userId.current = null;
          setUser(null);
          setRegister(false);
        }
        setMessage(failureMessage(action, response));
        return;
      }

      form.reset();
      if (action === "sign-out") {
        userId.current = null;
        setUser(null);
        setRegister(false);
        setMessage("Signed out.");
      } else if (action === "sign-up/email") {
        setRegister(false);
        setMessage("You can now sign in with your email and password.");
      } else {
        const current = await getUser();
        userId.current = current?.id ?? null;
        setUser(current);
        setMessage(current ? (action === "update-user" ? "Display name updated." : "Signed in.") : "Session ended. Sign in again.");
      }
    } catch {
      userId.current = null;
      setUser(null);
      setRegister(false);
      setMessage("Couldn’t confirm your account state. Reload this page to reconnect.");
      setStatus("unavailable");
    } finally {
      notifySessionChange();
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <section className="panel account-panel" aria-label="Account controls">
      {status === "loading" && <p role="status">Checking your session…</p>}
      {status === "unavailable" && (
        <div className="account-fields">
          <p role="status">{message || "The account service is unavailable."}</p>
          <button className="secondary" type="button" onClick={() => window.location.reload()}>Reload account page</button>
        </div>
      )}
      {status === "ready" && (
        <>
          {user ? (
            <>
              <p className="muted">Signed in as {user.email}</p>
              <form className="account-fields" method="post" key={`${user.id}:${user.name}`}
                onSubmit={(event) => void submit(event, "update-user")}>
                <label>
                  Display name
                  <input name="name" autoComplete="name" required maxLength={accountLimits.name} defaultValue={user.name} disabled={revalidating} />
                </label>
                <button className="primary" disabled={pending || revalidating}>Update display name</button>
              </form>
              <form method="post" onSubmit={(event) => void submit(event, "sign-out")}>
                <button className="secondary" disabled={pending || revalidating}>Sign out</button>
              </form>
            </>
          ) : (
            <>
              <h2>{register ? "Create an account" : "Sign in"}</h2>
              <form className="account-fields" method="post" key={String(register)}
                onSubmit={(event) => void submit(event, register ? "sign-up/email" : "sign-in/email")}>
                {register && <label>Name<input name="name" autoComplete="name" required maxLength={accountLimits.name} /></label>}
                <label>Email<input name="email" type="email" autoComplete="email" required maxLength={accountLimits.email} /></label>
                <label>
                  Password
                  <input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required
                    minLength={register ? accountLimits.minPassword : undefined} maxLength={accountLimits.maxPassword}
                    aria-describedby={register ? "password-hint" : undefined} />
                </label>
                {register && <p id="password-hint" className="muted">Use {accountLimits.minPassword} to {accountLimits.maxPassword} characters.</p>}
                <button className="primary" disabled={pending || revalidating}>{register ? "Register" : "Sign in"}</button>
              </form>
              <button className="secondary" type="button" disabled={pending || revalidating}
                onClick={() => { setRegister(!register); setMessage(""); }}>
                {register ? "Back to sign in" : "Create an account"}
              </button>
            </>
          )}
          <p className="account-status" role="status">{pending ? "Working…" : revalidating ? "Checking your session…" : message}</p>
        </>
      )}
    </section>
  );
}

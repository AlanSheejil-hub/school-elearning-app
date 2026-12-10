"use client";

import { ArrowUpRight, BookOpen, GraduationCap, LoaderCircle, LogIn, Presentation, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "./api-client";

export type Account = { id: string; name: string; email: string; role: "teacher" | "student" };

export function SignIn({ demo, onSignIn }: { demo: boolean; onSignIn: (account: Account) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn(credentials: { email: string; password: string }) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ account: Account }>("sign-in", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials),
      });
      onSignIn(result.account);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void signIn({ email, password });
  }

  return (
    <main className="signin-page">
      <section className="signin-intro">
        <div className="brand"><span className="brand-icon"><GraduationCap size={25} /></span>Lesson Studio</div>
        <div className="signin-intro-content">
          <span className="signin-book"><BookOpen size={30} aria-hidden /></span>
          <h1>From textbook to classroom</h1>
          <p>Teachers create and assign resources from their textbooks. Students practice and review what they missed.</p>
        </div>
      </section>
      <section className="signin-main" aria-labelledby="signin-heading">
        <div className="signin-content">
          <h2 id="signin-heading">Sign in</h2>
          <form className="signin-form" onSubmit={submit}>
            <div className="field"><label htmlFor="account-email">Email</label>
              <input id="account-email" type="email" value={email} required autoComplete="username"
                onChange={(event) => setEmail(event.target.value)} /></div>
            <div className="field"><label htmlFor="account-password">Password</label>
              <input id="account-password" type="password" value={password} required autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)} /></div>
            {error && <p className="message error" role="alert">{error}</p>}
            <button className="button primary signin-submit" disabled={busy}>
              {busy ? <LoaderCircle size={17} className="spin" aria-hidden /> : <LogIn size={17} aria-hidden />} Sign in
            </button>
          </form>
          {demo && <div className="signin-demo">
            <h3>Try the classroom demo</h3>
            <button type="button" disabled={busy} onClick={() => void signIn({ email: "teacher@lessonstudio.demo", password: "LessonDemo2026" })}>
              <span className="heading-icon"><Presentation size={19} aria-hidden /></span>
              <span><strong>Teacher demo</strong><small>Create a quiz and see class results</small></span>
              <ArrowUpRight size={17} aria-hidden />
            </button>
            <button type="button" disabled={busy} onClick={() => void signIn({ email: "student@lessonstudio.demo", password: "LessonDemo2026" })}>
              <span className="heading-icon muted"><UserRound size={19} aria-hidden /></span>
              <span><strong>Student demo</strong><small>Take an assigned quiz and review mistakes</small></span>
              <ArrowUpRight size={17} aria-hidden />
            </button>
          </div>}
        </div>
      </section>
    </main>
  );
}

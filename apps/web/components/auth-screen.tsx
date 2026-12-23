"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, CalendarCheck, Eye, EyeOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api, send, type Challenge, type Session } from "@/lib/api";
import { Brand } from "./chrome";
import { Button } from "./button";

type Mode = "password" | "login" | "register" | "reset";
type Fields = { email: string; password: string; name: string; code: string; remember: boolean };
const content = {
  password: ["Welcome back", "Sign in to manage your bookings.", "Sign in"],
  login: ["Sign in with a code", "Use a code sent to your email.", "Send code"],
  register: ["Create an account", "Keep your bookings together in one place.", "Send verification code"],
  reset: ["Reset your password", "Verify your email and choose a new password.", "Send reset code"],
};

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>("password");
  const [visible, setVisible] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const query = useQueryClient();
  const { register, handleSubmit, setError, clearErrors, formState: { errors, isSubmitting } } = useForm<Fields>();
  function choose(nextMode: Mode) { clearErrors(); setMode(nextMode); setChallenge(null); setMessage(""); }
  async function submit(values: Fields) {
    const parsed = z.email().safeParse(values.email);
    if (mode !== "password" && !parsed.success) {
      setError("email", { message: "Enter a valid email address." });
      return;
    }
    try {
      if (mode === "password") await send("/auth/login", { email: values.email, password: values.password, remember: values.remember });
      else if (!challenge) {
        setChallenge(await send<Challenge>("/auth/challenge", { email: values.email, purpose: mode }));
        return;
      } else {
        await send("/auth/verify", { email: values.email, password: values.password ?? "", name: values.name ?? "",
          code: values.code, challenge_id: challenge.challenge_id, purpose: mode });
        if (mode === "reset") { choose("password"); setMessage("Password updated. Sign in with your new password."); return; }
      }
      const session = await api<Session>("/auth/me");
      query.setQueryData(["session"], session);
      void query.invalidateQueries({ queryKey: ["identity"] });
      router.push(session.platform_access ? "/admin/dashboard" : session.tenants.length ? "/owner/dashboard" : "/customer/bookings");
    } catch (error) { setError("root", { message: error instanceof Error ? error.message : "Please try again." }); }
  }
  const [title, subtitle, action] = content[mode];
  return <div className="shell auth-shell">
    <section className="auth-visual"><Image src="/images/arena-hero.webp" alt="" fill sizes="55vw" priority />
      <div className="auth-visual-shade" /><div><Brand inverted /><h2>Your game.<br /><span>Your arena.</span></h2>
      <p>Find your favourite court, turf, or arena and get your next game on the calendar.</p></div>
    </section>
    <section className="auth-form" aria-labelledby="login-heading">
      <div className="auth-form-inner">
        <h1 id="login-heading">{title}</h1><p>{subtitle}</p>
        <form onSubmit={handleSubmit(submit)}>
          <label>{mode === "password" ? "Email address or demo username" : "Email address"}
            <input type={mode === "password" ? "text" : "email"} autoComplete={mode === "password" ? "username" : "email"}
              autoCapitalize="none" spellCheck={false} required readOnly={!!challenge}
              placeholder="you@example.com" {...register("email")} />
          </label>
          {errors.email && <p role="alert" className="form-error">{errors.email.message}</p>}
          {mode === "register" && <label>Full name<input required minLength={2} autoComplete="name" {...register("name")} /></label>}
          {(mode === "password" || mode === "reset" || mode === "register") && <label>
            {mode === "password" ? "Password" : "New password"}
            <span className="password-input"><input type={visible ? "text" : "password"} required minLength={mode === "password" ? 1 : 12}
              autoComplete={mode === "password" ? "current-password" : "new-password"} placeholder="Enter your password" {...register("password")} />
              <button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>
          </label>}
          {mode === "password" && <div className="auth-options"><label className="check-label"><input type="checkbox" {...register("remember")} /> Remember me</label>
            <button className="text-button" type="button" onClick={() => choose("reset")}>Forgot password?</button></div>}
          {challenge && <><label>Verification code<input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" {...register("code")} /></label>
            {challenge.development_code && <p className="notice">Development code <strong>{challenge.development_code}</strong></p>}</>}
          {errors.root && <p className="form-error" role="alert">{errors.root.message}</p>}
          {message && <p className="notice" role="status">{message}</p>}
          <Button disabled={isSubmitting}>{isSubmitting ? "Please wait…" : challenge ? "Verify code" : action}<ArrowRight size={17} /></Button>
        </form>
        <div className="auth-alternatives">
          <button className="text-button" onClick={() => choose(mode === "password" ? "login" : "password")}>
            {mode === "password" ? "Use an email code" : "Back to password sign-in"}</button>
          {mode !== "register" && <button className="text-button" onClick={() => choose("register")}>Create account</button>}
        </div>
        <div className="guest-action"><Button asChild variant="outline"><Link href="/explore"><CalendarCheck size={18} />Book a slot as a guest <ArrowUpRight size={16} /></Link></Button>
          <Link href="/owner/dashboard" className="text-button">Owner and staff portal <ArrowRight size={15} /></Link></div>
      </div>
    </section>
  </div>;
}

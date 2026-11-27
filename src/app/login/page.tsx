"use client";

import { Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { Button, Input } from "@/components/ui";
import { supabaseBrowser, supabaseEnabled } from "@/lib/supabase/client";
import { useSearchParams } from "next/navigation";

function LoginInner() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const next = useSearchParams().get("next") || "/";
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` : undefined;

  if (!supabaseEnabled)
    return (
      <p className="text-sm text-muted">
        Running in local dev mode: you&apos;re signed in automatically.{" "}
        <Link href="/" className="text-accent underline">
          Go to your projects
        </Link>
      </p>
    );

  const google = async () => {
    const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) toast.error(error.message);
  };
  const magic = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
    setBusy(false);
    if (error) toast.error(error.message);
    else setSent(true);
  };

  return sent ? (
    <div className="space-y-2 text-center">
      <Mail className="mx-auto text-accent" />
      <p className="text-sm">Check your inbox. We sent a sign-in link to <b>{email}</b>.</p>
    </div>
  ) : (
    <div className="space-y-4">
      <Button variant="outline" size="lg" className="w-full" onClick={google}>
        <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Continue with Google
      </Button>
      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-subtle">
        <div className="h-px flex-1 bg-line" /> or <div className="h-px flex-1 bg-line" />
      </div>
      <form onSubmit={magic} className="space-y-2">
        <Input type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />} Email me a sign-in link
        </Button>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-black text-white">#1</div>
          <div>
            <div className="font-semibold">Ranking Studio</div>
            <div className="text-xs text-muted">Sign in to make ranking videos</div>
          </div>
        </div>
        <Suspense>
          <LoginInner />
        </Suspense>
      </div>
    </div>
  );
}

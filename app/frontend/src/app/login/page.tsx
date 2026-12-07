"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api-client";
import { AuthLayout, Field } from "@/components/ui/AuthLayout";
import { Button } from "@/components/ui/Button";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.push("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Bejelentkezés sikertelen.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Üdv újra"
      subtitle="Jelentkezz be az otthoni médiaszerveredre."
      footer={
        <>
          Nincs még fiókod?{" "}
          <Link href="/register" className="font-medium text-accent hover:underline">
            Regisztráció
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field
          label="E-mail cím"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Jelszó"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={submitting} className="h-10 w-full justify-center">
          {submitting ? "Bejelentkezés…" : "Bejelentkezés"}
        </Button>
      </form>
    </AuthLayout>
  );
}

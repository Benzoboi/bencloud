"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api-client";
import { AuthLayout, Field } from "@/components/ui/AuthLayout";
import { Button } from "@/components/ui/Button";

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(email, username, password);
      router.push("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Regisztráció sikertelen.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Fiók létrehozása"
      subtitle="A fájljaid a saját gépeden maradnak."
      footer={
        <>
          Már van fiókod?{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Bejelentkezés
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
          label="Felhasználónév"
          type="text"
          autoComplete="username"
          required
          minLength={3}
          maxLength={32}
          hint="3–32 karakter: betű, szám, pont, kötőjel vagy aláhúzás."
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <Field
          label="Jelszó"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          hint="Legalább 8 karakter."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={submitting} className="h-10 w-full justify-center">
          {submitting ? "Regisztráció…" : "Regisztráció"}
        </Button>
      </form>
    </AuthLayout>
  );
}

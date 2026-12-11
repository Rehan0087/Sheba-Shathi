"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RolePicker } from "@/components/auth/role-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSignup } from "@/hooks/queries";
import { useT } from "@/lib/i18n/provider";
import type { Role } from "@/lib/types";

/** Bangla digits typed on a Bangla keyboard are still a valid number. */
function toAsciiDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
}

/** A Bangladeshi mobile number: 01[3-9] and eight more digits, with or without +88. */
function normalizeBdPhone(value: string): string | null {
  const digits = toAsciiDigits(value).replace(/[\s-]/g, "");
  const match = digits.match(/^(?:\+?88)?(01[3-9]\d{8})$/);
  return match ? match[1] : null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignupPage() {
  const t = useT();
  const router = useRouter();
  const signup = useSignup();

  const [role, setRole] = useState<Role>("patient");
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({});

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{t.auth.signupTitle}</h1>
        <p className="text-sm text-muted-foreground">{t.auth.signupSubtitle}</p>
      </div>

      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const phone = normalizeBdPhone(form.phone);
          const next: typeof errors = {};
          if (!form.name.trim()) next.name = t.errors.required;
          if (!phone) next.phone = t.errors.invalidPhone;
          if (!EMAIL_PATTERN.test(form.email.trim())) next.email = t.errors.invalidEmail;
          if (form.password.length < 8) next.password = t.errors.passwordShort;
          setErrors(next);
          if (Object.keys(next).length > 0) return;
          signup.mutate(
            { ...form, name: form.name.trim(), email: form.email.trim(), phone: phone!, role },
            { onSuccess: () => router.replace(role === "patient" ? "/profile" : "/dashboard") },
          );
        }}
      >
        <div className="space-y-1.5">
          <Label>{t.auth.iAmA}</Label>
          <RolePicker value={role} onChange={setRole} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="name">{t.auth.name}</Label>
          <Input id="name" autoComplete="name" value={form.name} onChange={set("name")} aria-invalid={Boolean(errors.name)} required />
          {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="phone">{t.auth.phone}</Label>
          <Input
            id="phone"
            inputMode="tel"
            autoComplete="tel"
            placeholder={t.auth.identifierPlaceholder}
            value={form.phone}
            onChange={set("phone")}
            aria-invalid={Boolean(errors.phone)}
            required
          />
          {errors.phone && <p className="text-xs text-destructive">{errors.phone}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email">{t.auth.email}</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={set("email")}
            aria-invalid={Boolean(errors.email)}
            required
          />
          {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">{t.auth.password}</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={form.password}
            onChange={set("password")}
            required
          />
          <p className={`text-xs ${errors.password ? "text-destructive" : "text-muted-foreground"}`}>{t.errors.passwordShort}</p>
        </div>

        {signup.isError && (
          <p role="alert" className="text-sm text-destructive">
            {signup.error instanceof Error ? signup.error.message : t.errors.generic}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={signup.isPending}>
          {signup.isPending ? t.auth.creatingAccount : t.auth.createAccount}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        {t.auth.haveAccount}{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t.auth.signInLink}
        </Link>
      </p>
    </div>
  );
}

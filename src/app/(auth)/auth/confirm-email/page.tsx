'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CheckCircle, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={null}>
      <ConfirmEmailPageInner />
    </Suspense>
  );
}

function ConfirmEmailPageInner() {
  const token = useSearchParams().get('token');
  const t = useTranslations('ConfirmEmailPage');
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [complete, setComplete] = useState(false);
  const [saving, setSaving] = useState(false);

  const confirm = async () => {
    if (!token) {
      setError(t('invalidLink'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/email-change/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const result = (await response.json()) as {
        error?: string;
        emailUpdated?: boolean;
      };
      if (!response.ok) {
        setError(
          response.status === 400
            ? t('invalidLink')
            : result.error || t('requestFailed')
        );
        return;
      }
      setConfirmed(true);
      setComplete(Boolean(result.emailUpdated));
    } catch {
      setError(t('requestFailed'));
    } finally {
      setSaving(false);
    }
  };

  const finished = confirmed || !token;
  return (
    <div className="bg-background flex min-h-screen items-center justify-center px-4">
      <Card className="border-border bg-card w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="bg-primary/10 mb-2 flex h-12 w-12 items-center justify-center rounded-xl">
            {finished ? (
              <CheckCircle className="text-primary h-6 w-6" />
            ) : (
              <MailCheck className="text-primary h-6 w-6" />
            )}
          </div>
          <CardTitle className="text-foreground text-xl">
            {confirmed
              ? complete
                ? t('successTitle')
                : t('partialTitle')
              : t('title')}
          </CardTitle>
          <CardDescription className="text-muted-foreground">
            {confirmed
              ? complete
                ? t('successDescription')
                : t('partialDescription')
              : !token
                ? t('invalidLink')
                : t('description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400"
            >
              {error}
            </p>
          )}
          {confirmed || !token ? (
            <Link href="/login">
              <Button variant="outline" className="w-full">
                {t('backToSignIn')}
              </Button>
            </Link>
          ) : (
            <Button className="w-full" onClick={confirm} disabled={saving}>
              {saving ? t('confirming') : t('confirm')}
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

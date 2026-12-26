import { FileSearch, FlaskConical, Radar, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { ProtectedProfile } from '../../shared/types';
import { LocalOnlyBadge, PrivateInfoFields, ProfileFields } from '../components/profile/ProfileFields';
import { useProfileForm } from '../components/profile/useProfileForm';
import { ExportButtons, ReportPreviewModal } from '../components/ReportExport';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, LoadState } from '../components/ui/Card';
import { TimeAgo } from '../components/ui/TimeAgo';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { api } from '../lib/api';

function ProfileForm({ profile }: { profile: ProtectedProfile }) {
  const { startScan } = useApp();
  const form = useProfileForm(profile);
  const { hasChanges, busy } = form;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void form.save();
  };
  const saveAndScan = async () => {
    if (await form.save()) startScan();
  };

  return (
    <form ref={form.formRef} onSubmit={submit} className="space-y-4">
      <Card>
        <CardHeader
          title="Protected profile"
          subtitle="What scans look for and what opt-out letters are filled in with. One name, phone, email or address is enough."
        />
        {profile.isDemo && (
          <p className="mb-5 flex items-start gap-2 rounded-lg bg-accent/10 px-3 py-2 text-xs leading-relaxed text-muted ring-1 ring-accent/25 ring-inset">
            <FlaskConical className="mt-px size-3.5 shrink-0 text-accent-soft" aria-hidden />
            This is the sample profile. To enter your own details, start fresh with the button above: saving them here
            would keep the sample’s aliases, breaches and removals.
          </p>
        )}
        <ProfileFields form={form} />
      </Card>
      <Card>
        <CardHeader
          title="Private / sensitive info"
          subtitle="For brokers that insist on it. Never needed for a scan."
          action={<LocalOnlyBadge />}
        />
        <PrivateInfoFields form={form} />
      </Card>
      <footer className="sticky bottom-0 z-10 flex items-center gap-2 rounded-xl border border-line-strong bg-card px-5 py-3.5 shadow-[0_-12px_24px_-8px_var(--color-app)]">
        <p className="min-w-0 flex-1 truncate text-xs text-faint" role="status">
          {hasChanges ? (
            <span className="text-warn">Unsaved changes</span>
          ) : (
            <>
              Last saved <TimeAgo iso={profile.updatedAt} />
            </>
          )}
        </p>
        <Button variant="ghost" icon={RotateCcw} disabled={!hasChanges || busy} onClick={form.reset}>
          Reset
        </Button>
        <Button type="submit" icon={Save} disabled={!hasChanges} busy={busy}>
          Save Profile
        </Button>
        <Button variant="primary" icon={Radar} disabled={busy} onClick={() => void saveAndScan()}>
          Save & Run Exposure Scan
        </Button>
      </footer>
    </form>
  );
}

function ReportCard() {
  const [isPreviewing, setIsPreviewing] = useState(false);
  return (
    <Card>
      <CardHeader title="Compliance & removal report" subtitle="Your score, removals, breaches and aliases in one file" />
      <p className="flex gap-2.5 rounded-lg bg-white/3 p-3 text-xs leading-relaxed text-muted ring-1 ring-line ring-inset">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent-soft" aria-hidden />
        <span>
          Removal statuses are tracked by this app, and some may come from simulated broker responses. They are not
          confirmations from the listed companies.
          The report includes your profile with SSN and driver’s license digits redacted, and never a password.
        </span>
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <ExportButtons />
        <Button variant="ghost" icon={FileSearch} onClick={() => setIsPreviewing(true)}>
          Preview Report JSON
        </Button>
      </div>
      <ReportPreviewModal open={isPreviewing} onClose={() => setIsPreviewing(false)} />
    </Card>
  );
}

export function ProfileView() {
  const { data: profile, error, retry } = useLiveQuery(() => api.getProfile());
  if (!profile) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }
  return (
    <View>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <ProfileForm profile={profile} />
        <ReportCard />
      </div>
    </View>
  );
}

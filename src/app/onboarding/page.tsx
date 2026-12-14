import {OnboardingForm} from './onboarding-form';

export default function OnboardingPage() {
  return (
    <main className="mx-auto max-w-sm space-y-6 p-6 pt-24">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Buat organisasi</h1>
        <p className="text-sm text-muted-foreground">Kamu akan menjadi owner organisasi ini.</p>
      </div>
      <OnboardingForm />
    </main>
  );
}

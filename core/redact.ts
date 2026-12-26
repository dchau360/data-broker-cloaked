import type { ProtectedProfile } from '../shared/types';

const REDACTED = '••••';

/** Hides the SSN and driver's license digits, still showing whether they are set. */
export function redactProfile(profile: ProtectedProfile): ProtectedProfile {
  return {
    ...profile,
    ssnLast4: profile.ssnLast4 && REDACTED,
    driversLicenseLast4: profile.driversLicenseLast4 && REDACTED,
  };
}

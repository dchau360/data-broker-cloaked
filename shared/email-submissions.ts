/** Which of the user's email addresses were submitted to a broker. Addresses are compared without regard to case. */
import type { EmailSubmission } from './types';

/** The form in which submissions are stored. */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** The addresses of a profile that can be submitted, each one once. */
export const submittableEmails = (emails: readonly string[]): string[] => {
  const keys = emails.map(normalizeEmail);
  return emails.map((email) => email.trim()).filter((email, index) => email && keys.indexOf(keys[index]!) === index);
};

export const findSubmission = (submissions: readonly EmailSubmission[], email: string): EmailSubmission | undefined =>
  submissions.find((submission) => submission.email === normalizeEmail(email));

/** The first address that was not submitted yet. */
export const nextUnsubmittedEmail = (emails: readonly string[], submissions: readonly EmailSubmission[]): string | undefined =>
  emails.find((email) => !findSubmission(submissions, email));

export interface SubmissionProgress {
  emails: string[];
  /** How many of `emails` were submitted. */
  submittedCount: number;
  isComplete: boolean;
  /** Submitted addresses that are not in the profile, such as an alias or an address that was removed from it. */
  others: EmailSubmission[];
}

export function submissionProgress(profileEmails: readonly string[], submissions: readonly EmailSubmission[]): SubmissionProgress {
  const emails = submittableEmails(profileEmails);
  const known = new Set(emails.map(normalizeEmail));
  const submittedCount = emails.filter((email) => findSubmission(submissions, email)).length;
  return {
    emails,
    submittedCount,
    isComplete: emails.length > 0 && submittedCount === emails.length,
    others: submissions.filter(({ email }) => !known.has(email)),
  };
}

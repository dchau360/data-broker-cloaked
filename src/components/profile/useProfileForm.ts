import { type InputHTMLAttributes, type RefObject, useRef, useState } from 'react';
import type { ProtectedProfile } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { useDraft } from '../../lib/hooks';
import { ADDRESS_INPUT, EMAIL_INPUT, PHONE_INPUT, checkEmail, checkPhone } from '../../lib/identifiers';

export type EditableProfile = Omit<ProtectedProfile, 'id' | 'updatedAt' | 'isConfigured' | 'isDemo'>;
export type ListKey = 'formerNames' | 'addresses' | 'phones' | 'emails' | 'relatives' | 'employers';

export interface ListConfig {
  title: string;
  noun: string;
  hint?: string;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
  /** Says what is wrong with a new item. */
  check?(text: string): string | undefined;
}

export const LISTS: Record<ListKey, ListConfig> = {
  formerNames: {
    title: 'Former names and aliases',
    noun: 'former name',
    inputProps: { placeholder: 'Maiden name or nickname' },
  },
  addresses: {
    title: 'Current and previous addresses',
    noun: 'address',
    hint: 'The first one is your current address.',
    inputProps: ADDRESS_INPUT,
  },
  phones: { title: 'Phone numbers', noun: 'phone number', inputProps: PHONE_INPUT, check: checkPhone },
  emails: { title: 'Email addresses', noun: 'email address', inputProps: EMAIL_INPUT, check: checkEmail },
  relatives: {
    title: 'Known relatives',
    noun: 'relative',
    hint: 'People-search sites often list you on their profiles too.',
    inputProps: { placeholder: 'Dana Mercer (spouse)' },
  },
  employers: {
    title: 'Current and past employers',
    noun: 'employer',
    hint: 'Sales databases list you by where you work.',
    inputProps: { placeholder: 'Company name' },
  },
};
const LIST_KEYS = Object.keys(LISTS) as ListKey[];

/** Cleared optional fields become empty strings, which is also how they are saved. */
const editable = ({
  id: _id,
  updatedAt: _updatedAt,
  isConfigured: _isConfigured,
  isDemo: _isDemo,
  ...profile
}: ProtectedProfile): EditableProfile => ({
  ...profile,
  ssnLast4: profile.ssnLast4 ?? '',
  driversLicenseState: profile.driversLicenseState ?? '',
  driversLicenseLast4: profile.driversLicenseLast4 ?? '',
});

export interface ProfileForm {
  formRef: RefObject<HTMLFormElement | null>;
  values: EditableProfile;
  edit(update: Partial<EditableProfile>): void;
  hasChanges: boolean;
  busy: boolean;
  reset(): void;
  /** Resolves to false after reporting why the profile was not saved. */
  save(): Promise<boolean>;

  /** Text typed into the "add" inputs but not added yet. Saving includes it. */
  texts: Partial<Record<ListKey, string>>;
  setText(key: ListKey, text: string): void;
  errors: Partial<Record<ListKey, string>>;
  add(key: ListKey): void;
}

/** Draft of the profile, used by the setup screen and the Protected Profile view. */
export function useProfileForm(profile: ProtectedProfile): ProfileForm {
  const { isBusy, runAction, pushToast } = useApp();
  const { values, changes, isDirty, edit, reset, commit } = useDraft(editable(profile));
  const [texts, setTexts] = useState<ProfileForm['texts']>({});
  const [errors, setErrors] = useState<ProfileForm['errors']>({});
  const formRef = useRef<HTMLFormElement>(null);
  const hasChanges = isDirty || LIST_KEYS.some((key) => texts[key]?.trim());

  /** The list with the typed text added, or undefined after reporting why it cannot be. */
  const withTypedText = (key: ListKey): string[] | undefined => {
    const text = texts[key]?.trim();
    if (!text) return values[key];
    const isDuplicate = values[key].some((item) => item.toLowerCase() === text.toLowerCase());
    const error = isDuplicate ? 'This is already on the list.' : LISTS[key].check?.(text);
    setErrors((current) => ({ ...current, [key]: error }));
    return error ? undefined : [...values[key], text];
  };

  const refuse = (description: string) => {
    pushToast({ tone: 'error', title: 'Profile not saved', description });
    return false;
  };

  const save = async (): Promise<boolean> => {
    if (!formRef.current?.reportValidity()) return false;
    const added: Partial<EditableProfile> = {};
    let isValid = true;
    for (const key of LIST_KEYS) {
      if (!texts[key]?.trim()) continue;
      const items = withTypedText(key);
      if (items) added[key] = items;
      else isValid = false;
    }
    if (!isValid) return refuse('Correct the highlighted entries first.');
    const next = { ...values, ...added };
    if (!next.fullName.trim() && !next.emails.length && !next.phones.length && !next.addresses.length) {
      return refuse('Enter at least one name, phone number, email address or postal address.');
    }
    if (!hasChanges) return true;

    edit(added);
    setTexts({});
    const saved = await runAction('profile', () => api.updateProfile({ ...changes, ...added }));
    if (!saved) return false;
    commit(editable(saved));
    pushToast({ tone: 'success', title: 'Protected profile saved' });
    return true;
  };

  return {
    formRef,
    values,
    edit,
    hasChanges,
    busy: isBusy('profile'),
    reset: () => {
      reset();
      setTexts({});
      setErrors({});
    },
    save,
    texts,
    setText: (key, text) => {
      setTexts((current) => ({ ...current, [key]: text }));
      setErrors((current) => ({ ...current, [key]: undefined }));
    },
    errors,
    add: (key) => {
      const items = withTypedText(key);
      if (!items) return;
      edit({ [key]: items });
      setTexts((current) => ({ ...current, [key]: '' }));
    },
  };
}

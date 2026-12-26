import { AtSign, type LucideIcon, MapPin, Phone, UserRound } from 'lucide-react';
import type { InputHTMLAttributes } from 'react';
import type { LookupKind } from '../../shared/types';

/** Each check says what is wrong with a value, or returns undefined. The service has the final say. */
export const checkPhone = (text: string): string | undefined =>
  /^[+\d\s().-]+$/.test(text) && text.replace(/\D/g, '').length >= 7
    ? undefined
    : 'Enter a valid phone number, with at least 7 digits.';

export const checkEmail = (text: string): string | undefined =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? undefined : 'Enter a valid email address.';

export const PHONE_INPUT: InputHTMLAttributes<HTMLInputElement> = {
  type: 'tel',
  maxLength: 32,
  placeholder: '+1 (415) 555-0100',
};
export const EMAIL_INPUT: InputHTMLAttributes<HTMLInputElement> = { type: 'email', placeholder: 'you@example.com' };
export const ADDRESS_INPUT: InputHTMLAttributes<HTMLInputElement> = { placeholder: '12 Main St, Oakland, CA 94607' };

export interface LookupKindInfo {
  label: string;
  /** Within a sentence. */
  noun: string;
  icon: LucideIcon;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
  check?(text: string): string | undefined;
}

export const LOOKUP_INFO: Record<LookupKind, LookupKindInfo> = {
  phone: { label: 'Phone Number', noun: 'phone number', icon: Phone, inputProps: PHONE_INPUT, check: checkPhone },
  email: { label: 'Email Address', noun: 'email address', icon: AtSign, inputProps: EMAIL_INPUT, check: checkEmail },
  name: { label: 'Full Name', noun: 'full name', icon: UserRound, inputProps: { placeholder: 'First and last name' } },
  address: { label: 'Street Address', noun: 'address', icon: MapPin, inputProps: ADDRESS_INPUT },
};

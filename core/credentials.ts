import { randomInt } from 'node:crypto';
import type { AliasCredentials } from '../shared/types';
import { slugify } from './util';

const ADJECTIVES = ['quiet', 'amber', 'silver', 'hidden', 'lunar', 'misty', 'rapid', 'velvet', 'copper', 'arctic', 'gentle', 'cobalt'];
const NOUNS = ['falcon', 'harbor', 'cedar', 'comet', 'otter', 'canyon', 'ember', 'willow', 'raven', 'summit', 'heron', 'lantern'];
const AREA_CODES = ['212', '303', '312', '404', '415', '503', '512', '602', '617', '702', '720', '737', '813', '919', '971'];

// Look-alike characters (0/O, 1/l/I) are left out.
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+?';
const PASSWORD_LENGTH = 20;

const pick = <T>(items: ArrayLike<T>): T => items[randomInt(items.length)]!;

export function generatePassword(): string {
  const classes = [LOWER, UPPER, DIGITS, SYMBOLS];
  const all = classes.join('');
  const chars = classes.map((c) => pick(c));
  while (chars.length < PASSWORD_LENGTH) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

export function generateCredentials(label = ''): AliasCredentials {
  const suffix = Array.from({ length: 5 }, () => pick(LOWER + DIGITS)).join('');
  const prefix = slugify(label).slice(0, 24).replace(/-$/, '') || `${pick(ADJECTIVES)}-${pick(NOUNS)}`;
  return {
    email: `${prefix}.${suffix}@cloaked.id`,
    // 555-0100 to 555-0199 is reserved for fictional use, so no real subscriber is ever shown.
    phone: `+1 (${pick(AREA_CODES)}) 555-01${String(randomInt(100)).padStart(2, '0')}`,
    username: `${pick(ADJECTIVES)}_${pick(NOUNS)}_${randomInt(1000, 10000)}`,
    password: generatePassword(),
  };
}

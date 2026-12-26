/** Fills basic profile details into the visible form of the broker's page. Submitting it is left to the user. */
import { setTimeout as wait } from 'node:timers/promises';
import type { WebContents } from 'electron';
import {
  type AutofillOptions,
  type AutofillResult,
  type FieldFill,
  type FieldOption,
  type FormField,
  fillBasicInfo,
  findOption,
} from '../core/autofill';
import type { ProtectedProfile } from '../shared/types';

/** An isolated world shares the page's elements but not its scripts, so the page cannot tamper with ours. */
const WORLD_ID = 1001;

/** For a list that the page draws itself to open. */
const COMBOBOX_OPEN_MS = 200;

/** Helpers for the scripts below, which each run on their own. */
const HELPERS = `
  const isVisible = (el) => {
    const { width, height, right, bottom } = el.getBoundingClientRect();
    return width > 4 && height > 4 && right + scrollX > 0 && bottom + scrollY > 0 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  /** A list that is not a \`select\`. A submit button is never one, whatever it says. */
  const isCustomList = (el) => el.getAttribute('role') === 'combobox' && !el.matches('select, textarea, a[href], a[href] *') &&
    !(el.tagName === 'BUTTON' && el.type !== 'button');
  const isPlaceholder = (text) => !/[\\p{L}\\p{N}]/u.test(text) || /^\\W*(?:please\\s+)?(?:select|choose|pick)\\b/i.test(text.trim());
  const isEmpty = (el) => {
    if (isCustomList(el) && el.tagName !== 'INPUT') return isPlaceholder(el.textContent);
    // react-select shows the choice next to a text field that stays empty.
    if (isCustomList(el) && el.parentElement?.dataset.value !== undefined &&
      !isPlaceholder(el.parentElement.parentElement.textContent)) return false;
    if (el.tagName !== 'SELECT') return !el.value.trim();
    const option = el.selectedOptions[0];
    return !option || !el.value.trim() || isPlaceholder(option.text);
  };
  const highlight = (el) => {
    el.style.setProperty('box-shadow', '0 0 0 2px #7c5cff', 'important');
    setTimeout(() => el.style.removeProperty('box-shadow'), 2500);
  };
  /** Lists react to different steps of a click, so they get all of them. */
  const press = (el) => {
    const init = { bubbles: true, cancelable: true, composed: true, button: 0 };
    const pointer = { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', pointer));
    el.dispatchEvent(new MouseEvent('mouseup', init));
    el.dispatchEvent(new MouseEvent('click', init));
  };
  /** The options of the list that belongs to the element. Links and buttons that submit are not options. */
  const optionsOf = (el) => {
    const id = el.getAttribute('aria-controls') ?? el.getAttribute('aria-owns');
    const lists = id ? [document.getElementById(id)] : [...document.querySelectorAll('[role="listbox"]')].filter(isVisible);
    if (lists.length !== 1 || !lists[0]) return [];
    return [...lists[0].querySelectorAll('[role="option"]')].filter((option) =>
      isVisible(option) && option.getAttribute('aria-disabled') !== 'true' && !option.closest('a[href]') &&
      !(option.tagName === 'BUTTON' && option.type !== 'button') && !option.querySelector('a, button, input'));
  };`;

const script = (body: string): string => `(() => {${HELPERS}\n${body}\n})()`;

/**
 * Finds the fields a user could fill in, and remembers them in the isolated world for the second step. What is in a
 * field already stays in the page: only whether it is an email address is told.
 */
const readScript = (includeFilled: boolean): string => script(`
  const isUsable = (el) => !el.disabled && !el.readOnly && el.getAttribute('aria-disabled') !== 'true' &&
    !el.closest('[aria-hidden="true"]') && isVisible(el) && (${includeFilled} || isEmpty(el));
  const labelledBy = (el) => (el.getAttribute('aria-labelledby') ?? '').split(/\\s+/)
    .map((id) => id && document.getElementById(id)?.textContent || '').join(' ');
  const fields = [...document.querySelectorAll('input, textarea, select, [role="combobox"]')]
    .filter((el) => (el.matches('input, textarea, select') || isCustomList(el)) && isUsable(el));
  globalThis.guidedFields = fields;
  return fields.map((el) => ({
    tag: isCustomList(el) ? 'combobox' : el.tagName.toLowerCase(),
    type: el.tagName === 'INPUT' ? el.type : '',
    autocomplete: el.getAttribute('autocomplete') ?? '',
    hints: [
      el.getAttribute('name'), el.id, el.placeholder, el.getAttribute('aria-label'), labelledBy(el),
      ...[...(el.labels ?? [])].map((label) => {
        // A label around a list would otherwise include the text of every option.
        const copy = label.cloneNode(true);
        copy.querySelectorAll('select, [role="combobox"], [role="listbox"]').forEach((list) => list.remove());
        return copy.textContent;
      }),
    ].filter(Boolean).map((hint) => String(hint).trim().slice(0, 120)),
    maxLength: el.maxLength ?? -1,
    options: el.tagName === 'SELECT'
      ? [...el.options].filter((option) => !option.disabled).slice(0, 500)
        .map((option) => ({ value: option.value.slice(0, 120), text: option.text.trim().slice(0, 120) }))
      : undefined,
    filled: isEmpty(el) ? undefined : /^\\s*[^\\s@]+@[^\\s@]+\\s*$/.test(el.value ?? '') ? 'email' : 'other',
  }));`);

/** Sets the values as typing would, which is what React and Vue listen for. Returns the positions it filled. */
const fillScript = (fills: FieldFill[]): string =>
  script(`
  const fields = globalThis.guidedFields ?? [];
  return ${JSON.stringify(fills)}.filter(({ index, value, replaces }) => {
    const el = fields[index];
    if (!el?.isConnected || !(replaces || isEmpty(el))) return false;
    if (el.tagName === 'SELECT' && ![...el.options].some((option) => option.value === value && !option.disabled)) return false;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    highlight(el);
    return true;
  }).map(({ index }) => index);`);

/** Opens the list, or narrows it down by typing into a text field. */
const openListScript = (index: number, text?: string): string =>
  script(`
  const el = globalThis.guidedFields?.[${index}];
  const text = ${JSON.stringify(text ?? null)};
  if (!el?.isConnected || !isCustomList(el) || !isEmpty(el) || (text && el.tagName !== 'INPUT')) return false;
  if (text) {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  } else if (el.getAttribute('aria-expanded') !== 'true') {
    el.focus();
    press(el);
  }
  return true;`);

const readListScript = (index: number): string =>
  script(`
  const options = optionsOf(globalThis.guidedFields[${index}]).slice(0, 500);
  globalThis.guidedOptions = options;
  return options.map((option) => ({
    value: (option.dataset.value ?? '').slice(0, 120),
    text: option.textContent.trim().slice(0, 120),
  }));`);

/** Chooses an option, or closes the list again when there is none to choose. */
const chooseScript = (index: number, option: number): string =>
  script(`
  const el = globalThis.guidedFields[${index}];
  const option = globalThis.guidedOptions?.[${option}];
  delete globalThis.guidedOptions;
  if (option?.isConnected) {
    press(option);
    highlight(el);
    return true;
  }
  if (el.tagName === 'INPUT' && el.value) {
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  }
  const init = { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true };
  (document.activeElement ?? el).dispatchEvent(new KeyboardEvent('keydown', init));
  if (el.getAttribute('aria-expanded') === 'true') el.dispatchEvent(new KeyboardEvent('keydown', init));
  return false;`);

export async function autofillBasicInfo(
  page: Pick<WebContents, 'executeJavaScriptInIsolatedWorld' | 'getURL'>,
  profile: ProtectedProfile,
  options: AutofillOptions = {},
): Promise<AutofillResult> {
  const { origin } = new URL(page.getURL());
  const run = async <T>(code: string): Promise<T> => {
    // Filling in takes a moment, in which the page may have moved on to another site.
    if (new URL(page.getURL()).origin !== origin) throw new Error('The page changed while it was being filled in');
    return (await page.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }])) as T;
  };

  const fillList = async ({ index, value, spellings = [] }: FieldFill): Promise<boolean> => {
    // Some lists have nothing to offer until something is typed.
    for (const text of [undefined, value]) {
      if (!(await run<boolean>(openListScript(index, text)))) break;
      await wait(COMBOBOX_OPEN_MS);
      const options = await run<FieldOption[]>(readListScript(index));
      const option = findOption(options, spellings);
      if (option) return run<boolean>(chooseScript(index, options.indexOf(option)));
    }
    return run<boolean>(chooseScript(index, -1));
  };

  return fillBasicInfo(
    {
      read: (includeFilled = false) => run<FormField[]>(readScript(includeFilled)),
      async fill(fills) {
        const filled = await run<number[]>(fillScript(fills.filter(({ spellings }) => !spellings)));
        for (const fill of fills) if (fill.spellings && (await fillList(fill))) filled.push(fill.index);
        return filled;
      },
      wait: (ms) => wait(ms),
    },
    profile,
    options,
  );
}

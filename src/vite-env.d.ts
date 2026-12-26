/// <reference types="vite/client" />
import type { GuidedApi } from '../shared/guided';
import type { CloakedApi } from '../shared/types';

declare global {
  interface Window {
    cloaked: CloakedApi;
    /** Only in the toolbar of the guided browser, which in turn has no `cloaked`. */
    guided: GuidedApi;
  }
}

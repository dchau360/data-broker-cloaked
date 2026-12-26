/** The open-source broker registry that `syncBrokerRegistry` imports. */
export const REGISTRY_REPO = 'markramm/data-broker-registry';
export const REGISTRY_REPO_URL = `https://github.com/${REGISTRY_REPO}`;
export const REGISTRY_RAW_URL = `https://raw.githubusercontent.com/${REGISTRY_REPO}/main/data/brokers.json`;
/** Version, counts and content hash of the file above, which has to match it. */
export const REGISTRY_MANIFEST_URL = `https://raw.githubusercontent.com/${REGISTRY_REPO}/main/data/manifest.json`;
/** Covers the data. Attribution is required, and commercial redistribution of the data is not allowed. */
export const REGISTRY_LICENSE = 'CC BY-NC-SA 4.0';
/** Brokers in the bundled copy, core/data/github-registry.json. The copy on GitHub grows over time. */
export const REGISTRY_SNAPSHOT_COUNT = 596;

/**
 * California's free Delete Request and Opt-out Platform: one request to every data broker registered with the state.
 * Unrelated to `data/brokers-drop.json` in the registry, which lists brokers that were dropped from it.
 */
export const CA_DROP_URL = 'https://privacy.ca.gov/';

import { registryContentHash } from '../../core/registry-sync';
import { REGISTRY_MANIFEST_URL } from '../../shared/registry';

/** Answers like GitHub: the registry with these entries, or its manifest, with matching content hashes. */
export const serveRegistry =
  (...brokers: unknown[]) =>
  (url: string): Response => {
    const meta = {
      dataset_version: '9.9.9',
      content_hash: registryContentHash(brokers),
      authored_count: brokers.length,
      backlog_count: 2,
      unverified_count: 1,
    };
    return Response.json(url === REGISTRY_MANIFEST_URL ? meta : { _meta: meta, brokers });
  };

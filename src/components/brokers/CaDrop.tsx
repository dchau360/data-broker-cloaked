import { Landmark } from 'lucide-react';
import { CA_DROP_URL } from '../../../shared/registry';
import { useActions } from '../../context/useActions';
import { Badge } from '../ui/Badges';

const STYLE = 'bg-accent/12 text-accent-soft ring-accent/30';
const HINT = 'The kind of company that California’s Delete Act covers. California residents can reach it with one state request.';

/** For table rows. */
export const CaDropBadge = () => (
  <span className="inline-flex shrink-0" title={HINT}>
    <Badge className={STYLE}>CA DROP</Badge>
  </span>
);

/** Opens the state's own site. */
export function CaDropPill() {
  const { openUrl } = useActions();
  return (
    <button
      type="button"
      title={`${HINT}\nOpens ${CA_DROP_URL}`}
      onClick={() => void openUrl(CA_DROP_URL)}
      className="inline-flex rounded-full hover:brightness-125"
    >
      <Badge className={STYLE}>
        <Landmark className="size-3" aria-hidden />
        CA DROP Eligible ↗
      </Badge>
    </button>
  );
}

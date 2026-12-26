import { FileCode, FileJson } from 'lucide-react';
import { useApp, useLiveQuery } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Button } from './ui/Button';
import { LoadState } from './ui/Card';
import { CopyButton } from './ui/CopyButton';
import { Modal } from './ui/Modal';

/** Two buttons without a wrapper, so that the parent decides how they are laid out. */
export function ExportButtons() {
  const { isBusy } = useApp();
  const { exportReport } = useActions();
  const busy = isBusy(BUSY.export);
  return (
    <>
      <Button icon={FileJson} disabled={busy} onClick={() => void exportReport('json')}>
        Export JSON Report
      </Button>
      <Button icon={FileCode} disabled={busy} onClick={() => void exportReport('html')}>
        Export HTML Report
      </Button>
    </>
  );
}

function ReportPreview() {
  const { data: report, error, retry } = useLiveQuery(() => api.exportReport('json'));
  if (!report) {
    return (
      <div className="p-5">
        <LoadState error={error} onRetry={retry} />
      </div>
    );
  }
  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5">
        <p className="truncate text-xs text-faint tabular-nums">
          {report.filename} · Generated {formatDateTime(report.generatedAt)}
        </p>
        <CopyButton text={report.content} label="Copy JSON" />
      </div>
      <pre
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto px-5 py-4 font-mono text-[11px] leading-relaxed text-muted select-text"
      >
        {report.content}
      </pre>
    </>
  );
}

export function ReportPreviewModal({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Report preview"
      description="Contains your full protected profile, but no passwords."
      className="max-w-3xl"
    >
      <ReportPreview />
    </Modal>
  );
}

import { Download, X } from 'lucide-preact';
import type { UpdateStatusInfo } from '../../../shared/types.js';

interface UpdateBannerProps {
  status: UpdateStatusInfo;
  onInstall: () => void;
  onSkip: (version: string) => void;
  onRemindTomorrow: () => void;
}

export function UpdateBanner({ status, onInstall, onSkip, onRemindTomorrow }: UpdateBannerProps) {
  if (status.state !== 'available' && status.state !== 'downloading' && status.state !== 'ready') {
    return null;
  }
  const version = status.version ?? '';
  return (
    <div class="update-banner" role="status">
      <Download size={16} aria-hidden="true" />
      <span>
        {status.state === 'ready'
          ? `Version ${version} is downloaded and ready to install.`
          : status.state === 'downloading'
            ? `Downloading version ${version}${status.percent !== null ? ` (${status.percent}%)` : ''}…`
            : `Version ${version} is available.`}
      </span>
      {status.state === 'ready' ? (
        <button type="button" class="btn btn-sm btn-accent" onClick={onInstall}>
          Install and restart
        </button>
      ) : null}
      <button type="button" class="btn btn-sm btn-ghost" onClick={onRemindTomorrow}>
        Remind me tomorrow
      </button>
      {version !== '' ? (
        <button type="button" class="btn btn-sm btn-ghost" onClick={() => onSkip(version)}>
          Skip this version
        </button>
      ) : null}
      <button
        type="button"
        class="btn btn-icon btn-ghost"
        aria-label="Dismiss update banner"
        onClick={onRemindTomorrow}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

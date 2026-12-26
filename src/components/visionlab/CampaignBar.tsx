import { FolderPlus, Layers, Presentation, Trash2 } from 'lucide-react';
import type { CampaignItem } from './types';

interface CampaignBarProps {
  campaignName: string;
  onChangeCampaignName: (name: string) => void;
  campaignItems: CampaignItem[];
  onRemoveItem: (id: string) => void;
  onNewCampaign: () => void;
  onExportCampaignPptx: () => void;
  isExportingCampaign: boolean;
}

export default function CampaignBar({
  campaignName,
  onChangeCampaignName,
  campaignItems,
  onRemoveItem,
  onNewCampaign,
  onExportCampaignPptx,
  isExportingCampaign,
}: CampaignBarProps) {
  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
            <Layers className="h-4 w-4" />
          </div>
          <div className="flex-1 max-w-sm">
            <input
              type="text"
              value={campaignName}
              onChange={(e) => onChangeCampaignName(e.target.value)}
              placeholder="Enter Campaign Name (e.g. Q4 Metro Launch)"
              className="w-full rounded-lg border border-zinc-700/80 bg-zinc-950/90 px-3 py-1.5 text-xs font-semibold text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onNewCampaign}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-sky-500/50 hover:text-sky-300 transition-colors"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Campaign
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1 font-mono text-[11px] text-zinc-300">
            {campaignItems.length} {campaignItems.length === 1 ? 'Analysis' : 'Analyses'} Saved
          </span>
          <button
            type="button"
            disabled={campaignItems.length === 0 || isExportingCampaign}
            onClick={onExportCampaignPptx}
            className="flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-1.5 text-xs font-bold text-zinc-950 shadow-lg shadow-sky-500/20 hover:bg-sky-400 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Presentation className="h-3.5 w-3.5" />
            {isExportingCampaign ? 'Building Deck…' : `Export Campaign PPT (${campaignItems.length})`}
          </button>
        </div>
      </div>

      {campaignItems.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto pt-1 pb-1">
          {campaignItems.map((item, idx) => (
            <div
              key={item.id}
              className="flex shrink-0 items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-2 pr-3"
            >
              <img
                src={item.overlays?.mockup}
                alt={item.context?.filename || 'Saved analysis'}
                className="h-10 w-14 rounded object-cover bg-zinc-900"
              />
              <div className="text-left">
                <p className="max-w-[140px] truncate text-xs font-semibold text-zinc-100">
                  #{idx + 1} {item.context?.filename}
                </p>
                <p className="font-mono text-[10px] text-zinc-400">
                  {item.context?.ooh_format} ·{' '}
                  <span className="text-emerald-400 font-semibold">
                    {item.critique?.overall_score}/100
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRemoveItem(item.id)}
                title="Remove from campaign"
                className="ml-1 rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

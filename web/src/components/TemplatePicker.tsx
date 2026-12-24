import {
  BookMarked,
  BookOpen,
  CalendarCheck,
  Frame,
  LayoutGrid,
  Receipt,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TemplateId, TemplateMeta } from '../../../shared/types';

interface TemplatePickerProps {
  open: boolean;
  templates: TemplateMeta[];
  onSelect: (templateId: TemplateId, useSample: boolean) => void;
  onClose: () => void;
}

const TEMPLATE_ICON: Record<TemplateId, typeof BookOpen> = {
  'recipe-kitchen': BookOpen,
  'focus-card': CalendarCheck,
  'market-receipt': Receipt,
  'gallery-poster': Frame,
  'botanical-poster': Sparkles,
  'reading-excerpt': BookMarked,
  freeform: LayoutGrid,
};

export function TemplatePicker({
  open,
  templates,
  onSelect,
  onClose,
}: TemplatePickerProps) {
  const [useSample, setUseSample] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="template-picker-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-contain bg-[#141414]/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[min(90vh,780px)] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-[#D4CEC2] bg-[#FAF8F4] shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#DFD9CE] px-5 py-3.5">
          <div>
            <h2
              id="template-picker-title"
              className="font-editorial text-base font-bold text-[#141414]"
            >
              選擇實體紙品模板
            </h2>
            <p className="mt-0.5 text-xs text-[#6B665E]">
              每款版型皆依 300 PPI 實機校準（近讀 ≥ 6pt、遠讀 ≥ 7.5pt）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="cursor-pointer rounded p-1 text-[#6B665E] hover:bg-[#EFECE4] hover:text-[#141414]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {templates.map((tpl) => {
              const Icon = TEMPLATE_ICON[tpl.id];
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onSelect(tpl.id, useSample);
                    setUseSample(false);
                  }}
                  className="group flex cursor-pointer flex-col items-start rounded-md border border-[#DFD9CE] bg-white p-4 text-left transition hover:border-[#141414]"
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-sm bg-[#F7F5F0] text-[#141414] group-hover:bg-[#141414] group-hover:text-white">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-[#141414]">{tpl.name}</div>
                        <div className="font-mono-tech text-[10px] tracking-wide text-[#8A847A]">
                          {tpl.metaphor} · {tpl.readingDistance}
                        </div>
                      </div>
                    </div>
                    {tpl.hasImage && (
                      <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                        影像
                      </span>
                    )}
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-[#5E5952]">{tpl.description}</p>
                  <div className="mt-2 text-[11px] text-[#8A847A]">{tpl.sweetSpot}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-[#DFD9CE] px-5 py-3 text-xs text-[#5E5952]">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={useSample}
              onChange={(e) => setUseSample(e.target.checked)}
              className="accent-[#141414]"
            />
            <span>帶入範例示範內容（未勾選時預設建立空白卡片）</span>
          </label>
        </div>
      </div>
    </div>
  );
}

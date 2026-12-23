import { BookOpenCheck } from 'lucide-react';

interface KoboRequirementsNoteProps {
  /** 僅強調無法自動偵測的「閱讀中書籍」條件，或顯示完整兩項條件 */
  onlyReadingHint?: boolean;
}

export function KoboRequirementsNote({ onlyReadingHint = false }: KoboRequirementsNoteProps) {
  if (onlyReadingHint) {
    return (
      <div className="flex items-start gap-1.5 rounded border border-[#DFD9CE] bg-[#F7F5F0] px-2.5 py-2 text-[11px] leading-relaxed text-[#5E5952]">
        <BookOpenCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6B665E]" />
        <span>
          提醒：Kobo 內須至少開啟一本書維持<strong className="font-semibold text-[#141414]">「閱讀中」</strong>狀態，休眠時才會以待機圖取代書封。
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-2.5 text-[11px] leading-relaxed text-[#5E5952]">
      <div className="flex items-center gap-1.5 font-medium text-[#141414]">
        <BookOpenCheck className="h-3.5 w-3.5 shrink-0 text-[#5E5952]" />
        <span>Kobo 待機圖生效必備條件</span>
      </div>
      <ol className="list-decimal space-y-1 pl-4">
        <li>
          於 Kobo「<span className="font-medium text-[#141414]">設定 → 省電和隱私權設定</span>」開啟「
          <span className="font-medium text-[#141414]">顯示目前正在閱讀</span>」與「
          <span className="font-medium text-[#141414]">顯示全螢幕書封</span>」。
        </li>
        <li>
          閱讀器內須至少有一本「<span className="font-medium text-[#141414]">閱讀中</span>」的書籍，否則上述設定不會生效，待機畫面也不會顯示自訂圖片。
        </li>
      </ol>
    </div>
  );
}

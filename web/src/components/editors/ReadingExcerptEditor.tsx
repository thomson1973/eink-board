import { formatDotDate, parseDotDate } from '../../../../shared/date-format';
import { DateFieldControl } from '../DateTimePicker';
import { inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

// ── 06 活版書摘筆記卡表單 ────────────────────────────────────────────────────
export function ReadingExcerptEditor({ data, setField }: TemplateEditorProps) {
  const align = (data.align as string) || 'left';
  const frameStyle = (data.frameStyle as string) || 'corners';
  const quoteFont = (data.quoteFont as string) || 'serif-bold';
  const fontSize = (data.fontSize as string) || 'auto';

  return (
    <div className="space-y-4">
      {/* 版面視覺風格：對齊、邊角裝飾、字級 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>排版對齊</label>
            <div className="grid grid-cols-2 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'left', label: '左對齊書頁' },
                { id: 'center', label: '置中扉頁' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('align', opt.id)}
                  className={`cursor-pointer rounded py-1.5 text-center font-medium transition ${
                    align === opt.id
                      ? 'bg-[#141414] text-white'
                      : 'text-[#5E5952] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={labelCls}>邊角裝飾</label>
            <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'corners', label: '四角飾角' },
                { id: 'notched', label: '內凹細框' },
                { id: 'minimal', label: '無框留白' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('frameStyle', opt.id)}
                  className={`cursor-pointer rounded py-1.5 text-center font-medium transition ${
                    frameStyle === opt.id
                      ? 'bg-[#141414] text-white'
                      : 'text-[#5E5952] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>主文字體（書名維持細明體落款）</label>
            <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'serif-bold', label: '粗明體', title: 'Noto Serif CJK TC Bold（活版粗明體）' },
                { id: 'sans-medium', label: '中黑體', title: 'Noto Sans CJK TC Medium（現代中黑體）' },
                { id: 'serif-regular', label: '細明體', title: 'Noto Serif CJK TC Regular（輕盈細明體）' },
                { id: 'handwriting', label: '手寫體', title: '辰宇落雁體 2.0（適合短句與詩行）' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.title}
                  onClick={() => setField('quoteFont', opt.id)}
                  className={`cursor-pointer rounded py-1 text-center font-medium transition ${
                    quoteFont === opt.id
                      ? 'bg-[#141414] text-white'
                      : 'text-[#5E5952] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={labelCls}>主引文字級</label>
            <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'auto', label: '自動' },
                { id: 'large', label: '大字' },
                { id: 'medium', label: '標準' },
                { id: 'compact', label: '長段' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('fontSize', opt.id)}
                  className={`cursor-pointer rounded py-1 text-center font-medium transition ${
                    fontSize === opt.id
                      ? 'bg-white text-[#141414] shadow-xs'
                      : 'text-[#6B665E] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 摘錄原文與個人筆記 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div>
          <label className={labelCls}>劃線原文（QUOTE）</label>
          <textarea
            rows={4}
            className={inputCls + ' leading-relaxed'}
            placeholder="貼上或精簡自 Kobo 書摘的句子（支援換行）"
            value={String(data.quote ?? '')}
            onChange={(e) => setField('quote', e.target.value)}
          />
        </div>

        <div>
          <label className={labelCls}>個人筆記（NOTE，留白不填即自動隱藏）</label>
          <textarea
            rows={2}
            className={inputCls + ' leading-relaxed'}
            placeholder="寫下你對這句話的想法，或留空保留最大留白"
            value={String(data.note ?? '')}
            onChange={(e) => setField('note', e.target.value)}
          />
        </div>
      </div>

      {/* 書目出處 */}
      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>書名（自動加上《》）</label>
          <input
            className={inputCls}
            placeholder="例如：陰翳禮讚"
            value={String(data.bookTitle ?? '')}
            onChange={(e) => setField('bookTitle', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>作者</label>
          <input
            className={inputCls}
            placeholder="例如：谷崎潤一郎"
            value={String(data.author ?? '')}
            onChange={(e) => setField('author', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>頂部眉標（留空即隱藏）</label>
          <input
            className={inputCls}
            placeholder="EXCERPT / READING NOTE"
            value={String(data.eyebrow ?? '')}
            onChange={(e) => setField('eyebrow', e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls}>進度（選填）</label>
            <input
              className={inputCls}
              placeholder="42%"
              value={String(data.progress ?? '')}
              onChange={(e) => setField('progress', e.target.value)}
            />
          </div>
          <DateFieldControl
            label="日期（選填）"
            value={String(data.date ?? '')}
            placeholder="2026.12.24"
            mode="date"
            parsedDate={parseDotDate(String(data.date ?? ''))}
            quickPresets={['today']}
            allowClear
            onChangeText={(next) => setField('date', next)}
            onPick={(date) => setField('date', formatDotDate(date))}
            onClear={() => setField('date', '')}
          />
        </div>
      </div>
    </div>
  );
}

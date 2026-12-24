import { formatDotDate, parseDotDate } from '../../../../shared/date-format';
import { DateFieldControl } from '../DateTimePicker';
import { inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

// ── 05 季節插畫金句海報表單 ──────────────────────────────────────────────────
export function BotanicalPosterEditor({ data, setField }: TemplateEditorProps) {
  const dateText = String(data.date ?? '');
  return (
    <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-3">
      <div>
        <label className={labelCls}>節氣／主題章</label>
        <input
          className={inputCls}
          value={String(data.termZh ?? '')}
          onChange={(e) => setField('termZh', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>英文節氣</label>
        <input
          className={inputCls}
          value={String(data.termEn ?? '')}
          onChange={(e) => setField('termEn', e.target.value)}
        />
      </div>
      <DateFieldControl
        label="日期"
        value={dateText}
        placeholder="2026.12.24"
        mode="date"
        parsedDate={parseDotDate(dateText)}
        quickPresets={['today']}
        allowClear
        onChangeText={(next) => setField('date', next)}
        onPick={(date) => setField('date', formatDotDate(date))}
        onClear={() => setField('date', '')}
      />
      <div className="sm:col-span-3">
        <label className={labelCls}>中文金句（支援換行）</label>
        <textarea
          rows={3}
          className={inputCls}
          value={String(data.quote ?? '')}
          onChange={(e) => setField('quote', e.target.value)}
        />
      </div>
      <div className="sm:col-span-3">
        <label className={labelCls}>英文副句（選填）</label>
        <input
          className={inputCls}
          value={String(data.quoteEn ?? '')}
          onChange={(e) => setField('quoteEn', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>出處／作者</label>
        <input
          className={inputCls}
          value={String(data.author ?? '')}
          onChange={(e) => setField('author', e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>頁尾版權印記</label>
        <input
          className={inputCls}
          value={String(data.colophon ?? '')}
          onChange={(e) => setField('colophon', e.target.value)}
        />
      </div>
    </div>
  );
}

import { formatDotDate, parseDotDate } from '../../../../shared/date-format';
import { DateFieldControl } from '../DateTimePicker';
import { inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

// ── 04 藝廊攝影海報表單 ──────────────────────────────────────────────────────
export function GalleryPosterEditor({ data, setField }: TemplateEditorProps) {
  const dateText = String(data.date ?? '');
  return (
    <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
      <div>
        <label className={labelCls}>展覽徽章</label>
        <input
          className={inputCls}
          value={String(data.badge ?? '')}
          onChange={(e) => setField('badge', e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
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
        <div>
          <label className={labelCls}>地點</label>
          <input
            className={inputCls}
            value={String(data.location ?? '')}
            onChange={(e) => setField('location', e.target.value)}
          />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>作品標題</label>
        <input
          className={inputCls}
          value={String(data.title ?? '')}
          onChange={(e) => setField('title', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>英文副標</label>
        <input
          className={inputCls}
          value={String(data.subtitle ?? '')}
          onChange={(e) => setField('subtitle', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>圖版編號（PLATE）</label>
        <input
          className={inputCls}
          value={String(data.plateNo ?? '')}
          onChange={(e) => setField('plateNo', e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>策展短文</label>
        <textarea
          rows={3}
          className={inputCls}
          value={String(data.caption ?? '')}
          onChange={(e) => setField('caption', e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>頁尾署名（CREDIT）</label>
        <input
          className={inputCls}
          value={String(data.credit ?? '')}
          onChange={(e) => setField('credit', e.target.value)}
        />
      </div>
    </div>
  );
}

import { Plus, Trash2 } from 'lucide-react';
import { SortableItem, useSortableList } from '../SortableList';
import { inputBaseCls, inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

// ── 01 廚房食譜卡表單 ────────────────────────────────────────────────────────
export function RecipeEditor({ data, setField }: TemplateEditorProps) {
  const ingredients = (data.ingredients as Array<{ name: string; amount: string }>) || [];
  const steps = (data.steps as Array<{ title: string; time: string; body: string }>) || [];

  const ingredientSort = useSortableList('recipe-ingredients', ingredients, (next) =>
    setField('ingredients', next),
  );
  const stepSort = useSortableList('recipe-steps', steps, (next) => setField('steps', next));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={labelCls}>料理名稱</label>
          <input
            className={inputCls}
            value={String(data.title ?? '')}
            onChange={(e) => setField('title', e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>英文副標（選填）</label>
          <input
            className={inputCls}
            value={String(data.subtitle ?? '')}
            onChange={(e) => setField('subtitle', e.target.value)}
          />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
          <div>
            <label className={labelCls}>備料時間</label>
            <input
              className={inputCls}
              value={String(data.prepTime ?? '')}
              onChange={(e) => setField('prepTime', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>烹調時間</label>
            <input
              className={inputCls}
              value={String(data.cookTime ?? '')}
              onChange={(e) => setField('cookTime', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>份量</label>
            <input
              className={inputCls}
              value={String(data.servings ?? '')}
              onChange={(e) => setField('servings', e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className={labelCls}>出處標記</label>
          <input
            className={inputCls}
            value={String(data.source ?? '')}
            onChange={(e) => setField('source', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>卡片編號</label>
          <input
            className={inputCls}
            value={String(data.cardNo ?? '')}
            onChange={(e) => setField('cardNo', e.target.value)}
          />
        </div>
      </div>

      {/* 食材雙欄清單 */}
      <div className="space-y-2.5 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>食材清單（{ingredients.length} 項）</span>
          <button
            type="button"
            onClick={() => setField('ingredients', [...ingredients, { name: '', amount: '' }])}
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增食材
          </button>
        </div>
        <div className="space-y-1.5">
          {ingredients.map((item, idx) => (
            <SortableItem key={idx} controller={ingredientSort} index={idx}>
              {(dragHandle) => (
                <div className="flex items-center gap-1.5">
                  {dragHandle}
                  <input
                    className={`${inputBaseCls} min-w-0 flex-1`}
                    placeholder="食材名稱"
                    value={item.name}
                    onChange={(e) => {
                      const next = [...ingredients];
                      next[idx] = { ...item, name: e.target.value };
                      setField('ingredients', next);
                    }}
                  />
                  <input
                    className={`${inputBaseCls} w-28 shrink-0`}
                    placeholder="份量"
                    value={item.amount}
                    onChange={(e) => {
                      const next = [...ingredients];
                      next[idx] = { ...item, amount: e.target.value };
                      setField('ingredients', next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setField(
                        'ingredients',
                        ingredients.filter((_, i) => i !== idx),
                      )
                    }
                    className="cursor-pointer rounded p-1.5 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </SortableItem>
          ))}
        </div>
      </div>

      {/* 料理步驟 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>速查步驟（{steps.length} 步）</span>
          <button
            type="button"
            onClick={() => setField('steps', [...steps, { title: '', time: '', body: '' }])}
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增步驟
          </button>
        </div>
        {steps.map((step, idx) => (
          <SortableItem key={idx} controller={stepSort} index={idx}>
            {(dragHandle) => (
              <div className="space-y-2 rounded border border-[#EFECE4] bg-[#FAF8F4] p-3">
                <div className="flex items-center gap-1.5">
                  {dragHandle}
                  <span className="font-mono-tech flex h-5 w-6 shrink-0 items-center justify-center rounded-xs bg-[#141414] text-[10px] font-bold text-white">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    className={`${inputBaseCls} min-w-0 flex-1`}
                    placeholder="步驟短標題"
                    value={step.title}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...step, title: e.target.value };
                      setField('steps', next);
                    }}
                  />
                  <input
                    className={`${inputBaseCls} w-24 shrink-0`}
                    placeholder="時間如 7m"
                    value={step.time}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...step, time: e.target.value };
                      setField('steps', next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setField(
                        'steps',
                        steps.filter((_, i) => i !== idx),
                      )
                    }
                    className="cursor-pointer rounded p-1.5 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <textarea
                  rows={2}
                  className={inputCls}
                  placeholder="精簡執行步驟"
                  value={step.body}
                  onChange={(e) => {
                    const next = [...steps];
                    next[idx] = { ...step, body: e.target.value };
                    setField('steps', next);
                  }}
                />
              </div>
            )}
          </SortableItem>
        ))}
      </div>

      {/* 主廚重點提醒 */}
      <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
        <label className={labelCls}>底部重點提示（TIP）</label>
        <input
          className={inputCls}
          value={String(data.tip ?? '')}
          onChange={(e) => setField('tip', e.target.value)}
        />
      </div>
    </div>
  );
}

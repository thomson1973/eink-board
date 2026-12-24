import type { AssetRecord, BarcodeType, CardRecord, DeviceSpec } from '../../../../shared/types';

export const inputBaseCls =
  'rounded border border-[#DFD9CE] bg-white px-2.5 py-1.5 text-xs text-[#141414] placeholder:text-[#A39D92] focus:border-[#141414] focus:outline-none';

export const inputCls = `w-full ${inputBaseCls}`;

export const labelCls =
  'block font-mono-tech text-[10px] font-medium uppercase tracking-wider text-[#6B665E] mb-1';

export interface TemplateEditorProps {
  data: Record<string, unknown>;
  setField: (key: string, value: unknown) => void;
  setFields: (patch: Record<string, unknown>) => void;
  defaultBarcode?: { type: BarcodeType; value: string };
  previewDevice?: DeviceSpec;
  assets?: AssetRecord[];
  cards?: CardRecord[];
  currentCardId?: string;
  onUploadAsset?: (file: File) => Promise<AssetRecord | null>;
  onDeleteAsset?: (asset: AssetRecord) => Promise<void>;
}

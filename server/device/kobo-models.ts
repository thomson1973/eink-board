import type { DeviceSpec } from '../../shared/types.js';

export const KOBO_MODELS_BY_CODE: Record<string, DeviceSpec> = {
  '373': { id: 'kobo-aura-h2o-2', name: 'Kobo Aura H2O Edition 2', label: 'KOBO AURA H2O 2', width: 1080, height: 1440, ppi: 265, inches: 6.8, color: false },
  '375': { id: 'kobo-aura-h2o-2-v2', name: 'Kobo Aura H2O Edition 2 v2', label: 'KOBO AURA H2O 2', width: 1080, height: 1440, ppi: 265, inches: 6.8, color: false },
  '376': { id: 'kobo-clara-hd', name: 'Kobo Clara HD', label: 'KOBO CLARA HD', width: 1072, height: 1448, ppi: 300, inches: 6.0, color: false },
  '377': { id: 'kobo-forma', name: 'Kobo Forma', label: 'KOBO FORMA', width: 1440, height: 1920, ppi: 300, inches: 8.0, color: false },
  '380': { id: 'kobo-libra-h2o', name: 'Kobo Libra H2O', label: 'KOBO LIBRA H2O', width: 1264, height: 1680, ppi: 300, inches: 7.0, color: false },
  '382': { id: 'kobo-nia', name: 'Kobo Nia', label: 'KOBO NIA', width: 758, height: 1024, ppi: 212, inches: 6.0, color: false },
  '383': { id: 'kobo-sage', name: 'Kobo Sage', label: 'KOBO SAGE', width: 1440, height: 1920, ppi: 300, inches: 8.0, color: false },
  '384': { id: 'kobo-libra-2', name: 'Kobo Libra 2', label: 'KOBO LIBRA 2', width: 1264, height: 1680, ppi: 300, inches: 7.0, color: false },
  '386': { id: 'kobo-clara-2e', name: 'Kobo Clara 2E', label: 'KOBO CLARA 2E', width: 1072, height: 1448, ppi: 300, inches: 6.0, color: false },
  '387': { id: 'kobo-elipsa', name: 'Kobo Elipsa', label: 'KOBO ELIPSA', width: 1404, height: 1872, ppi: 227, inches: 10.3, color: false },
  '388': { id: 'kobo-elipsa-2e', name: 'Kobo Elipsa 2E', label: 'KOBO ELIPSA 2E', width: 1404, height: 1872, ppi: 227, inches: 10.3, color: false },
  '389': { id: 'kobo-libra-colour', name: 'Kobo Libra Colour', label: 'KOBO LIBRA COLOUR', width: 1264, height: 1680, ppi: 300, inches: 7.0, color: true },
  '390': { id: 'kobo-libra-colour', name: 'Kobo Libra Colour', label: 'KOBO LIBRA COLOUR', width: 1264, height: 1680, ppi: 300, inches: 7.0, color: true },
  '391': { id: 'kobo-clara-bw', name: 'Kobo Clara BW', label: 'KOBO CLARA BW', width: 1072, height: 1448, ppi: 300, inches: 6.0, color: false },
  '393': { id: 'kobo-clara-colour', name: 'Kobo Clara Colour', label: 'KOBO CLARA COLOUR', width: 1072, height: 1448, ppi: 300, inches: 6.0, color: true },
};

export const PREVIEW_DEVICES: DeviceSpec[] = [
  KOBO_MODELS_BY_CODE['386'], // Kobo Clara 2E / BW (6", 1072x1448)
  KOBO_MODELS_BY_CODE['384'], // Kobo Libra 2 / Colour (7", 1264x1680)
  KOBO_MODELS_BY_CODE['383'], // Kobo Sage (8", 1440x1920)
  KOBO_MODELS_BY_CODE['388'], // Kobo Elipsa 2E (10.3", 1404x1872)
];

export const DEFAULT_DEVICE: DeviceSpec = KOBO_MODELS_BY_CODE['386'];

export function getDeviceById(id?: string | null): DeviceSpec {
  if (!id) return DEFAULT_DEVICE;
  for (const spec of Object.values(KOBO_MODELS_BY_CODE)) {
    if (spec.id === id) return spec;
  }
  return DEFAULT_DEVICE;
}

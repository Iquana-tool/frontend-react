import React from 'react';
import { ImageOff } from 'lucide-react';
import { getLabelColor } from '../../../../utils/labelColors';

const formatNumber = (value) => {
  if (typeof value !== 'number') return String(value);
  const abs = Math.abs(value);
  if (abs !== 0 && abs < 0.01) return value.toExponential(2);
  return value.toLocaleString(undefined, { maximumFractionDigits: abs < 10 ? 2 : 1 });
};

/**
 * The few values a tile shows under its crop: the measurements the filters are about
 * (so a threshold can be checked by eye), then area, then the object's attributes.
 */
export const tileValues = (item, { units = {}, highlight = [], limit = 3 } = {}) => {
  const values = item.values || {};
  const out = [];
  const add = (key, label) => {
    if (out.length >= limit || values[key] == null || out.some((v) => v.key === key)) return;
    const unit = units[key];
    out.push({ key, label, text: `${formatNumber(values[key])}${unit ? ` ${unit}` : ''}` });
  };
  highlight.forEach(({ key, label }) => add(key, label));
  add('area', 'area');
  Object.keys(values).filter((k) => k.startsWith('attr_')).forEach((k) => add(k, k.slice(5)));
  return out;
};

const ObjectTile = ({ item, crop, units, highlight, onOpen }) => {
  const values = tileValues(item, { units, highlight });
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      title={`${item.label} #${item.id} on ${item.file_name}`}
      className="group text-left rounded-lg border border-ln bg-p1 overflow-hidden hover:ring-2 hover:ring-ac focus:outline-none focus:ring-2 focus:ring-ac transition-shadow"
    >
      <div className="relative aspect-square bg-well">
        {crop?.src ? (
          <img src={crop.src} alt={`${item.label} ${item.id}`} className="w-full h-full object-cover" draggable={false} />
        ) : crop?.error ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-t3 text-[11px] px-2 text-center">
            <ImageOff className="w-5 h-5" />
            {crop.error}
          </div>
        ) : (
          <div className="w-full h-full animate-pulse bg-hv" aria-label="Loading crop" />
        )}
      </div>
      <div className="px-2 py-1.5 space-y-0.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-t1 min-w-0">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: getLabelColor(item.label_id) }} />
          <span className="truncate">{item.label}</span>
          <span className="ml-auto text-t3 font-normal">#{item.id}</span>
        </div>
        {values.map((v) => (
          <div key={v.key} className="flex justify-between gap-2 text-[11px] text-t2 min-w-0">
            <span className="truncate text-t3">{v.label}</span>
            <span className="truncate">{v.text}</span>
          </div>
        ))}
      </div>
    </button>
  );
};

export default ObjectTile;

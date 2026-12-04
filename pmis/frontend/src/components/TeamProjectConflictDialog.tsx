'use client';

import { AlertTriangle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ConflictResolution } from '@/services/api';

export interface ConflictOption {
  action: ConflictResolution;
  label: string;
  description?: string;
}

interface TeamProjectConflictDialogProps {
  show: boolean;
  title: string;
  message: string;
  options: ConflictOption[];
  onChoose: (action: ConflictResolution) => void;
  onCancel: () => void;
}

export default function TeamProjectConflictDialog({
  show,
  title,
  message,
  options,
  onChoose,
  onCancel,
}: TeamProjectConflictDialogProps) {
  const { t } = useTranslation();

  if (!show) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <span className="text-sm font-semibold text-gray-800">{title}</span>
          </div>
          <button
            onClick={onCancel}
            className="p-1 hover:bg-gray-100 rounded transition-colors"
          >
            <X className="w-4 h-4 text-gray-500" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-2">
          <p className="text-sm text-gray-600">{message}</p>
          {options.map((option) => (
            <button
              key={option.action}
              onClick={() => onChoose(option.action)}
              className="w-full text-left px-3 py-2 rounded border border-gray-200 hover:border-gray-400 hover:bg-gray-50 transition-colors"
            >
              <span className="block text-sm font-medium text-gray-800">{option.label}</span>
              {option.description && (
                <span className="block text-xs text-gray-500 mt-0.5">{option.description}</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex justify-end px-5 py-3 border-t border-gray-100">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800"
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

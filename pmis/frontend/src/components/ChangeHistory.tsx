'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History as HistoryIcon, Loader2 } from 'lucide-react';
import {
  historyApi,
  type ChangeLogResponse,
  type ContentVersionResponse,
  type HistoryEntityType,
} from '@/services/api';

interface ChangeHistoryProps {
  entityType: HistoryEntityType;
  entityId: number;
  /**
   * Optional formatter used when the backend could not freeze a human readable
   * value (for instance numeric priority ids on issues).
   */
  formatValue?: (fieldName: string, value: string | null) => string | null;
}

export default function ChangeHistory({ entityType, entityId, formatValue }: ChangeHistoryProps) {
  const { t, i18n } = useTranslation();
  const dateLocale = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US';

  const [items, setItems] = useState<ChangeLogResponse[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState<ContentVersionResponse | null>(null);
  const [versionLoading, setVersionLoading] = useState(false);

  const loadFirstPage = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const page = await historyApi.getHistory(entityType, entityId);
      setItems(page.items);
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      console.error('Failed to load change history:', err);
      setError(t('history.loadFailed'));
    } finally {
      setIsLoading(false);
    }
  }, [entityType, entityId, t]);

  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await historyApi.getHistory(entityType, entityId, nextCursor);
      setItems(prev => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      console.error('Failed to load more change history:', err);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleOpenVersion = async (versionId: number) => {
    setVersionLoading(true);
    try {
      setVersion(await historyApi.getVersion(versionId));
    } catch (err) {
      console.error('Failed to load content version:', err);
    } finally {
      setVersionLoading(false);
    }
  };

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString(dateLocale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const resolveValue = (entry: ChangeLogResponse, value: string | null) => {
    if (value === null || value === '') return null;
    if (formatValue && entry.fieldName) {
      return formatValue(entry.fieldName, value) || value;
    }
    return value;
  };

  const renderText = (entry: ChangeLogResponse) => {
    const field = entry.fieldName;
    const fieldLabel = field ? t(`history.fields.${field}`, { defaultValue: field }) : '';
    const oldValue = resolveValue(entry, entry.oldDisplay ?? entry.oldValue);
    const newValue = resolveValue(entry, entry.newDisplay ?? entry.newValue);

    if (entry.action === 'PUBLISH') {
      return t('history.published');
    }
    // Description/content changes carry an inline diff (rendered separately)
    // instead of a plain old/new value.
    if (field === 'description' || field === 'content') {
      return t('history.fieldUpdated', { field: fieldLabel });
    }
    if (!field) {
      if (entry.action === 'CREATE') {
        return t('history.entityCreated', { value: newValue ?? '' });
      }
      if (entry.action === 'DELETE') {
        return t('history.entityDeleted', { value: oldValue ?? '' });
      }
    }
    if (field === 'comment') {
      if (entry.action === 'CREATE') return t('history.commentAdded', { value: newValue ?? '' });
      if (entry.action === 'DELETE') return t('history.commentDeleted', { value: oldValue ?? '' });
      return t('history.commentUpdated', { value: newValue ?? '' });
    }
    if (field === 'attachment') {
      return entry.action === 'DELETE'
        ? t('history.attachmentRemoved', { value: oldValue ?? '' })
        : t('history.attachmentAdded', { value: newValue ?? '' });
    }
    if (field === 'labels') {
      return entry.action === 'DELETE'
        ? t('history.labelRemoved', { value: oldValue ?? '' })
        : t('history.labelAdded', { value: newValue ?? '' });
    }
    if (field === 'teams') {
      return entry.action === 'DELETE'
        ? t('history.teamRemoved', { value: oldValue ?? '' })
        : t('history.teamAdded', { value: newValue ?? '' });
    }
    if (oldValue && newValue) {
      return t('history.changedFromTo', { field: fieldLabel, old: oldValue, new: newValue });
    }
    if (newValue) {
      return t('history.changedTo', { field: fieldLabel, new: newValue });
    }
    if (oldValue) {
      return t('history.clearedField', { field: fieldLabel });
    }
    return t('history.fieldUpdated', { field: fieldLabel });
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200" data-testid="change-history">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
        <HistoryIcon className="w-4 h-4 text-gray-400" />
        <span className="text-sm font-medium text-gray-800">{t('history.title')}</span>
      </div>

      <div className="px-4 py-3">
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-gray-400">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        ) : error ? (
          <div className="text-sm text-red-500 py-6 text-center">{error}</div>
        ) : items.length === 0 ? (
          <div className="text-sm text-gray-500 text-center py-8">{t('history.empty')}</div>
        ) : (
          <div className="space-y-3">
            {items.map(entry => (
              <div key={entry.id} className="text-xs text-gray-700 leading-5" data-testid={`history-item-${entry.id}`}>
                <span className="font-medium text-gray-800">
                  {entry.userName || t('history.unknownUser')}
                </span>{' '}
                <span>{renderText(entry)}</span>
                {entry.versionId && (
                  <button
                    type="button"
                    onClick={() => handleOpenVersion(entry.versionId as number)}
                    className="ml-2 text-[11px] text-blue-600 hover:underline"
                  >
                    {t('history.viewVersion')}
                  </button>
                )}
                {entry.action === 'UPDATE'
                  && (entry.fieldName === 'description' || entry.fieldName === 'content')
                  && entry.newDisplay && (
                    <div
                      className="diff-preview mt-1 rounded bg-gray-50 border border-gray-100 px-2 py-1 text-[12px] leading-5 text-gray-700 break-words"
                      data-testid={`history-diff-${entry.id}`}
                      dangerouslySetInnerHTML={{ __html: entry.newDisplay }}
                    />
                  )}
                <div className="text-[11px] text-gray-400 mt-0.5">{formatDate(entry.changedAt)}</div>
              </div>
            ))}
            {hasMore && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={isLoadingMore}
                  className="text-xs text-gray-600 border border-gray-200 rounded px-3 py-1 hover:bg-gray-50 disabled:opacity-50"
                >
                  {isLoadingMore ? t('history.loading') : t('history.loadMore')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {(version || versionLoading) && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[70]">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
              <span className="text-sm font-semibold text-gray-800">{t('history.versionTitle')}</span>
              <div className="flex items-center gap-3">
                {version && (
                  <span className="text-xs text-gray-400">
                    {formatDate(version.createdAt)}
                    {version.createdByName ? ` · ${version.createdByName}` : ''}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setVersion(null)}
                  className="text-xs text-gray-500 hover:text-gray-700"
                >
                  {t('history.close')}
                </button>
              </div>
            </div>
            <div className="px-5 py-4 overflow-y-auto">
              {versionLoading ? (
                <div className="flex items-center justify-center py-10 text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
              ) : version?.contentHtml ? (
                <div
                  className="rte-view text-sm text-gray-800"
                  dangerouslySetInnerHTML={{ __html: version.contentHtml }}
                />
              ) : (
                <p className="text-sm text-gray-400">{t('history.versionEmpty')}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

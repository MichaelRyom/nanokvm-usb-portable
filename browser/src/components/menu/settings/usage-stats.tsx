import { useState } from 'react';
import { Button, Modal } from 'antd';
import { ChartColumnIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { getUsageStats, resetUsageStats } from '@/libs/analytics';
import {
  getMenuItemMeta,
  getSubMenuItemMeta,
  isSubMenuItem,
  type MenuItemId,
  type SubMenuItemId,
} from '@/libs/menu-config';

export const UsageStats = () => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [stats, setStats] = useState(() => getUsageStats());

  function open() {
    // Refresh from storage each time so counts are current
    setStats(getUsageStats());
    setIsOpen(true);
  }

  function handleReset() {
    resetUsageStats();
    setStats({});
  }

  // Resolve a stored item id to a human-readable, translated label.
  function labelFor(id: string): string {
    if (isSubMenuItem(id)) {
      const meta = getSubMenuItemMeta(id as SubMenuItemId);
      if (meta) return t(meta.labelKey, meta.defaultLabel);
    } else {
      const meta = getMenuItemMeta(id as MenuItemId);
      if (meta) return t(meta.labelKey, meta.defaultLabel);
    }
    return id;
  }

  function formatDate(ms: number): string {
    try {
      return new Date(ms).toLocaleString();
    } catch {
      return '';
    }
  }

  const rows = Object.entries(stats)
    .map(([id, s]) => ({ id, label: labelFor(id), count: s.count, lastUsed: s.lastUsed }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return (
    <>
      <div
        className="flex h-[32px] cursor-pointer items-center space-x-2 rounded px-3 text-neutral-300 hover:bg-neutral-700/50"
        onClick={open}
      >
        <ChartColumnIcon size={16} />
        <span>{t('settings.usageStats.title', 'Usage Statistics')}</span>
      </div>

      <Modal
        title={t('settings.usageStats.title', 'Usage Statistics')}
        open={isOpen}
        onCancel={() => setIsOpen(false)}
        footer={[
          <Button key="reset" danger disabled={rows.length === 0} onClick={handleReset}>
            {t('settings.usageStats.reset', 'Reset')}
          </Button>,
          <Button key="close" type="primary" onClick={() => setIsOpen(false)}>
            {t('settings.usageStats.close', 'Close')}
          </Button>,
        ]}
      >
        {rows.length === 0 ? (
          <p className="py-4 text-neutral-500">
            {t('settings.usageStats.empty', 'No usage recorded yet.')}
          </p>
        ) : (
          <div className="max-h-[55vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-neutral-400">
                  <th className="py-1 font-medium">
                    {t('settings.usageStats.feature', 'Feature')}
                  </th>
                  <th className="py-1 text-right font-medium">
                    {t('settings.usageStats.count', 'Clicks')}
                  </th>
                  <th className="py-1 text-right font-medium">
                    {t('settings.usageStats.lastUsed', 'Last used')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-200/60">
                    <td className="py-1 pr-2">{r.label}</td>
                    <td className="py-1 text-right tabular-nums">{r.count}</td>
                    <td className="py-1 pl-2 text-right text-neutral-500">
                      {formatDate(r.lastUsed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </>
  );
};

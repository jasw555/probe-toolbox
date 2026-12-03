import type { HardwareGroup, HardwareSection, InfoRow } from '../../../shared/contracts';

/** 统计实际展示的字段，包括设备明细中的空值字段。 */
export function countHardwareFields(group: HardwareGroup): number {
  return group.rows.length + (group.sections ?? []).reduce((total: number, section: HardwareSection): number => total + section.rows.length, 0);
}

function includesQuery(values: readonly (string | undefined)[], query: string): boolean {
  return values.some((value: string | undefined): boolean => (value ?? '').toLocaleLowerCase().includes(query));
}

function matchesRow(row: InfoRow, query: string): boolean {
  return includesQuery([row.label, row.value], query);
}

/** 类别或设备名称命中时保留整组，否则仅展示命中的参数。 */
export function filterHardware(groups: readonly HardwareGroup[], query: string): HardwareGroup[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [...groups];
  return groups.flatMap((group: HardwareGroup): HardwareGroup[] => {
    if (includesQuery([group.id, group.title, group.summary], normalized)) return [group];
    const rows = group.rows.filter((row: InfoRow): boolean => matchesRow(row, normalized));
    const sections = (group.sections ?? []).flatMap((section: HardwareSection): HardwareSection[] => {
      if (includesQuery([section.id, section.title, section.summary], normalized)) return [section];
      const sectionRows = section.rows.filter((row: InfoRow): boolean => matchesRow(row, normalized));
      return sectionRows.length ? [{ ...section, rows: sectionRows }] : [];
    });
    return rows.length || sections.length ? [{ ...group, rows, sections }] : [];
  });
}

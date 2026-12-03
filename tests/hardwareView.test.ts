import { describe, expect, it } from 'vitest';
import type { HardwareGroup } from '../shared/contracts';
import { countHardwareFields, filterHardware } from '../src/features/hardware/hardwareView';

const groups: HardwareGroup[] = [
  { id: 'cpu', title: '处理器', summary: 'Intel Core', rows: [{ label: '核心数量', value: '8' }, { label: '序列号', value: '' }] },
  { id: 'memory', title: '内存', summary: '双通道', rows: [{ label: '容量', value: '32 GB' }], sections: [
    { id: 'slot-1', title: '内存插槽 1', summary: 'Kingston Fury', rows: [{ label: '制造商', value: 'Kingston' }, { label: '频率', value: '3200 MHz' }] },
    { id: 'slot-2', title: '内存插槽 2', rows: [{ label: '制造商', value: 'Samsung' }, { label: '序列号', value: '' }] },
  ] },
];

describe('硬件详情筛选与字段统计', (): void => {
  it('统计总览与设备字段，空值仍是一个可展示的字段', (): void => {
    expect(countHardwareFields(groups[0])).toBe(2);
    expect(countHardwareFields(groups[1])).toBe(5);
    expect(countHardwareFields({ id: 'empty', title: '空分类', summary: '', rows: [], sections: [] })).toBe(0);
  });

  it('空白筛选保留所有分类及原始分组', (): void => {
    const result = filterHardware(groups, '   ');
    expect(result).toEqual(groups);
    expect(result).not.toBe(groups);
    expect(filterHardware([], '')).toEqual([]);
  });

  it('类别名称、摘要和标识命中时保留整个类别', (): void => {
    expect(filterHardware(groups, '内存')).toEqual([groups[1]]);
    expect(filterHardware(groups, '  INTEL  ')).toEqual([groups[0]]);
    expect(filterHardware(groups, 'CPU')).toEqual([groups[0]]);
  });

  it('设备名称或摘要命中时保留该设备全部参数', (): void => {
    const result = filterHardware(groups, 'fUrY');
    expect(result).toHaveLength(1);
    expect(result[0].rows).toEqual([]);
    expect(result[0].sections).toEqual([groups[1].sections?.[0]]);
    expect(filterHardware(groups, '插槽 2')[0].sections).toEqual([groups[1].sections?.[1]]);
  });

  it('按设备参数值搜索只展示匹配字段，不修改原始数据', (): void => {
    const result = filterHardware(groups, '3200');
    expect(result[0].sections?.[0].rows).toEqual([{ label: '频率', value: '3200 MHz' }]);
    expect(result[0].sections).toHaveLength(1);
    expect(groups[1].sections?.[0].rows).toHaveLength(2);
  });

  it('参数名称可匹配总览和设备，缺省摘要与空值可安全搜索', (): void => {
    const result = filterHardware(groups, '序列号');
    expect(result).toHaveLength(2);
    expect(countHardwareFields(result[0])).toBe(1);
    expect(countHardwareFields(result[1])).toBe(1);
    expect(filterHardware(groups, '无此参数')).toEqual([]);
  });
});

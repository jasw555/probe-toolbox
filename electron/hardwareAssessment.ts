import type { HardwareAssessment, HardwareGrade, HardwareScore } from '../shared/contracts';
import type { BoardData, CpuData, DiskData, GraphicsController, GraphicsDisplay, MemoryData } from './hardwareTypes';

export interface HardwareAssessmentInput {
  cpu?: CpuData;
  graphics: GraphicsController[];
  memory: MemoryData[];
  disks: DiskData[];
  displays: GraphicsDisplay[];
  motherboard?: BoardData;
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function gradeFor(score: number | null): HardwareGrade {
  if (score === null) return '—';
  if (score >= 90) return 'S';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  return 'D';
}

function levelFor(score: number | null): string {
  if (score === null) return '无法评级';
  if (score >= 90) return '旗舰级';
  if (score >= 80) return '高端';
  if (score >= 70) return '主流';
  if (score >= 60) return '基础';
  return '入门';
}

function scoreItem(id: string, label: string, score: number | null, detail: string): HardwareScore {
  return { id, label, score, grade: gradeFor(score), level: levelFor(score), detail };
}

function cpuScore(model: string, cores: number | null): number | null {
  const normalized = model.replace(/\([^)]*\)/g, '');
  const rules: Array<[RegExp, number]> = [
    [/core\s+ultra\s*9|core\s+i9|ryzen\s*9|threadripper|xeon\s+w/i, 93],
    [/core\s+ultra\s*7|core\s+i7|ryzen\s*7|apple\s+m[23]\s+pro/i, 82],
    [/core\s+ultra\s*5|core\s+i5|ryzen\s*5|apple\s+m[123]/i, 71],
    [/core\s+i3|ryzen\s*3|celeron|pentium|athlon/i, 52],
  ];
  const matched = rules.find(([pattern]): boolean => pattern.test(normalized));
  if (matched) return Math.min(100, matched[1] + (cores && cores >= 16 ? 4 : cores && cores >= 8 ? 2 : 0));
  return cores && cores > 0 ? Math.min(100, Math.max(25, 32 + cores * 5)) : null;
}

function gpuScore(model: string): number | null {
  if (/iris|uhd graphics|radeon graphics|vega graphics|integrated|核显/i.test(model)) return 42;
  const rules: Array<[RegExp, number]> = [
    [/rtx\s*5090|rtx\s*4090/i, 99], [/rtx\s*5080|rtx\s*4080|rx\s*7900/i, 94], [/rtx\s*5070|rtx\s*4070|rx\s*7800/i, 86],
    [/rtx\s*5060|rtx\s*4060|rtx\s*3060|rx\s*7700|rx\s*7600|arc\s*a7[057]0/i, 75],
    [/rtx\s*4050|gtx\s*16[567]0/i, 63],
  ];
  return rules.find(([pattern]): boolean => pattern.test(model))?.[1] ?? null;
}

function memoryDetails(modules: MemoryData[]): { gigabytes: number; type: string } {
  const bytes = modules.reduce((total: number, module: MemoryData): number => total + Math.max(0, numberValue(module.size) ?? 0), 0);
  const gigabytes = bytes / 1024 ** 3;
  const type = textValue(modules.find((module: MemoryData): boolean => Boolean(textValue(module.type)))?.type);
  return { gigabytes, type };
}

function memoryScore(gigabytes: number, type: string): number | null {
  if (gigabytes <= 0) return null;
  const base = gigabytes >= 128 ? 98 : gigabytes >= 64 ? 94 : gigabytes >= 32 ? 87 : gigabytes >= 16 ? 72 : gigabytes >= 8 ? 52 : 32;
  return Math.min(100, base + (/ddr5/i.test(type) ? 4 : 0));
}

function diskScore(disk: DiskData): number | null {
  const bytes = numberValue(disk.size);
  if (!bytes || bytes <= 0) return null;
  const gigabytes = bytes / 1024 ** 3;
  const solid = /ssd|nvme|pcie/i.test(`${textValue(disk.type)} ${textValue(disk.interfaceType)} ${textValue(disk.name)}`);
  return Math.min(100, (solid ? 78 : 48) + (gigabytes >= 1_024 ? 8 : gigabytes >= 512 ? 5 : 0));
}

function displayScore(display: GraphicsDisplay): number | null {
  const width = numberValue(display.nativeResolutionX) ?? numberValue(display.resolutionX);
  const height = numberValue(display.nativeResolutionY) ?? numberValue(display.resolutionY);
  if (!width || !height) return null;
  const pixels = width * height;
  const resolutionScore = pixels >= 8_000_000 ? 90 : pixels >= 3_500_000 ? 82 : pixels >= 2_000_000 ? 68 : 52;
  const refresh = numberValue(display.currentRefreshRate) ?? 60;
  return Math.min(100, resolutionScore + (refresh >= 144 ? 8 : refresh >= 120 ? 5 : 0));
}

function average(values: Array<number | null>): number | null {
  const available = values.filter((value: number | null): value is number => value !== null);
  return available.length ? Math.round(available.reduce((sum: number, value: number): number => sum + value, 0) / available.length) : null;
}

function maximum(values: Array<number | null>): number | null {
  const available = values.filter((value: number | null): value is number => value !== null);
  return available.length ? Math.max(...available) : null;
}

export function buildHardwareAssessment(input: HardwareAssessmentInput): HardwareAssessment {
  const model = textValue(input.cpu?.brand);
  const cores = numberValue(input.cpu?.physicalCores);
  const cpuPoints = cpuScore(model, numberValue(input.cpu?.cores) ?? cores);
  const scoreItems: HardwareScore[] = model ? [scoreItem('cpu', '处理器', cpuPoints, model)] : [];

  input.graphics.forEach((card: GraphicsController, index: number): void => {
    const cardModel = textValue(card.model);
    if (!cardModel) return;
    scoreItems.push(scoreItem(`gpu-${index}`, `显卡 ${index + 1}`, gpuScore(cardModel), cardModel));
  });

  const memory = memoryDetails(input.memory);
  if (memory.gigabytes > 0) {
    scoreItems.push(scoreItem('memory', '内存', memoryScore(memory.gigabytes, memory.type), `${memory.gigabytes.toFixed(0)} GB${memory.type ? ` · ${memory.type}` : ''}`));
  }

  input.disks.forEach((disk: DiskData, index: number): void => {
    const name = textValue(disk.name);
    if (!name) return;
    scoreItems.push(scoreItem(`disk-${index}`, `存储 ${index + 1}`, diskScore(disk), name));
  });

  input.displays.forEach((display: GraphicsDisplay, index: number): void => {
    const name = textValue(display.model);
    if (!name) return;
    scoreItems.push(scoreItem(`display-${index}`, `显示器 ${index + 1}`, displayScore(display), name));
  });

  const boardModel = textValue(input.motherboard?.model);
  if (boardModel) scoreItems.push(scoreItem('motherboard', '主板', null, boardModel));

  const gpuPoints = maximum(input.graphics.map((card: GraphicsController): number | null => gpuScore(textValue(card.model))));
  const storagePoints = average(input.disks.map((disk: DiskData): number | null => diskScore(disk)));
  const displayPoints = average(input.displays.map((display: GraphicsDisplay): number | null => displayScore(display)));
  const weighted = [
    { score: cpuPoints, weight: 35 },
    { score: gpuPoints, weight: 35 },
    { score: memoryScore(memory.gigabytes, memory.type), weight: 15 },
    { score: storagePoints, weight: 10 },
    { score: displayPoints, weight: 5 },
  ];
  const availableWeight = weighted.filter((item): item is { score: number; weight: number } => item.score !== null).reduce((sum: number, item): number => sum + item.weight, 0);
  const totalScore = availableWeight ? Math.round(weighted.reduce((sum: number, item): number => sum + (item.score ?? 0) * item.weight, 0) / availableWeight) : null;
  return {
    totalScore,
    totalGrade: gradeFor(totalScore),
    totalLevel: levelFor(totalScore),
    scoreItems,
    note: '评分基于当前快照中的处理器、显卡、内存、存储和显示器参数，权重分别为 35%、35%、15%、10%、5%；缺失项按剩余权重归一。结果用于同一规则下的配置比较，不代表专业跑分或实际使用体验。',
  };
}

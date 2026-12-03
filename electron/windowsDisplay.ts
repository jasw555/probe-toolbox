import type { GraphicsDisplay } from './hardwareTypes';
import { isRecord, numericValue, queryWindows, records, stringValue } from './diagnostics/runtime';

export interface WindowsDisplayData {
  displayId: string;
  model: string;
  vendor: string;
  serial: string;
  productionYear: number | null;
  nativeResolutionX: number | null;
  nativeResolutionY: number | null;
  currentOutputResolutionX: number | null;
  currentOutputResolutionY: number | null;
  currentRefreshRate: number | null;
  physicalSizeXmm: number | null;
  physicalSizeYmm: number | null;
}

const displayScript = String.raw`
if (-not ('ProbeDisplayModes' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class ProbeDisplayModes {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion;
    public short dmDriverVersion;
    public short dmSize;
    public short dmDriverExtra;
    public int dmFields;
    public short dmOrientation;
    public short dmPaperSize;
    public short dmPaperLength;
    public short dmPaperWidth;
    public short dmScale;
    public short dmCopies;
    public short dmDefaultSource;
    public short dmPrintQuality;
    public short dmColor;
    public short dmDuplex;
    public short dmYResolution;
    public short dmTTOption;
    public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels;
    public int dmBitsPerPel;
    public int dmPelsWidth;
    public int dmPelsHeight;
    public int dmDisplayFlags;
    public int dmDisplayFrequency;
    public int dmICMMethod;
    public int dmICMIntent;
    public int dmMediaType;
    public int dmDitherType;
    public int dmReserved1;
    public int dmReserved2;
    public int dmPanningWidth;
    public int dmPanningHeight;
  }

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern bool EnumDisplaySettings(string deviceName, int modeNumber, ref DEVMODE mode);

  public static object[] ReadAll() {
    var result = new List<object>();
    for (var index = 1; index <= 32; index++) {
      var name = @"\\.\DISPLAY" + index;
      var mode = new DEVMODE();
      mode.dmDeviceName = new string('\0', 32);
      mode.dmFormName = new string('\0', 32);
      mode.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
      if (EnumDisplaySettings(name, -1, ref mode) && mode.dmPelsWidth > 0 && mode.dmPelsHeight > 0) {
        result.Add(new { DeviceName = name, Width = mode.dmPelsWidth, Height = mode.dmPelsHeight, RefreshRate = mode.dmDisplayFrequency });
      }
    }
    return result.ToArray();
  }
}
'@
}

$modes = @([ProbeDisplayModes]::ReadAll())
$basics = @(Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBasicDisplayParams -ErrorAction SilentlyContinue | Where-Object { $_.Active })
$monitors = @(Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorID -ErrorAction Stop | Where-Object { $_.Active } | ForEach-Object {
  $manufacturer = ((@($_.ManufacturerName) | Where-Object { [int]$_ -ne 0 } | ForEach-Object { [char][int]$_ }) -join '')
  $product = ((@($_.ProductCodeID) | Where-Object { [int]$_ -ne 0 } | ForEach-Object { [char][int]$_ }) -join '')
  $friendly = ((@($_.UserFriendlyName) | Where-Object { [int]$_ -ne 0 } | ForEach-Object { [char][int]$_ }) -join '')
  $serial = ((@($_.SerialNumberID) | Where-Object { [int]$_ -ne 0 } | ForEach-Object { [char][int]$_ }) -join '')
  $monitorId = $_.InstanceName
  $basic = $basics | Where-Object { $_.InstanceName -eq $monitorId } | Select-Object -First 1
  [pscustomobject]@{ DisplayId=$_.InstanceName; Vendor=$manufacturer; Product=$product; Model=$friendly; Serial=$serial; ProductionYear=$_.YearOfManufacture; SizeXmm=$basic.MaxHorizontalImageSize * 10; SizeYmm=$basic.MaxVerticalImageSize * 10 }
})
$native = @(Get-ChildItem 'Registry::HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Enum\DISPLAY' -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -eq 'Device Parameters' } | ForEach-Object {
  $match = [regex]::Match($_.PSPath, 'Enum\\DISPLAY\\([^\\]+)\\([^\\]+)\\Device Parameters$')
  if (-not $match.Success) { return }
  $edid = @(Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).EDID
  if ($edid.Count -lt 128) { return }
  $timings = @()
  for ($offset = 54; $offset -le 108; $offset += 18) {
    $clock = [int]$edid[$offset] + ([int]$edid[$offset + 1] -shl 8)
    if ($clock -eq 0) { continue }
    $width = [int]$edid[$offset + 2] + ((([int]$edid[$offset + 4] -shr 4) -band 15) -shl 8)
    $height = [int]$edid[$offset + 5] + ((([int]$edid[$offset + 7] -shr 4) -band 15) -shl 8)
    if ($width -gt 0 -and $height -gt 0) { $timings += [pscustomobject]@{ Width=$width; Height=$height } }
  }
  $preferred = $timings | Sort-Object @{ Expression = { $_.Width * $_.Height }; Descending = $true } | Select-Object -First 1
  if ($preferred) { [pscustomobject]@{ Key=($match.Groups[1].Value + '\' + $match.Groups[2].Value); Width=$preferred.Width; Height=$preferred.Height } }
})
[pscustomobject]@{ Modes=$modes; Monitors=$monitors; Native=$native } | ConvertTo-Json -Depth 6 -Compress
`;

function normalizeId(value: string): string {
  return value.trim().replace(/^display\\/i, '').replace(/_0$/i, '').toLowerCase();
}

function positiveInteger(value: unknown): number | null {
  const number = numericValue(value);
  return number !== null && Number.isInteger(number) && number > 0 ? number : null;
}

function matchDisplayId(displayId: string, candidate: string): boolean {
  const normalizedDisplay = normalizeId(displayId);
  const normalizedCandidate = normalizeId(candidate);
  return normalizedDisplay === normalizedCandidate || normalizedDisplay.startsWith(`${normalizedCandidate}_`)
    || normalizedCandidate.startsWith(`${normalizedDisplay}_`);
}

function normalizeVendor(vendor: string, model: string): string {
  if (/^del$/i.test(vendor) && /dell/i.test(model)) return 'DELL';
  return vendor;
}

export function parseWindowsDisplays(value: unknown): WindowsDisplayData[] {
  if (!isRecord(value)) return [];
  const modes = records(value.Modes);
  const monitors = records(value.Monitors);
  const native = records(value.Native);
  return monitors.flatMap((monitor: Record<string, unknown>, index: number): WindowsDisplayData[] => {
    const displayId = stringValue(monitor.DisplayId, '');
    if (!displayId) return [];
    const mode = modes[index];
    const displayName = stringValue(monitor.DisplayId, '');
    const nativeValue = native.find((item: Record<string, unknown>): boolean => matchDisplayId(displayName, stringValue(item.Key, '')));
    // EnumDisplaySettings 返回 DISPLAYn 模式，WMI 返回显示器 PNP 标识。
    // 没有直接名称映射时按当前活动显示器顺序关联物理模式。
    return [{
      displayId,
      model: stringValue(monitor.Model, ''),
      vendor: stringValue(monitor.Vendor, ''),
      serial: stringValue(monitor.Serial, ''),
      productionYear: positiveInteger(monitor.ProductionYear),
      nativeResolutionX: positiveInteger(nativeValue?.Width),
      nativeResolutionY: positiveInteger(nativeValue?.Height),
      currentOutputResolutionX: positiveInteger(mode?.Width),
      currentOutputResolutionY: positiveInteger(mode?.Height),
      currentRefreshRate: positiveInteger(mode?.RefreshRate),
      physicalSizeXmm: positiveInteger(monitor.SizeXmm),
      physicalSizeYmm: positiveInteger(monitor.SizeYmm),
    }];
  });
}

export async function readWindowsDisplays(): Promise<WindowsDisplayData[]> {
  return parseWindowsDisplays(await queryWindows(displayScript, 8_000));
}

export function mergeWindowsDisplayData(displays: GraphicsDisplay[], values: WindowsDisplayData[]): GraphicsDisplay[] {
  const hasWindowsData = values.length > 0;
  return displays.map((display: GraphicsDisplay, index: number): GraphicsDisplay => {
    const monitor = values.find((item: WindowsDisplayData): boolean => matchDisplayId(String(display.displayId ?? ''), item.displayId));
    const fallback = values[index];
    const native = monitor ?? fallback;
    return {
      ...display,
      model: native?.model || display.model,
      vendor: normalizeVendor(native?.vendor || display.vendor || '', native?.model || display.model || ''),
      serial: native?.serial || display.serial,
      productionYear: native?.productionYear ?? display.productionYear,
      nativeResolutionX: native?.nativeResolutionX ?? (!hasWindowsData ? display.resolutionX : null),
      nativeResolutionY: native?.nativeResolutionY ?? (!hasWindowsData ? display.resolutionY : null),
      currentOutputResolutionX: native?.currentOutputResolutionX ?? (!hasWindowsData ? display.currentResX : null),
      currentOutputResolutionY: native?.currentOutputResolutionY ?? (!hasWindowsData ? display.currentResY : null),
      currentRefreshRate: native?.currentRefreshRate ?? display.currentRefreshRate,
      physicalSizeXmm: native?.physicalSizeXmm ?? (!hasWindowsData ? display.sizeX : null),
      physicalSizeYmm: native?.physicalSizeYmm ?? (!hasWindowsData ? display.sizeY : null),
      scalingPercent: native?.currentOutputResolutionX && display.currentResX && display.currentResX > 0
        ? Math.round(native.currentOutputResolutionX / display.currentResX * 100)
        : null,
    };
  });
}

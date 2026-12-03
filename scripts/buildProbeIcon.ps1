$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$projectDirectory = Split-Path -Parent $PSScriptRoot
$assetDirectory = Join-Path $projectDirectory 'assets'
$previewDirectory = Join-Path $projectDirectory 'test-results/icon-transparent'
$sourcePath = Join-Path $assetDirectory 'probe-mark.png'
[System.IO.Directory]::CreateDirectory($previewDirectory) | Out-Null

# 只清理不可见低透明度残留并读取品牌边界，不重画芯片造型。 [UTF-8]
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public static class ProbeIconRaster {
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern IntPtr LoadImage(IntPtr instance, string name, uint type, int width, int height, uint load);
  [DllImport("user32.dll", SetLastError=true)]
  public static extern bool DestroyIcon(IntPtr icon);
  public static Rectangle Bounds(Bitmap bitmap, int threshold) {
    int left=bitmap.Width,top=bitmap.Height,right=-1,bottom=-1;
    for(int y=0;y<bitmap.Height;y++) for(int x=0;x<bitmap.Width;x++) {
      if(bitmap.GetPixel(x,y).A<=threshold) continue;
      left=Math.Min(left,x);top=Math.Min(top,y);right=Math.Max(right,x);bottom=Math.Max(bottom,y);
    }
    if(right<left) throw new InvalidOperationException("No visible brand pixels.");
    return Rectangle.FromLTRB(left,top,right+1,bottom+1);
  }
  public static Bitmap Prepare(Bitmap source, Rectangle bounds, bool darkTray) {
    var output=new Bitmap(bounds.Width,bounds.Height,System.Drawing.Imaging.PixelFormat.Format32bppArgb);
    for(int y=0;y<bounds.Height;y++) for(int x=0;x<bounds.Width;x++) {
      var pixel=source.GetPixel(x+bounds.Left,y+bounds.Top);
      if(pixel.A<=16) continue;
      if(darkTray) {
        bool green=pixel.G>90 && pixel.G-pixel.R>45 && pixel.G-pixel.B>25;
        if(green) pixel=Color.FromArgb(pixel.A,131,222,192);
        else if((pixel.R+pixel.G+pixel.B)/3<80) pixel=Color.FromArgb(pixel.A,221,231,225);
        else pixel=Color.FromArgb(pixel.A,177,192,183);
      }
      output.SetPixel(x,y,pixel);
    }
    return output;
  }
}
"@

function Resize-ProbeIcon {
  param([System.Drawing.Bitmap]$Source, [int]$Size)
  $bitmap = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.Clear([System.Drawing.Color]::Transparent)
    $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
    $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $scale = $Size * 0.92 / [Math]::Max($Source.Width, $Source.Height)
    $width = $Source.Width * $scale
    $height = $Source.Height * $scale
    $rectangle = [System.Drawing.RectangleF]::new(($Size - $width) / 2, ($Size - $height) / 2, $width, $height)
    $graphics.DrawImage($Source, $rectangle, [System.Drawing.RectangleF]::new(0, 0, $Source.Width, $Source.Height), [System.Drawing.GraphicsUnit]::Pixel)
  } finally { $graphics.Dispose() }
  return ,$bitmap
}

function Write-ProbeIco {
  param([System.Drawing.Bitmap]$Source, [int[]]$Sizes, [string]$Name)
  $layers = @()
  $statistics = @()
  foreach ($size in $Sizes) {
    $bitmap = Resize-ProbeIcon -Source $Source -Size $size
    $stream = New-Object System.IO.MemoryStream
    try {
      $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
      $layers += ,$stream.ToArray()
      [System.IO.File]::WriteAllBytes((Join-Path $previewDirectory ('{0}-{1}.png' -f $Name, $size)), $stream.ToArray())
      $bounds = [ProbeIconRaster]::Bounds($bitmap, 16)
      $corners = @($bitmap.GetPixel(0,0).A, $bitmap.GetPixel(($size-1),0).A, $bitmap.GetPixel(0,($size-1)).A, $bitmap.GetPixel(($size-1),($size-1)).A)
      if (($corners | Where-Object { $_ -ne 0 }).Count -ne 0) { throw 'Icon corners must remain fully transparent.' }
      $statistics += [PSCustomObject]@{size=$size;visibleBounds=@($bounds.X,$bounds.Y,$bounds.Width,$bounds.Height);visibleCoverage=[Math]::Round([Math]::Max($bounds.Width,$bounds.Height)/$size,4);cornerAlpha=$corners;bytes=$stream.Length}
    } finally { $bitmap.Dispose(); $stream.Dispose() }
  }
  $file = [System.IO.File]::Create((Join-Path $assetDirectory ($Name + '.ico')))
  $writer = New-Object System.IO.BinaryWriter $file
  try {
    $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$Sizes.Length)
    $offset = 6 + 16 * $Sizes.Length
    for ($index=0; $index -lt $Sizes.Length; $index++) {
      $dimension = if ($Sizes[$index] -eq 256) {0} else {$Sizes[$index]}
      $writer.Write([byte]$dimension); $writer.Write([byte]$dimension)
      $writer.Write([byte]0); $writer.Write([byte]0); $writer.Write([uint16]1); $writer.Write([uint16]32)
      $writer.Write([uint32]$layers[$index].Length); $writer.Write([uint32]$offset)
      $offset += $layers[$index].Length
    }
    foreach ($layer in $layers) { $writer.Write([byte[]]$layer) }
  } finally { $writer.Dispose(); $file.Dispose() }
  # 逐层经过 Windows 原生图标加载，验证尺寸、透明度与 ICO 可读性。 [UTF-8]
  foreach ($size in $Sizes) {
    $handle = [ProbeIconRaster]::LoadImage([IntPtr]::Zero,(Join-Path $assetDirectory ($Name+'.ico')),1,$size,$size,16)
    if ($handle -eq [IntPtr]::Zero) { throw 'Windows LoadImageW failed.' }
    $nativeIcon = [System.Drawing.Icon]::FromHandle($handle)
    try {
      $nativeBitmap = $nativeIcon.ToBitmap()
      try {
        if ($nativeBitmap.Width -ne $size -or $nativeBitmap.Height -ne $size) { throw 'Windows icon dimensions changed.' }
        $nativeCorners = @($nativeBitmap.GetPixel(0,0).A,$nativeBitmap.GetPixel(($size-1),0).A,$nativeBitmap.GetPixel(0,($size-1)).A,$nativeBitmap.GetPixel(($size-1),($size-1)).A)
        if (($nativeCorners|Where-Object{$_ -ne 0}).Count -gt 0) { throw 'Windows icon transparency changed.' }
        $nativeBitmap.Save((Join-Path $previewDirectory ('windows-{0}-{1}.png' -f $Name,$size)),[System.Drawing.Imaging.ImageFormat]::Png)
      } finally { $nativeBitmap.Dispose() }
    } finally { $nativeIcon.Dispose();[ProbeIconRaster]::DestroyIcon($handle)|Out-Null }
  }
  return [PSCustomObject]@{name=$Name;frames=$statistics}
}

$source = [System.Drawing.Bitmap]::new($sourcePath)
$prepared = $null
$darkPrepared = $null
try {
  $sourceBounds = [ProbeIconRaster]::Bounds($source,16)
  $prepared = [ProbeIconRaster]::Prepare($source,$sourceBounds,$false)
  $darkPrepared = [ProbeIconRaster]::Prepare($source,$sourceBounds,$true)
  $results = @()
  $results += Write-ProbeIco -Source $prepared -Sizes @(16,24,32,48,64,128,256) -Name 'probe-icon'
  $results += Write-ProbeIco -Source $darkPrepared -Sizes @(16,24,32,48,64,128,256) -Name 'probe-icon-dark'
  $results += Write-ProbeIco -Source $prepared -Sizes @(16,20,24,32) -Name 'probe-tray'
  $results += Write-ProbeIco -Source $darkPrepared -Sizes @(16,20,24,32) -Name 'probe-tray-dark'
  $appImage = Resize-ProbeIcon -Source $prepared -Size 1024
  try { $appImage.Save((Join-Path $assetDirectory 'probe-app-icon.png'),[System.Drawing.Imaging.ImageFormat]::Png) } finally { $appImage.Dispose() }
  $audit = [PSCustomObject]@{source='assets/probe-mark.png';sourceSha256=(Get-FileHash -LiteralPath $sourcePath -Algorithm SHA256).Hash;alphaThreshold=16;sourceBounds=@($sourceBounds.X,$sourceBounds.Y,$sourceBounds.Width,$sourceBounds.Height);geometricCoverage=0.92;outputs=$results}
  [System.IO.File]::WriteAllText((Join-Path $previewDirectory 'icon-validation.json'),($audit|ConvertTo-Json -Depth 10),[System.Text.UTF8Encoding]::new($false))
} finally { if($null-ne$darkPrepared){$darkPrepared.Dispose()};if($null-ne$prepared){$prepared.Dispose()};$source.Dispose() }

# 技术对照图分别在浅色和深色背景展示实际像素，不改正式品牌素材。 [UTF-8]
$comparison = New-Object System.Drawing.Bitmap 1120, 630
$graphics = [System.Drawing.Graphics]::FromImage($comparison)
$labelFont = New-Object System.Drawing.Font 'Consolas', 14, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$lightBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#F5F5F0'))
$darkBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#121B16'))
$inkBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#232C2A'))
$whiteBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#E5EBE5'))
try {
  $graphics.Clear([System.Drawing.Color]::White)
  foreach ($row in @(0,1)) {
    $rowTop = 18 + $row*308
    $isDark = $row -eq 1
    $background = if($isDark){$darkBrush}else{$lightBrush}
    $foreground = if($isDark){$whiteBrush}else{$inkBrush}
    $graphics.FillRectangle($background,12,$rowTop,1096,294)
    $prefix = if($isDark){'probe-tray-dark'}else{'probe-tray'}
    $appPrefix = if($isDark){'probe-icon-dark'}else{'probe-icon'}
    $names = @(($appPrefix+'-16'),($appPrefix+'-32'),($appPrefix+'-64'),($appPrefix+'-256'),($prefix+'-16'),($prefix+'-20'),($prefix+'-24'),($prefix+'-32'))
    for($index=0;$index -lt $names.Count;$index++) {
      $x=28+134*$index
      $imagePath=Join-Path $previewDirectory ($names[$index]+'.png')
      $preview=[System.Drawing.Image]::FromFile($imagePath)
      try {
        $graphics.DrawString($names[$index].Replace('probe-',''),$labelFont,$foreground,[single]$x,[single]($rowTop+14))
        if ($preview.Width -gt 112) {
          $graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
          $graphics.DrawImage($preview,$x,$rowTop+80,112,112)
        } else { $graphics.DrawImageUnscaled($preview,$x+10,$rowTop+48) }
        if($preview.Width -le 64) {
          $graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
          $graphics.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::Half
          $graphics.DrawImage($preview,[System.Drawing.Rectangle]::new($x,$rowTop+136,112,112),0,0,$preview.Width,$preview.Height,[System.Drawing.GraphicsUnit]::Pixel)
        }
      } finally {$preview.Dispose()}
    }
  }
  $comparison.Save((Join-Path $previewDirectory 'icon-size-comparison.png'),[System.Drawing.Imaging.ImageFormat]::Png)
} finally { $graphics.Dispose();$comparison.Dispose();$labelFont.Dispose();$lightBrush.Dispose();$darkBrush.Dispose();$inkBrush.Dispose();$whiteBrush.Dispose() }
Write-Output 'Created transparent probe-icon.ico, probe-icon-dark.ico, probe-tray.ico, probe-tray-dark.ico and probe-app-icon.png.'
Write-Output ('Previews: '+$previewDirectory)

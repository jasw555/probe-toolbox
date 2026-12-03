$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assetDirectory = Join-Path (Split-Path -Parent $PSScriptRoot) 'assets'
$canvas = New-Object System.Drawing.Bitmap 1024, 1024
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)
$shape = New-Object System.Drawing.Drawing2D.GraphicsPath
$radius = 232
$shape.AddArc(0, 0, $radius, $radius, 180, 90)
$shape.AddArc((1024 - $radius), 0, $radius, $radius, 270, 90)
$shape.AddArc((1024 - $radius), (1024 - $radius), $radius, $radius, 0, 90)
$shape.AddArc(0, (1024 - $radius), $radius, $radius, 90, 90)
$shape.CloseFigure()
$brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#237653'))
$graphics.FillPath($brush, $shape)
$pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml('#f4faf5')), 40
$pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$outline = @([System.Drawing.PointF]::new(512,212), [System.Drawing.PointF]::new(788,364), [System.Drawing.PointF]::new(788,672), [System.Drawing.PointF]::new(512,828), [System.Drawing.PointF]::new(236,672), [System.Drawing.PointF]::new(236,364), [System.Drawing.PointF]::new(512,212))
$graphics.DrawLines($pen, $outline)
$graphics.DrawLines($pen, @([System.Drawing.PointF]::new(236,364), [System.Drawing.PointF]::new(512,520), [System.Drawing.PointF]::new(788,364)))
$graphics.DrawLine($pen, 512, 520, 512, 828)
$graphics.DrawLine($pen, 376, 288, 652, 444)
$sizes = @(16,32,48,64,128,256)
$images = @()
foreach ($iconSize in $sizes) {
  $bitmap = New-Object System.Drawing.Bitmap $iconSize, $iconSize
  $resizer = [System.Drawing.Graphics]::FromImage($bitmap)
  $resizer.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $resizer.DrawImage($canvas, 0, 0, $iconSize, $iconSize)
  $stream = New-Object System.IO.MemoryStream
  $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
  $images += ,$stream.ToArray()
  if ($iconSize -eq 256) { [System.IO.File]::WriteAllBytes((Join-Path $assetDirectory 'icon.png'), $stream.ToArray()) }
  $stream.Dispose()
  $resizer.Dispose()
  $bitmap.Dispose()
}
$file = [System.IO.File]::Create((Join-Path $assetDirectory 'icon.ico'))
$writer = New-Object System.IO.BinaryWriter $file
$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]$sizes.Length)
$offset = 6 + 16 * $sizes.Length
for ($index = 0; $index -lt $sizes.Length; $index++) {
  $dimension = if ($sizes[$index] -eq 256) { 0 } else { $sizes[$index] }
  $writer.Write([byte]$dimension)
  $writer.Write([byte]$dimension)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]32)
  $writer.Write([uint32]$images[$index].Length)
  $writer.Write([uint32]$offset)
  $offset += $images[$index].Length
}
foreach ($imageBytes in $images) { $writer.Write([byte[]]$imageBytes) }
$writer.Dispose()
$file.Dispose()
$graphics.Dispose()
$canvas.Dispose()
$pen.Dispose()
$brush.Dispose()
$shape.Dispose()
Write-Output 'assets/icon.ico + assets/icon.png'

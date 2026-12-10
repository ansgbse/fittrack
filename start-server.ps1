$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
if (-not $root.EndsWith('\')) {
  $root += '\'
}

$listener = $null
$url = $null
foreach ($port in 8765..8770) {
  $candidate = "http://localhost:$port/"
  $attempt = New-Object System.Net.HttpListener
  try {
    $attempt.Prefixes.Add($candidate)
    $attempt.Start()
    $listener = $attempt
    $url = $candidate
    break
  }
  catch {
    $attempt.Close()
    if ($port -eq 8765) {
      try {
        $existing = Invoke-WebRequest -Uri $candidate -UseBasicParsing -TimeoutSec 3
        if ($existing.StatusCode -eq 200 -and $existing.Content.Contains('FitTrack 3.0')) {
          Write-Host "FitTrack is already running at $candidate. Reusing this address keeps existing local data."
          Start-Process $candidate
          return
        }
      }
      catch {
        Write-Host 'Port 8765 is occupied but did not respond as FitTrack; trying another local port.'
      }
    }
  }
}
if (-not $listener) {
  throw 'Could not start the local server. Close another FitTrack server and try again.'
}
Write-Host "FitTrack is available at: $url"
Write-Host 'Press Ctrl+C to stop the server.'
Start-Process $url

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $relativePath = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath.TrimStart('/')).Replace('/', '\')
    if ([string]::IsNullOrWhiteSpace($relativePath)) {
      $relativePath = 'index.html'
    }

    $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($root, $relativePath))
    if (-not $filePath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
      $context.Response.StatusCode = 403
      $bytes = [System.Text.Encoding]::UTF8.GetBytes('Request denied.')
      $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      $context.Response.Close()
      continue
    }

    if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      $context.Response.StatusCode = 404
      $bytes = [System.Text.Encoding]::UTF8.GetBytes('File not found.')
      $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      $context.Response.Close()
      continue
    }

    $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
    switch ($extension) {
      '.html' { $context.Response.ContentType = 'text/html; charset=utf-8' }
      '.css' { $context.Response.ContentType = 'text/css; charset=utf-8' }
      '.js' { $context.Response.ContentType = 'application/javascript; charset=utf-8' }
      '.json' { $context.Response.ContentType = 'application/manifest+json; charset=utf-8' }
      '.svg' { $context.Response.ContentType = 'image/svg+xml' }
      '.png' { $context.Response.ContentType = 'image/png' }
      default { $context.Response.ContentType = 'application/octet-stream' }
    }

    $bytes = [System.IO.File]::ReadAllBytes($filePath)
    $context.Response.ContentLength64 = $bytes.Length
    $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $context.Response.Close()
  }
}
finally {
  $listener.Stop()
  $listener.Close()
}

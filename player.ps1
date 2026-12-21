# dsh-wait-music - loop one audio file until the plugin stops this process.
# ASCII-only on purpose: Windows PowerShell 5.1 reads BOM-less .ps1 files in
# the system ANSI code page, so the file path travels through the environment.
$ErrorActionPreference = 'Stop'

$file = [string]$env:DSH_ANTHEM_FILE
$stopFile = [string]$env:DSH_ANTHEM_STOP
$parentText = [string]$env:DSH_ANTHEM_PARENT_PID
$volumeText = [string]$env:DSH_ANTHEM_VOLUME
$parentPid = 0
[void][int]::TryParse($parentText, [ref]$parentPid)

if (-not $file -or -not [System.IO.File]::Exists($file)) {
  [Console]::Error.WriteLine('audio file not found: ' + $file)
  exit 3
}

Add-Type -Namespace DshWaitAnthem -Name Mci -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("winmm.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int mciSendString(string command, System.Text.StringBuilder buffer, int bufferLength, System.IntPtr hwndCallback);
[System.Runtime.InteropServices.DllImport("winmm.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern bool mciGetErrorString(int errorCode, System.Text.StringBuilder buffer, int bufferLength);
'@ -ErrorAction Stop

function Invoke-Mci {
  param([string]$Command, [switch]$Quiet)
  $buffer = New-Object System.Text.StringBuilder 512
  $code = [DshWaitAnthem.Mci]::mciSendString($Command, $buffer, $buffer.Capacity, [System.IntPtr]::Zero)
  if ($code -ne 0 -and -not $Quiet) {
    $message = New-Object System.Text.StringBuilder 512
    [void][DshWaitAnthem.Mci]::mciGetErrorString($code, $message, $message.Capacity)
    throw ('MCI error ' + $code + ': ' + $message.ToString() + ' [command: ' + $Command + ']')
  }
  return $buffer.ToString()
}

$opened = $false
$parent = $null
if ($parentPid -gt 0) {
  try { $parent = [System.Diagnostics.Process]::GetProcessById($parentPid) } catch { exit 0 }
}

try {
  # mpegvideo is the MCI device Windows uses for MP3 playback on desktop.
  # waveaudio handles the built-in Windows WAV fallback. The alias is local to
  # this short-lived process.
  $extension = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
  if ($extension -eq '.wav') { $deviceType = 'waveaudio' } else { $deviceType = 'mpegvideo' }
  [void](Invoke-Mci ('open "' + $file + '" type ' + $deviceType + ' alias dshAnthem'))
  $opened = $true
  if ($volumeText) {
    $volume = 0
    if ([int]::TryParse($volumeText, [ref]$volume)) {
      if ($volume -lt 0) { $volume = 0 }
      if ($volume -gt 1000) { $volume = 1000 }
      [void](Invoke-Mci ('setaudio dshAnthem volume to ' + $volume) -Quiet)
    }
  }
  # mpegvideo supports the MCI repeat flag; waveaudio on Windows 11 does not
  # (MCI error 259), so WAV fallback is replayed by checking its playback mode.
  $manualLoop = $false
  if ($deviceType -eq 'waveaudio') {
    [void](Invoke-Mci 'play dshAnthem from 0')
    $manualLoop = $true
  } else {
    [void](Invoke-Mci 'play dshAnthem repeat')
  }
  [Console]::Out.WriteLine('PLAYING')
  [Console]::Out.Flush()

  while ($true) {
    Start-Sleep -Milliseconds 200
    if ($parent -ne $null -and $parent.HasExited) { break }
    if ($stopFile -and [System.IO.File]::Exists($stopFile)) { break }
    if ($manualLoop) {
      $mode = (Invoke-Mci 'status dshAnthem mode').Trim().ToLowerInvariant()
      if ($mode -ne 'playing') { [void](Invoke-Mci 'play dshAnthem from 0') }
    }
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  try { if ($opened) { [void](Invoke-Mci 'stop dshAnthem' -Quiet) } } catch {}
  try { if ($opened) { [void](Invoke-Mci 'close dshAnthem' -Quiet) } } catch {}
  exit 2
} finally {
  if ($opened) {
    [void](Invoke-Mci 'stop dshAnthem' -Quiet)
    [void](Invoke-Mci 'close dshAnthem' -Quiet)
  }
}
exit 0

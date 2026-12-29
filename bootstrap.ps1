# Windows PowerShell 5.1. Keep the UTF-8 BOM for Chinese diagnostics.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# A .cmd started from PowerShell 7 may pass incompatible utility modules to 5.1.
$env:PSModulePath = Join-Path $PSHOME 'Modules'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$env:NODE_OPTIONS = $null
$env:NODE_PATH = $null

function Find-SystemNode {
    foreach ($command in Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue) {
        $exe = $command.Source
        # A node.exe dropped into this package must never bypass the cache checks.
        if ($exe.StartsWith($PSScriptRoot + '\', [StringComparison]::OrdinalIgnoreCase)) { continue }
        try {
            $version = & $exe -p 'process.versions.node' 2>$null
            if ($LASTEXITCODE -eq 0 -and $version -match '^(\d+)\.\d+\.\d+$' -and [int]$Matches[1] -ge 22) {
                return $exe
            }
        } catch { continue }
    }
}

function Assert-LocalPath($path, $directory) {
    if (-not (Test-Path -LiteralPath $path)) { return }
    $item = Get-Item -LiteralPath $path -Force
    if ($item.PSIsContainer -ne $directory -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "运行时路径类型异常或存在链接，请换到可信的本地目录解压后重试。$path"
    }
}

function Test-PinnedFile($path, $digest) {
    Assert-LocalPath $path $false
    return (Test-Path -LiteralPath $path -PathType Leaf) -and
        (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -eq $digest
}

function Install-LocalNode {
    $machine = $env:PROCESSOR_ARCHITEW6432
    if (-not $machine) { $machine = $env:PROCESSOR_ARCHITECTURE }
    # Official ZIP and node.exe SHA-256 values from https://nodejs.org/en/blog/release/v24.24.0
    switch ($machine) {
        'AMD64' {
            $arch = 'x64'
            $zipHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
            $exeHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
        }
        'ARM64' {
            $arch = 'arm64'
            $zipHash = 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'
            $exeHash = 'd195496fd982b3eb399836039a4e94a110c887aa500d33ac3e4c0a4f347de096'
        }
        default { throw '自动安装仅支持 Windows x64 和 ARM64，请安装适用于本机的 Node.js 22 或更高版本。' }
    }
    $hashes = [ordered]@{
        'LICENSE' = '64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6'
        'node.exe' = $exeHash
    }
    $name = "node-v24.24.0-win-$arch"
    $url = "https://nodejs.org/dist/v24.24.0/$name.zip"
    $root = Join-Path $PSScriptRoot '.runtime'
    $target = Join-Path $root $name
    $exe = Join-Path $target 'node.exe'
    $archive = Join-Path $PSScriptRoot "$name.zip"
    Assert-LocalPath $root $true
    Assert-LocalPath $target $true
    if (Test-Path -LiteralPath $target) {
        foreach ($item in Get-ChildItem -LiteralPath $target -Force) {
            if (-not $hashes.Contains($item.Name)) { throw "便携运行时目录有多余文件，请检查后重试。$target" }
        }
        if ((Test-PinnedFile $exe $exeHash) -and (Test-PinnedFile (Join-Path $target 'LICENSE') $hashes.LICENSE)) {
            return $exe
        }
    }

    $stage = Join-Path $root ('.install-' + [Guid]::NewGuid().ToString('N'))
    $download = Join-Path $stage 'download.zip'
    try {
        [void][IO.Directory]::CreateDirectory($stage)
        if (Test-Path -LiteralPath $archive) {
            Write-Host "正在校验离线运行时 $name.zip …"
        } else {
            Write-Host "未找到可用的 Node.js 22+，正在从 nodejs.org 下载便携运行时到本目录的 .runtime …"
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Add-Type -AssemblyName System.Net.Http
            $handler = New-Object System.Net.Http.HttpClientHandler
            $handler.AllowAutoRedirect = $false
            $client = New-Object System.Net.Http.HttpClient($handler)
            try {
                $client.Timeout = [TimeSpan]::FromSeconds(120)
                $client.MaxResponseContentBufferSize = 64MB
                [IO.File]::WriteAllBytes($download, $client.GetByteArrayAsync($url).GetAwaiter().GetResult())
            } finally { $client.Dispose() }
            $archive = $download
        }
        if (-not (Test-PinnedFile $archive $zipHash)) { throw 'Node.js 压缩包 SHA-256 校验失败，未安装。' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($archive)
        try {
            foreach ($file in $hashes.Keys) {
                $entry = $zip.GetEntry("$name/$file")
                $out = Join-Path $stage $file
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $out)
                if (-not (Test-PinnedFile $out $hashes[$file])) { throw "Node.js 文件校验失败。$file" }
            }
        } finally { $zip.Dispose() }
        [void][IO.Directory]::CreateDirectory($target)
        foreach ($file in $hashes.Keys) {
            $out = Join-Path $stage $file
            $dest = Join-Path $target $file
            if (Test-PinnedFile $dest $hashes[$file]) { continue }
            if ([IO.File]::Exists($dest)) {
                [IO.File]::Replace($out, $dest, [NullString]::Value)
            } else {
                [IO.File]::Move($out, $dest)
            }
        }
        if (-not (Test-PinnedFile $exe $exeHash)) { throw '运行时校验失败，已停止启动。' }
        Write-Host '便携运行时已就绪，未修改系统环境。'
        return $exe
    } catch {
        throw "便携运行时安装失败。$($_.Exception.Message) `n请检查网络和目录写入权限，或把官方 ZIP 原样放在启动脚本旁后重试。`n$url"
    } finally {
        if ([IO.Directory]::Exists($stage)) {
            foreach ($file in @('download.zip', 'LICENSE', 'node.exe')) {
                [IO.File]::Delete((Join-Path $stage $file))
            }
            [IO.Directory]::Delete($stage)
        }
    }
}

try {
    $entry = Join-Path $PSScriptRoot 'manage.mjs'
    if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { throw '缺少 manage.mjs，请完整解压玄算源码包。' }
    $node = Find-SystemNode
    if (-not $node) { $node = Install-LocalNode }
    $launchArgs = $args
    if (-not $launchArgs.Count -or $launchArgs[0] -eq '--scheme') { $launchArgs = @('start') + $launchArgs }
    & $node $entry @launchArgs
    exit $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}

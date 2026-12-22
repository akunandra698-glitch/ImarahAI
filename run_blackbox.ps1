$baseUrl = "http://localhost:3000/api"
$frontendUrl = "http://localhost:5173"

$adminEmail = Read-Host "Masukkan Email Admin/Petugas"
$adminPassword = Read-Host "Masukkan Password Admin/Petugas"

$results = @()

function Run-Test {
    param(
        [string]$Kode,
        [string]$Skenario,
        [string]$Method,
        [string]$Url,
        [int[]]$ExpectedCodes,
        [string]$Body = $null,
        [string]$Token = $null
    )
    $statusCode = 0
    $actual = ""
    try {
        $params = @{
            Uri = $Url
            Method = $Method
            UseBasicParsing = $true
            TimeoutSec = 10
            ErrorAction = "Stop"
        }
        $headers = @{}
        if ($Token) { $headers["Authorization"] = "Bearer $Token" }
        if ($headers.Count -gt 0) { $params["Headers"] = $headers }
        if ($Body) {
            $params["Body"] = $Body
            $params["ContentType"] = "application/json"
        }

        $resp = Invoke-WebRequest @params
        $statusCode = [int]$resp.StatusCode
        $actual = "HTTP $statusCode (OK)"
    } catch {
        if ($_.Exception.Response) {
            $statusCode = [int]$_.Exception.Response.StatusCode
            $actual = "HTTP $statusCode (Rejected)"
        } else {
            $actual = "Connection Error"
        }
    }

    $pass = $ExpectedCodes -contains $statusCode
    return [PSCustomObject]@{
        Kode     = $Kode
        Skenario = $Skenario
        Expected = "HTTP " + ($ExpectedCodes -join "/")
        Actual   = $actual
        Status   = if ($pass) { "PASS" } else { "FAIL" }
    }
}

# 1. Uji Publik & Keamanan (Tanpa Token)
$results += Run-Test "BB-01" "Akses Web Frontend (Vite)"                 "GET"  "$frontendUrl"                                @(200)
$results += Run-Test "BB-02" "Ambil Daftar Kategori Publik"              "GET"  "$baseUrl/report-categories"                         @(200)
$results += Run-Test "BB-03" "Keamanan: Akses Prioritas Tanpa Token"     "GET"  "$baseUrl/reports/priorities"                 @(401)
$results += Run-Test "BB-04" "Keamanan: Akses Penanganan Tanpa Token"    "GET"  "$baseUrl/reports/handling"                   @(401)
$results += Run-Test "BB-05" "Negatif: Login Kredensial Salah"           "POST" "$baseUrl/auth/login"                         @(400,401) '{"email":"salah@test.com","password":"salah"}'

# 2. Login Petugas untuk Ambil Token JWT
$jwtToken = $null
$loginStatus = 0
try {
    $loginBody = @{ email = $adminEmail; password = $adminPassword } | ConvertTo-Json
    $loginResp = Invoke-RestMethod -Uri "$baseUrl/auth/login" -Method POST -Body $loginBody -ContentType "application/json" -TimeoutSec 10
    $loginStatus = 200
    $jwtToken = $loginResp.token
    if (-not $jwtToken -and $loginResp.data) { $jwtToken = $loginResp.data.token }
    if (-not $jwtToken) { $jwtToken = $loginResp.accessToken }
} catch {
    if ($_.Exception.Response) { $loginStatus = [int]$_.Exception.Response.StatusCode }
}

$results += [PSCustomObject]@{
    Kode     = "BB-06"
    Skenario = "Login Akun Admin/Petugas Valid"
    Expected = "HTTP 200"
    Actual   = if ($jwtToken) { "HTTP 200 (Token OK)" } else { "HTTP $loginStatus (Gagal)" }
    Status   = if ($jwtToken) { "PASS" } else { "FAIL" }
}

# 3. Uji Fitur Utama Terautentikasi (Dengan Token)
$results += Run-Test "BB-07" "Cek Profil Petugas (/auth/me)"             "GET"   "$baseUrl/auth/me"                            @(200) $null $jwtToken
$results += Run-Test "BB-08" "Ambil Semua Laporan (/reports/all)"        "GET"   "$baseUrl/reports/all"                        @(200) $null $jwtToken
$results += Run-Test "BB-09" "Ambil Daftar Prioritas (Scoring)"          "GET"   "$baseUrl/reports/priorities"                 @(200) $null $jwtToken
$results += Run-Test "BB-10" "Ambil Daftar Tiket Penanganan"             "GET"   "$baseUrl/reports/handling"                   @(200) $null $jwtToken
$results += Run-Test "BB-11" "Ambil Antrean Verifikasi"                  "GET"   "$baseUrl/reports/verification/queue"         @(200) $null $jwtToken

# 4. Uji Skenario Negatif / Validasi Input
$results += Run-Test "BB-12" "Negatif: Kirim Laporan Kosong"             "POST"  "$baseUrl/reports"                            @(400,422) "{}"
$results += Run-Test "BB-13" "Negatif: Tracking Kode Tidak Valid"        "GET"   "$baseUrl/reports/tracking/KODE-NGAWUR-999"   @(400,404)
$results += Run-Test "BB-14" "Negatif: Update Status Penanganan Invalid" "PATCH" "$baseUrl/reports/id-ngawur-999/handling"     @(400,404) '{"handlingStatus":"INVALID"}' $jwtToken

$passCount = ($results | Where-Object { $_.Status -eq "PASS" }).Count
$totalCount = $results.Count

$output = $results | Format-Table -AutoSize | Out-String
Write-Host "`n=== HASIL BLACK-BOX TESTING IMARAHAI ($passCount/$totalCount PASS) ===" -ForegroundColor Cyan
Write-Host $output
"=== HASIL BLACK-BOX TESTING IMARAHAI ($passCount/$totalCount PASS) ===`n$output" | Out-File -FilePath "bukti_blackbox_terminal.txt" -Encoding utf8
Write-Host "Log tersimpan di: bukti_blackbox_terminal.txt" -ForegroundColor Green

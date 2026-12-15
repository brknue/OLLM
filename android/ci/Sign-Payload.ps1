# Windows owner-only APK signing. The only output is a public Android v2 signing block.
param(
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{64}$')][string]$Digest,
    [Parameter(Mandatory)][string]$KeyPath,
    [switch]$Initialize
)
$ErrorActionPreference = 'Stop'
if (-not [BitConverter]::IsLittleEndian) { throw 'Little-endian platform required' }
function Pack-Field([byte[]]$Data) {
    return ,([BitConverter]::GetBytes([uint32]$Data.Length) + $Data)
}
$location = [IO.Path]::GetFullPath($KeyPath)
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$sha = [Security.Cryptography.HashAlgorithmName]::SHA256
$pad = [Security.Cryptography.RSASignaturePadding]::Pkcs1
if ($Initialize) {
    if ([IO.File]::Exists($location)) { throw 'Keystore already exists' }
    $key = [Security.Cryptography.RSA]::Create(4096)
    $req = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=OLLM Android, O=CRB', $key, $sha, $pad)
    $cert = $req.CreateSelfSigned([DateTimeOffset]::UtcNow.AddDays(-1), [DateTimeOffset]::UtcNow.AddYears(40))
    $private = $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pkcs12)
    $wrapped = [Security.Cryptography.ProtectedData]::Protect($private,$null,$scope)
    $f = [IO.File]::Open($location,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try { $f.Write($wrapped,0,$wrapped.Length) } finally { $f.Dispose(); [Array]::Clear($private,0,$private.Length); $cert.Dispose(); $key.Dispose() }
}
$raw = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($location),$null,$scope)
$flags = [Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet
$cert = [Security.Cryptography.X509Certificates.X509CertificateLoader]::LoadPkcs12($raw, [string]::Empty, $flags)
[Array]::Clear($raw,0,$raw.Length)
$key = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
try {
    [byte[]]$algorithm = [BitConverter]::GetBytes([uint32]0x0103)
    [byte[]]$digests = Pack-Field (Pack-Field ($algorithm + (Pack-Field ([Convert]::FromHexString($Digest)))))
    [byte[]]$certs = Pack-Field (Pack-Field $cert.RawData)
    [byte[]]$signed = $digests + $certs + (Pack-Field ([byte[]]@()))
    $signature = $key.SignData($signed,$sha,$pad)
    if (-not $key.VerifyData($signed,$signature,$sha,$pad)) { throw 'Local signature verification failed' }
    [byte[]]$signatures = Pack-Field (Pack-Field ($algorithm + (Pack-Field $signature)))
    [byte[]]$signer = (Pack-Field $signed) + $signatures + (Pack-Field $key.ExportSubjectPublicKeyInfo())
    [byte[]]$v2 = (Pack-Field (Pack-Field $signer))
    [byte[]]$pair = [BitConverter]::GetBytes([uint64](4 + $v2.Length)) + [BitConverter]::GetBytes([uint32]0x7109871a) + $v2
    [byte[]]$size = [BitConverter]::GetBytes([uint64](24 + $pair.Length))
    [byte[]]$block = $size + $pair + $size + [Text.Encoding]::ASCII.GetBytes('APK Sig Block 42')
    [pscustomobject]@{certificate=$cert.GetCertHashString($sha).ToLowerInvariant();block=[Convert]::ToBase64String($block)} | ConvertTo-Json -Compress
} finally { $key.Dispose(); $cert.Dispose() }

"""Read the APK v2 payload digest or attach an offline signature.

Android Build Tools verify the input and the result independently. Only the
signing block changes. The ZIP entries and their alignment stay intact.
https://source.android.com/docs/security/features/apksigning/v2
"""
import hashlib
import pathlib
import struct
import sys

def u32(n):
    return struct.pack('<I', n)

def digest(parts):
    chunks = []
    for part in parts:
        for i in range(0, len(part), 1048576):
            chunk = part[i:i + 1048576]
            chunks.append(hashlib.sha256(b'\xa5' + u32(len(chunk)) + chunk).digest())
    return hashlib.sha256(b'\x5a' + u32(len(chunks)) + b''.join(chunks)).hexdigest()

def main():
    apk = pathlib.Path(sys.argv[1]).read_bytes()
    end = len(apk) - 22
    if apk[end:end+4] != b'PK\x05\x06' or apk[-2:] != b'\0\0':
        raise ValueError('Expected an Android Gradle APK without a ZIP comment')
    central = struct.unpack_from('<I', apk, end + 16)[0]
    magic = b'APK Sig Block 42'
    if apk[central-16:central] != magic or apk[central:central+4] != b'PK\x01\x02':
        raise ValueError('Missing APK signing block')
    start = central - 8 - struct.unpack_from('<Q', apk, central-24)[0]
    if start <= 0 or apk[start:start+8] != apk[central-24:central-16]:
        raise ValueError('Invalid signing block length')
    data_hash = digest([apk[:start], apk[central:end], apk[end:end+16] + u32(start) + apk[-2:]])
    print('ANDROID_PAYLOAD_SHA256=' + data_hash)
    if len(sys.argv) == 2:
        return
    block = pathlib.Path(sys.argv[2]).read_bytes()
    if bytes.fromhex(data_hash) not in block or not block.endswith(magic):
        raise ValueError('Signature does not match the candidate')
    pathlib.Path(sys.argv[3]).write_bytes(
        apk[:start] + block + apk[central:end+16] + u32(start+len(block)) + apk[-2:])

if __name__ == '__main__':
    main()

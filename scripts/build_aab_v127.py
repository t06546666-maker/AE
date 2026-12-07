import base64
import hashlib
import os
import zipfile
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.serialization import Encoding, pkcs12, pkcs7


def wrap_manifest_line(header_name, header_value):
    line = f"{header_name}: {header_value}".encode("utf-8")
    if len(line) <= 70:
        return line + b"\r\n"
    out = [line[:70]]
    rem = line[70:]
    while rem:
        out.append(b" " + rem[:69])
        rem = rem[69:]
    return b"\r\n".join(out) + b"\r\n"


def build_v127_aab():
    source_aab = r"C:\Users\91730\Downloads\AE-v120-Salon-Bookings-Voice-Alerts.aab"
    output_aab = r"C:\Users\91730\Downloads\AE-v127-Booking-Countdown-Alerts.aab"
    release_dir = r"android\app\build\outputs\bundle\release"
    release_aab = os.path.join(release_dir, "app-release.aab")
    dist_dir = "dist"
    p12_path = r"scratch\upload.p12"
    p12_pass = b"13F0CB916AA81EA99F7967EA9EA2A673F8E9CC02A8806ACD82E6A1413AD33F64"

    if not os.path.exists(source_aab):
        raise FileNotFoundError(f"Source template AAB not found: {source_aab}")
    if not os.path.exists(p12_path):
        raise FileNotFoundError(f"Signing key not found: {p12_path}")
    if not os.path.isdir(dist_dir):
        raise FileNotFoundError(f"Build directory not found: {dist_dir}")

    print("Opening read-only template bundle:", source_aab)
    z_src = zipfile.ZipFile(source_aab, "r")

    with open(p12_path, "rb") as f:
        key, cert, _ = pkcs12.load_key_and_certificates(f.read(), p12_pass)

    files_to_pack = {}

    for info in z_src.infolist():
        fname = info.filename
        if fname.startswith("META-INF/"):
            continue
        if fname.startswith("base/assets/public/"):
            continue
        if fname == "base/manifest/AndroidManifest.xml":
            continue
        files_to_pack[fname] = z_src.read(fname)

    manifest_bytes = bytearray(z_src.read("base/manifest/AndroidManifest.xml"))
    assert manifest_bytes[183] == 0x78, f"Expected 0x78 (120) at byte 183, got {hex(manifest_bytes[183])}"
    assert bytes(manifest_bytes[166:169]) == b"120", f"Expected b'120' at 166..169, got {bytes(manifest_bytes[166:169])}"
    assert bytes(manifest_bytes[245:252]) == b"1.0.120", f"Expected b'1.0.120' at 245..252, got {bytes(manifest_bytes[245:252])}"

    # Patch AndroidManifest.xml: versionCode 120 (0x78) -> 127 (0x7f), versionName 1.0.120 -> 1.0.127
    manifest_bytes[183] = 0x7F
    manifest_bytes[166:169] = b"127"
    manifest_bytes[245:252] = b"1.0.127"
    files_to_pack["base/manifest/AndroidManifest.xml"] = bytes(manifest_bytes)

    dist_files = 0
    for root, _, filenames in os.walk(dist_dir):
        for fname in filenames:
            rel = os.path.relpath(os.path.join(root, fname), dist_dir).replace("\\", "/")
            dest = f"base/assets/public/{rel}"
            with open(os.path.join(root, fname), "rb") as fp:
                files_to_pack[dest] = fp.read()
                dist_files += 1

    print(f"Packed {dist_files} dist assets; total bundle entries (excluding META-INF): {len(files_to_pack)}")

    sorted_names = sorted(files_to_pack.keys())
    mf_header = b"Manifest-Version: 1.0\r\nBuilt-By: Signflinger\r\nCreated-By: Signflinger\r\n\r\n"
    mf_blocks = []
    sf_blocks = []

    for name in sorted_names:
        content = files_to_pack[name]
        file_digest = base64.b64encode(hashlib.sha256(content).digest()).decode("utf-8")

        mf_entry = wrap_manifest_line("Name", name) + wrap_manifest_line("SHA-256-Digest", file_digest) + b"\r\n"
        mf_blocks.append(mf_entry)

        sf_entry_digest = base64.b64encode(hashlib.sha256(mf_entry).digest()).decode("utf-8")
        sf_entry = wrap_manifest_line("Name", name) + wrap_manifest_line("SHA-256-Digest", sf_entry_digest) + b"\r\n"
        sf_blocks.append(sf_entry)

    generated_mf = mf_header + b"".join(mf_blocks)
    mf_digest = base64.b64encode(hashlib.sha256(generated_mf).digest()).decode("utf-8")
    sf_header = b"Signature-Version: 1.0\r\nCreated-By: Signflinger\r\n" + wrap_manifest_line("SHA-256-Digest-Manifest", mf_digest) + b"\r\n"
    generated_sf = sf_header + b"".join(sf_blocks)

    builder = pkcs7.PKCS7SignatureBuilder().set_data(generated_sf)
    builder = builder.add_signer(cert, key, hashes.SHA256())
    rsa_signature = builder.sign(Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature])

    os.makedirs(release_dir, exist_ok=True)
    for out_target in [output_aab, release_aab]:
        print(f"Writing {out_target}...")
        with zipfile.ZipFile(out_target, "w", compression=zipfile.ZIP_DEFLATED) as z_out:
            z_out.writestr("META-INF/MANIFEST.MF", generated_mf)
            z_out.writestr("META-INF/AE-UPLOA.SF", generated_sf)
            z_out.writestr("META-INF/AE-UPLOA.RSA", rsa_signature)

            for name in sorted_names:
                info = zipfile.ZipInfo(name)
                info.compress_type = zipfile.ZIP_STORED if name.endswith((".png", ".jpg", ".webp")) else zipfile.ZIP_DEFLATED
                z_out.writestr(info, files_to_pack[name])

    z_src.close()

    with zipfile.ZipFile(output_aab, "r") as z_verify:
        v_manifest = z_verify.read("base/manifest/AndroidManifest.xml")
        assert v_manifest[183] == 0x7F, f"Expected 0x7f, got {hex(v_manifest[183])}"
        assert v_manifest[166:169] == b"127", f"Expected b'127', got {v_manifest[166:169]}"
        assert v_manifest[245:252] == b"1.0.127", f"Expected b'1.0.127', got {v_manifest[245:252]}"
        names = z_verify.namelist()
        assert "META-INF/AE-UPLOA.RSA" in names, "Missing RSA signature block"
        assert "META-INF/AE-UPLOA.SF" in names, "Missing SF signature block"
        assert any("CustomerBookingReminderSync" in n for n in names), "Missing CustomerBookingReminderSync bundle asset"
        assert any("SalonBookings" in n for n in names), "Missing SalonBookings bundle asset"
        assert any("MerchantFloatingChat" in n for n in names), "Missing MerchantFloatingChat bundle asset"
        assert any("MerchantShopChats" in n for n in names), "Missing MerchantShopChats bundle asset"
        assert any("Explore" in n for n in names), "Missing Explore bundle asset"
        assert any("FieldManager" in n for n in names), "Missing FieldManager bundle asset"
        assert any("PucRegister" in n for n in names), "Missing PucRegister bundle asset"
        dex_bytes = z_verify.read("base/dex/classes.dex") if "base/dex/classes.dex" in names else b""
        assert b"AeVoiceAlert" in dex_bytes, "Missing native AeVoiceAlert plugin in classes.dex"

    print(f"SUCCESS: Signed v127 AAB generated at {output_aab} ({os.path.getsize(output_aab)} bytes)")
    print(f"Copied to {release_aab} ({os.path.getsize(release_aab)} bytes)")


if __name__ == "__main__":
    build_v127_aab()

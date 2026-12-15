#include "credentialvault.h"

#ifdef Q_OS_WIN
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <wincrypt.h>
#endif

namespace CredentialVault {

bool isPlatformVault()
{
#ifdef Q_OS_WIN
    return true;
#else
    return false;
#endif
}

QByteArray protect(const QString &plainText)
{
    if (plainText.isEmpty())
        return {};

    const QByteArray plain = plainText.toUtf8();

#ifdef Q_OS_WIN
    DATA_BLOB input;
    input.pbData = reinterpret_cast<BYTE *>(const_cast<char *>(plain.constData()));
    input.cbData = static_cast<DWORD>(plain.size());

    DATA_BLOB output{};
    // CRYPTPROTECT_UI_FORBIDDEN: nessuna finestra di sistema, l'app si
    // apre già collegata senza chiedere nulla.
    if (!CryptProtectData(&input, L"Streamix", nullptr, nullptr, nullptr,
                          CRYPTPROTECT_UI_FORBIDDEN, &output)) {
        return {};
    }
    const QByteArray blob(reinterpret_cast<const char *>(output.pbData),
                          static_cast<qsizetype>(output.cbData));
    LocalFree(output.pbData);
    return blob;
#else
    // SOLO SVILUPPO (verifica in VM): nessuna protezione vera.
    // AccountStore marca questi dati come "dev-only-base64".
    return plain;
#endif
}

std::optional<QString> unprotect(const QByteArray &blob)
{
    if (blob.isEmpty())
        return QString();

#ifdef Q_OS_WIN
    DATA_BLOB input;
    input.pbData = reinterpret_cast<BYTE *>(const_cast<char *>(blob.constData()));
    input.cbData = static_cast<DWORD>(blob.size());

    DATA_BLOB output{};
    if (!CryptUnprotectData(&input, nullptr, nullptr, nullptr, nullptr,
                            CRYPTPROTECT_UI_FORBIDDEN, &output)) {
        // Blob di un altro utente/PC o danneggiato: illeggibile qui.
        return std::nullopt;
    }
    const QByteArray plain(reinterpret_cast<const char *>(output.pbData),
                           static_cast<qsizetype>(output.cbData));
    LocalFree(output.pbData);
    return QString::fromUtf8(plain);
#else
    // SOLO SVILUPPO (verifica in VM): vedi protect().
    return QString::fromUtf8(blob);
#endif
}

} // namespace CredentialVault

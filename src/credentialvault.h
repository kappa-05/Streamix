#pragma once

#include <QByteArray>
#include <QString>

#include <optional>

// Su Windows usa DPAPI (CryptProtectData/CryptUnprotectData): il blob è
// legato all'utente Windows corrente, quindi copiando i dati su un altro
// PC o un altro utente le credenziali risultano illeggibili e vanno
// reinserite. È la "cassaforte Windows" decisa nel Blocco 0.
// Su altri sistemi (solo la verifica locale in VM Linux) NON c'è una
// cassaforte: protect() restituisce i byte in chiaro e AccountStore li
// marca nel file come "dev-only-base64", così è evidente che non è una
// protezione vera. La build Windows non usa mai questo percorso.
namespace CredentialVault {

bool isPlatformVault();

QByteArray protect(const QString &plainText);

std::optional<QString> unprotect(const QByteArray &blob);

}
